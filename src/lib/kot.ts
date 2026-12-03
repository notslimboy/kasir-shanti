import { isHalfVariantName } from "./pricing";
import { normalizeKey } from "./utils";

/* ==========================================================================
   KOT — Kitchen Order Ticket.

   Port dari app lama (script.js: buildDailyReport + buildKitchenOrderTicket).

   Prinsipnya, dan ini yang menentukan bentuk KOT:

   KOT BUKAN daftar struk. KOT adalah rekap TOTAL PER NAMA MENU untuk satu
   rentang tanggal. Dapur tidak cares customer siapa, tidak cares harga, dan
   tidak cares nomor struk. Yang dibutuhkan cuma: "Nasi Goreng 40x".

   Karena itu KOT memakai date range yang sama dengan filter laporan, bukan
   daftar orderan. Kalau dibuat per order, dapur akan dapat 30 baris "Nasi
   Goreng 2x" alih-alih satu baris "Nasi Goreng 40x".

   Bentuk cetaknya (58mm, dua sisi):
     KOT                 <bold, center>
     30 September 2026   <center>   atau "1 Sep - 30 Sep" kalau rentang
     ----------------
     Ayam Goreng BaPut        12x   <- diurut qty terbesar
     Nasi Goreng             40x
     ----------------
       CATATAN ITEM                 <- hanya kalau ada
       CUSTOMER: Anis BTH
       2x Nasi Goreng: sambal pisah
     ----------------
     TOTAL ITEM             128

   Nama customer ikut di CATATAN ITEM. Tanpa itu dapur memegang kertas
   berisi "2x Es Campur: tanpa susu" dan tidak tahu punya siapa, jadi
   catatannya gampang tertukar atau terlewat. Karena itu catatan dipecah
   per customer, bukan digabung jadi satu angka.
   ========================================================================== */

export type KotLine = { name: string; variant: string; qty: number; price: number; note?: string };

export type KotItemTotal = { name: string; quantity: number; total: number };

export type KotNote = {
  name: string;
  note: string;
  /** Customer for note. May be "" when caller has no customer; print view
   *  then omits customer label rather than printing an empty one. */
  customer: string;
  quantity: number;
};

export type KotTicket = {
  dateLabel: string;
  itemTotals: KotItemTotal[];
  /** Total seluruh qty — angka di kaki KOT. */
  itemCount: number;
  notedItems: KotNote[];
};

/* lines boleh kosong: struk yang sudah dihapus tidak pernah ikut
   dihitung, dan memfilter di sini lebih murah daripada memfilter nanti. */
export type SaleForKot = {
  lines?: KotLine[];
  /** Nama customer pemilik struk. Opsional supaya pemanggil yang memang
   *  tidak punya customer tetap bisa memakai fungsi ini; catatannya lalu
   *  tercetak tanpa nama, bukan dengan nama karangan. */
  customer?: string;
  /** Struk yang sudah di-void. Opsional supaya pemanggil yang memang tidak
   *  punya kolom status (mis. rekap dari sumber lain) tetap bisa memakai
   *  fungsi ini tanpa harus mengarang nilai. */
  status?: string;
};

/**
 * Nama yang dicetak di struk pelanggan. Meniru getReceiptItemDisplayName() di
 * app lama: varian selain "Normal" ikut disebut, karena pelanggan yang membayar
 * setengah porsi harus melihat "Separuh" di struknya.
 *
 * Dipakai juga oleh `namaItemStruk` (struk.ts) — karena itu nama ini TIDAK
 * menggabungkan varian separuh. Untuk baris KOT, pakai `namaBarisKot`.
 */
export function namaItemKot(line: KotLine): string {
  const varian = String(line.variant ?? "").trim();
  if (!varian || normalizeKey(varian) === "normal") return line.name;
  return `${line.name} (${varian})`;
}

/**
 * Nama baris di rekap KOT.
 *
 * KOT bukan struk: dapur memasak "Sayur Sop 5 1/2", bukan "Sayur Sop" dan
 * "Sayur Sop (Separuh)" sebagai dua baris terpisah. Jadi varian separuh TIDAK
 * ikut jadi bagian nama — porsinya yang setengah dihitung di `porsiLine`,
 * lalu dicetak sebagai pecahan campuran. Varian lain (Jumbo, Paket 5) tetap
 * disebut, karena itu menu yang benar-benar berbeda.
 */
export function namaBarisKot(line: KotLine): string {
  const varian = String(line.variant ?? "").trim();
  if (isHalfVariantName(varian)) return line.name;
  return namaItemKot(line);
}

/**
 * Porsi yang harus dimasak untuk satu baris struk.
 *
 * Dua hal yang tidak sama dan tidak boleh tertukar:
 *
 *   - `line.qty` adalah jumlah UNIT yang ditagih. Varian "Separuh" disimpan
 *     sebagai qty 1 (lihat normalisasiSeparuh di status-draft.ts), karena
 *     uangnya dihitung dari harga varian separuh — bukan dari 0,5 x harga
 *     normal.
 *   - Porsi dapur untuk unit itu adalah 0,5. Kalau 1 ikut dijumlahkan, KOT
 *     meminta dapur memasak satu porsi penuh untuk pesanan setengah porsi.
 *
 * Satu jalur lama masih menyimpan qty 0,5 langsung (produk yang namanya sudah
 * "… 1/2", mis. "Oseng Tahu Tempe 1/2"): di situ qty-nya sendiri sudah angka
 * porsi, jadi tidak dikalikan lagi.
 */
function porsiLine(line: KotLine, qty: number): number {
  if (!isHalfVariantName(String(line.variant ?? ""))) return qty;
  return qty < 1 ? qty : qty * 0.5;
}

/**
 * Catatan yang benar-benar perlu dikerjakan dapur.
 *
 * "setengah porsi" bukan perintah masak — itu penanda porsi yang sudah
 * terbaca sendiri di baris item ("1/2x Sayur Sop"). Mencetaknya lagi di
 * CATATAN ITEM membuat dapur membaca hal yang sama dua kali, dan perintah
 * yang sungguhan jadi tenggelam di antaranya.
 *
 * Dibuang per bagian, bukan hanya saat catatannya persis "setengah porsi":
 * satu baris bisa memuat beberapa catatan yang digabung dengan ";", mis.
 * "setengah porsi; kuah banyak" — yang setengah dibuang, "kuah banyak" tetap
 * sampai ke dapur. Pencocokannya lewat isHalfVariantName supaya "setengah",
 * "separuh", "1/2", dan "separuh porsi" semuanya ikut terbuang; jangan
 * dicocokkan dengan string sendiri.
 */
export function catatanDapur(note: string): string {
  return String(note ?? "")
    .split(";")
    .map((bagian) => bagian.trim())
    .filter((bagian) => bagian !== "" && !isHalfVariantName(bagian))
    .join("; ");
}

/**
 * Angka qty dapur: bulat kalau bulat, pecahan campuran untuk setengah
 * ("5 1/2", bukan "5,5"), 2 desimal Indonesia untuk pecahan lain.
 *
 * Setengah porsi ditulis apa adanya seperti orang menulis pesanan di kertas:
 * lima porsi utuh tambah satu separuh = "5 1/2". "5,5" terbaca sebagai angka
 * ukur, bukan jumlah porsi.
 */
export function formatQtyDapur(value: number): string {
  const q = Number(value || 0);
  if (!Number.isFinite(q)) return "0";
  if (Number.isInteger(q)) return String(q);

  const utuh = Math.trunc(q);
  const sisa = Math.abs(q - utuh);
  if (Math.abs(sisa - 0.5) < 1e-9) {
    /* Simbol pecahan, bukan "1/2": di kertas 58mm "5 1/2" memakan tiga
       karakter lebih banyak dan terbaca seperti dua angka terpisah. */
    if (utuh === 0) return q < 0 ? "-½" : "½";
    return `${utuh}½`;
  }
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(q);
}

const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

export function labelTanggal(d: Date): string {
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

export function labelRentangKot(from: Date, to: Date): string {
  const samaHari =
    from.getFullYear() === to.getFullYear() &&
    from.getMonth() === to.getMonth() &&
    from.getDate() === to.getDate();
  if (samaHari) return labelTanggal(from);
  const Pendek = (d: Date) => `${d.getDate()} ${BULAN[d.getMonth()].slice(0, 3)}`;
  return `${Pendek(from)} - ${Pendek(to)}`;
}

/**
 * Bangun KOT dari sekumpulan struk pada satu rentang tanggal.
 *
 * Urutannya penting dan diwarisi dari app lama:
 *   1. agregasi per nama item (varian non-separuh ikut jadi bagian nama;
 *      varian separuh digabung ke item induknya dengan porsi 0,5)
 *   2. hanya quantity > 0 yang ikut
 *   3. urut qty terbesar; seri dipecah total, lalu nama secara locale id-ID
 *   4. catatan digabung per (nama, catatan, customer), diurut nama, catatan,
 *      lalu customer — semuanya locale id-ID
 */
export function buildKitchenOrderTicket(
  sales: SaleForKot[],
  from: Date,
  to: Date,
): KotTicket {
  const itemMap = new Map<string, KotItemTotal>();
  const noteMap = new Map<string, KotNote>();
  let itemCount = 0;

  for (const sale of sales) {
    /* Struk yang sudah di-void TIDAK boleh masuk KOT.

       KOT adalah tiket yang dipakai dapur untuk memasak. Kalau struk
       dibatalkan, masakannya harus ikut dibatalkan — kalau tidak, dapur
       masih memasak barang yang tidak ada pelanggannya, dan itu bahan
       yang terbuang.

       Filter ini diletakkan di dalam fungsi, bukan di pemanggil, supaya
       tidak ada pemanggil berikutnya (cetak KOT, rekap mingguan, ekspor)
       yang lupa dan diam-diam membawa struk void ke dapur lagi.

       Dicek dengan `=== "terhapus"` dan bukan `!== "lunas"`: status
       "belum" (belum dibayar) tetap harus dimasak. */
    if (sale.status === "terhapus") continue;
    for (const line of sale.lines ?? []) {
      const name = namaBarisKot(line);
      const quantity = Number(line.qty || 0);
      if (!Number.isFinite(quantity) || quantity <= 0) continue;

      /* `quantity` = unit yang ditagih (uang), `porsi` = porsi yang dimasak.
         Untuk baris separuh keduanya berbeda: qty 1, porsi 0,5. */
      const porsi = porsiLine(line, quantity);

      itemCount += porsi;
      const current = itemMap.get(name) ?? { name, quantity: 0, total: 0 };
      current.quantity += porsi;
      /* `total` itu UANG, bukan porsi: harga separuh × qty 1 = harga separuh.
         Angka ini cuma dipakai untuk memecah seri di pengurutan, jadi tidak
         ikut dicetak — tapi harus tetap uang yang benar. */
      current.total += Number(line.price || 0) * quantity;
      itemMap.set(name, current);

      const note = catatanDapur(String(line.note ?? ""));
      if (note) {
        const customer = String(sale.customer ?? "").trim();
        /* Customer ikut jadi bagian kunci. Dua orang yang sama-sama menulis
           "tanpa susu" untuk menu yang sama adalah dua porsi berbeda di dua
           alamat berbeda — kalau digabung, dapur memasak satu porsi untuk
           orang yang salah. */
        const key = `${normalizeKey(name)}\u0000${normalizeKey(note)}\u0000${normalizeKey(customer)}`;
        const n = noteMap.get(key) ?? { name, note, customer, quantity: 0 };
        n.quantity += porsi;
        noteMap.set(key, n);
      }
    }
  }

  return {
    dateLabel: labelRentangKot(from, to),
    itemTotals: [...itemMap.values()]
      .filter((i) => i.quantity > 0)
      .sort(
        (a, b) =>
          b.quantity - a.quantity ||
          b.total - a.total ||
          a.name.localeCompare(b.name, "id-ID"),
      ),
    itemCount,
    notedItems: [...noteMap.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name, "id-ID") ||
        a.note.localeCompare(b.note, "id-ID") ||
        a.customer.localeCompare(b.customer, "id-ID"),
    ),
  };
}
