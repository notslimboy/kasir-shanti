import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardTitle, IconButton, Pill } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Toast, useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/modal";
import { SortableTh, TableSearch, urutkan, useUrutan } from "@/components/ui/sortable-table";
import {
  hapusStruk,
  hapusStrukPermanen,
  restoreStruk,
  tagCustomer,
  ubahStruk,
  type HasilUbah,
  type UbahStrukInput,
} from "@/lib/supabase-tulis";
import { IkonAksi, IkonHapusPermanen, IkonRestore } from "@/components/ui/ikon-aksi";
import { Tooltip as TooltipTeks } from "@/components/ui/tooltip";
import { KotCard } from "@/components/kot-card";
import { buildKitchenOrderTicket } from "@/lib/kot";
import { StrukDrawer } from "@/components/struk-drawer";
import { batalkanLunasPiutang, lunasDenganUangDiterima, lunasKanPiutang, type HasilPiutang } from "@/lib/piutang-tulis";
import { ChartBox } from "@/components/chart-box";
import { ChartDonut } from "@/components/chart-donut";
import { CHART_ANIM } from "@/components/chart-motion";
import { PageHeader, StatTile, Tabs, btnGhost } from "@/components/ui/kit";
import { Select } from "@/components/ui/select";
import { DateRangePicker, presetRentang, type DateRange } from "@/components/ui/date-range";
import { rupiah, rupiahShort } from "@/lib/format";
import type { Sale } from "@/lib/sale";
import { ringkasMenu } from "@/lib/cari-menu";
import { menuTerlarisDari, trenPerHari, trenPerJam } from "@/lib/ringkasan";
import { grupPerKurir, kurirDariTag, KURIR_GROUPS, rekapOngkirPerKurir } from "@/lib/kurir";
import { cetakLaporan } from "@/lib/cetak-laporan";
import { cetakStruk } from "@/lib/cetak-struk";
import { strukHtml } from "@/lib/struk";
import { dataStrukDariSale } from "@/lib/struk-dari-sale";
import { useSetelan } from "@/lib/setelan";
import { exportPenjualanCsv } from "@/lib/export-penjualan";
import { usePintasan } from "@/lib/use-pintasan";
import { labelRentang, type Pembayaran } from "@/lib/laporan";
import { KurirCard } from "@/components/kurir-card";
import { ChartTip } from "@/components/chart-tip";

import { useData } from "@/lib/data-source";

/* Sumbu Y: satuan pilihannya mengikuti besarnya angka, supaya tidak tertulis
   "0.0 jt" untuk omset per jam yang hanya ratusan ribu. */
function ringkasTick(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)} jt`;
  if (v >= 1_000) return `${Math.round(v / 1_000)} rb`;
  return rupiah(v);
}

/* ==========================================================================
   Dashboard Penjualan — laporan lengkap (beda dari ringkasan di beranda).
   Fokus: rentang tanggal,Closing harian, detail per menu & struk.
   ========================================================================== */

const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());

/* Tanda untuk struk yang namanya tidak punya jejak area.

   Tanda hubung, bukan teks panjang dan bukan sel kosong: kolom Tag dibaca
   sekilas sambil mata sudah bergerak ke kolom Total, jadi yang dibutuhkan
   hanya "ada isinya atau tidak". Sel kosong akan terbaca sebagai tabel
   yang gagal dimuat, dan "Tanpa tag" versi panjang memakan lebar kolom
   yang justru dibutuhkan tag yang benar. */
const TANPA_TAG = "—";

/* Customer column wraps naturally to two lines. Tooltip appears only for
   the rare name that exceeds the visible line clamp. */
function NamaCustomerPinned({ teks }: { teks: string }) {
  const [terpotong, setTerpotong] = useState(false);
  const teksRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const node = teksRef.current;
    if (!node) return;
    const ukur = () => setTerpotong(node.scrollHeight > node.clientHeight + 1);
    ukur();
    const observer = new ResizeObserver(ukur);
    observer.observe(node);
    return () => observer.disconnect();
  }, [teks]);

  return (
    <TooltipTeks teks={terpotong ? teks : ""}>
      {(p) => (
        <span
          ref={(node) => {
            teksRef.current = node;
            p.ref.current = node;
          }}
          onMouseEnter={p.onMouseEnter}
          onMouseLeave={p.onMouseLeave}
          onFocus={p.onFocus}
          onBlur={p.onBlur}
          aria-describedby={p["aria-describedby"]}
          className="line-clamp-2 w-full text-sm leading-5"
        >
          {teks}
        </span>
      )}
    </TooltipTeks>
  );
}

/** "2026-09-30" dari Date lokal — dipakai untuk query rentang ke server. */
const tgl = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/* Preset tanggal. Dipakai DUA tempat: menentukan rentang yang sedang
   tampil, dan memanaskan tab lain di latar belakang. Kalau perhitungannya
   ditulis dua kali, yang dipanaskan bisa bukan rentang yang nanti diklik —
   dan tabelnya tetap menunggu jaringan tanpa ada yang sadar. */
const PRESET_TANGGAL = ["Harian", "Mingguan", "Bulanan"] as const;

function rentangPreset(id: string, hariIni: Date): DateRange | null {
  const back = (n: number) => new Date(hariIni.getFullYear(), hariIni.getMonth(), hariIni.getDate() - n + 1);
  if (id === "Mingguan") return { from: back(7), to: hariIni };
  if (id === "Bulanan") return { from: new Date(hariIni.getFullYear(), hariIni.getMonth(), 1), to: hariIni };
  if (id === "Harian") return { from: hariIni, to: hariIni };
  return null;
}

/* Baris tabel + tag areanya.

   Tag tidak ada di `sales` — tabel itu tidak punya kolomnya. Tag dibaca
   dari `customers` lewat nama, jadi bentuk barisnya perlu membawanya
   sendiri; tanpa itu, mengurutkan kolom Tag akan selalu melihat kosong
   dan tidak pernah bisa bergerak. */
type BarisStruk = Sale & { tag: string };

/* Nilai yang dipakai `urutkan` untuk tiap kolom Detail Struk.

   `waktu` memakai completedIso (ISO mentah dari server), bukan completedAt
   yang sudah diformat untuk dibaca manusia. Mengurutkan "30 Sep 2026
   14.05" sebagai teks akan salah, karena yang dibandingkan karakter
   string: "14.05" lebih besar dari "09.30" padahal 14.05 lebih kecil
   dari 21.30. */
function kolomNilai(s: BarisStruk, kolom: string): string | number | Date | null {
  switch (kolom) {
    case "no":
      return s.receiptNo;
    case "customer":
      return s.customer;
    case "tag":
      /* Tag kosong harus jadi null, bukan "": `urutkan` melempar nilai
         kosong ke ekor secara terpisah dari arah, jadi "" akan ikut
         terbawa sebagai nilai terkecil dan menduduki posisi pertama
         saat urutan naik. */
      return s.tag === "" ? null : s.tag;
    case "waktu":
      return new Date(s.completedIso);
    case "total":
      return s.total;
    case "status":
      return s.status;
    default:
      return null;
  }
}

const CHART = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

export function PenjualanPage() {
  const [range, setRange] = useState("Harian");
  const [status, setStatus] = useState("aktif");
  const [sedangProses, setSedangProses] = useState<number | null>(null);
  const [catatan, setCatatan] = useToast();
  /* Tombol muat ulang punya keadaan sendiri, terpisah dari `data.status`.
     Selama halaman sudah terisi, muat ulang TIDAK mengubah `status` (layar
     sengaja tidak dikosongkan), jadi menunggu `status` berarti menunggu
     sesuatu yang tidak akan pernah terjadi. */
  const [menyegarkan, setMenyegarkan] = useState(false);
  const [konfirmasi, setKonfirmasi] = useState<Sale | null>(null);
  /* Modal terpisah dari `konfirmasi`: void bisa dibalikin, hapus permanen
     tidak. Satu modal untuk dua tingkat kejadian yang berbeda itu cepat
     membuat kasir menekan tombol "Ya" tanpa membaca. */
  const [konfirmasiPermanen, setKonfirmasiPermanen] = useState<Sale | null>(null);
  const [konfirmasiBatalLunas, setKonfirmasiBatalLunas] = useState<Sale | null>(null);
  const [konfirmasiBulk, setKonfirmasiBulk] = useState<"lunas" | "hapus" | null>(null);
  const [batchBerjalan, setBatchBerjalan] = useState(false);
  const [progresBatch, setProgresBatch] = useState<{ selesai: number; total: number; label: string } | null>(null);
  const [customer, setCustomer] = useState("semua");
  const [strukAktif, setStrukAktif] = useState<Sale | null>(null);
  const [custom, setCustom] = useState<DateRange | null>(null);
  /* Pencarian & pengurutan KHSUS tabel Detail Struk, bukan seluruh halaman.
     KPI dan chart di atas sengaja tidak ikut berubah: mengetik di kotak
     yang berada di card paling bawah tidak boleh diam-diam mengubah angka
     omset di chart paling atas. Filter yang berlaku untuk halaman tetap
     hanya rentang tanggal dan customer di bagian atas. */
  const [cari, setCari] = useState("");
  const { urutan, toggle } = useUrutan();
  const [strukTerpilih, setStrukTerpilih] = useState<Set<number>>(() => new Set());
  const tabelScrollRef = useRef<HTMLDivElement | null>(null);
  const [adaKolomLanjutan, setAdaKolomLanjutan] = useState(false);
  const posisiAwalPointer = useRef<{ x: number; y: number } | null>(null);
  const abaikanKlikSetelahGeser = useRef(false);
  const data = useData();
  const [setelanStruk] = useSetelan();

  /* Petunjuk tepi hanya muncul kalau masih ada kolom di kanan. */
  useEffect(() => {
    const node = tabelScrollRef.current;
    if (!node) return;
    const perbarui = () => {
      setAdaKolomLanjutan(node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
    };
    perbarui();
    node.addEventListener("scroll", perbarui, { passive: true });
    const observer = new ResizeObserver(perbarui);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => {
      node.removeEventListener("scroll", perbarui);
      observer.disconnect();
    };
  }, []);

  /* Tab Harian/Mingguan/Bulanan hanya memilih preset. Rentang yang aktif
     selalu dibaca dari kalender, jadi angka dan tanggal tidak pernah
     datang dari dua sumber yang berbeda. */
  /* Tanggal "hari ini" ikut mengikuti data, bukan jam lokal kasir. Kalau
     server memakai zona waktu yang berbeda, memotong berdasarkan jam lokal
     bisa menyingkirkan struk yang sebenarnya hari ini juga. */
  /* "Hari ini" = tanggal lokal, bukan tanggal struk terakhir. Versi lama
     juga memakai getLocalDateKey(). Kalau memakai struk terakhir, halaman
     ini nempel di hari lama begitu ada satu struk baru — orderan barusan
     tidak langsung terlihat, padahal itu yang paling dicari kasir. */
  const hariIni = useMemo(() => startOfDay(new Date()), []);

  const effectiveRange = useMemo(() => {
    if (custom) return custom;
    return rentangPreset(range, hariIni) ?? { from: hariIni, to: hariIni };
  }, [custom, range, hariIni]);

  const jumlahHari = useMemo(() => {
    const ms = effectiveRange.to.getTime() - effectiveRange.from.getTime();
    return Math.round(ms / 86_400_000) + 1;
  }, [effectiveRange]);

  /* Satu sumber penyaringan untuk seluruh halaman: rentang tanggal lalu
     filter customer. Tabel struk dan KOT memakai hasil yang sama, jadi
     angka di laporan dan angka di KOT tidak mungkin berbeda. */
  /* Minta Supabase hanya struk pada rentang yang sedang dipilih — 2.129
     baris untuk seluruh riwayat tidak perlu ditarik ke browser. */
  useEffect(() => {
    void data.muatRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveRange.from.getTime(), effectiveRange.to.getTime(), data.status]);

  /* Panaskan tab tanggal yang lain di latar belakang.

     Tiap rentang punya query sendiri ke server: Tanpa ini, tab yang belum
     pernah dibuka menunggu jaringan — terukur 346ms (Mingguan) dan 530ms
     (Bulanan) pada server lokal dengan latensi 150ms — dan itu yang terasa
     "tidak instan": tabnya menyala seketika, isinya menyusul. Setelah
     dipanaskan, pindah tab tidak mengeluarkan permintaan apa pun.

     Dijalankan berurutan dan setelah jeda, bukan serentak: yang pertama
     ditarik harus rentang yang sedang dilihat, dan tiga permintaan besar
     sekaligus hanya membuat tarikan itu sendiri lebih lambat. Rentang yang
     sudah ada di memori dilewati oleh `praRentang` sendiri, jadi efek ini
     boleh jalan sesering apa pun. */
  const praRentang = useRef(data.praRentang);
  praRentang.current = data.praRentang;
  const kunciRentangAktif = `${tgl(effectiveRange.from)}|${tgl(effectiveRange.to)}`;
  /* Antrean pemanasan sengaja TIDAK dibatalkan saat rentang berganti.
     Versi pertama membatalkannya di cleanup, dan justru itu yang bikin
     pemanasannya tidak pernah selesai: klik Mingguan lalu Bulanan dalam
     200ms membatalkan antrean yang sedang jalan, jadi tidak ada satu pun
     rentang yang benar-benar selesai ditarik — dan tab berikutnya tetap
     menunggu jaringan, persis seperti sebelum ada pemanasan. Yang
     dibatalkan hanya saat halaman ditinggalkan. */
  const praAntre = useRef<Promise<void>>(Promise.resolve());
  const praBatal = useRef(false);
  useEffect(
    () => () => {
      praBatal.current = true;
    },
    [],
  );
  useEffect(() => {
    /* Baru setelah rentang yang dilihat selesai ditarik: yang pertama harus
       halaman ini sendiri, bukan tiga rentang lain yang belum tentu dibuka. */
    if (data.rentangTampil !== kunciRentangAktif) return;
    /* Preset tab di atas, ditambah preset kalender yang TIDAK sama dengan
       salah satunya ("30 hari" — rentang custom yang paling sering dipilih).
       "Bulan lalu" sengaja tidak dipanaskan: sebulan penuh baris untuk
       pilihan yang jarang, dan pilihan itu tetap punya penanda "memuat"
       kalau memang diambil. */
    const kandidat = [
      ...PRESET_TANGGAL.filter((id) => id !== range)
        .map((id) => rentangPreset(id, hariIni))
        .filter((r): r is DateRange => r !== null),
      ...presetRentang().filter((p) => p.id === "30").map((p) => p.range()),
    ];
    const lain = kandidat.filter(
      (r, i) => kandidat.findIndex((x) => tgl(x.from) === tgl(r.from) && tgl(x.to) === tgl(r.to)) === i,
    );
    /* Berurutan, satu per satu: tiga tarikan besar sekaligus hanya membuat
       tarikan yang sedang dilihat ikut lambat. Mulai tanpa jeda — halaman
       sudah terisi saat efek ini jalan, jadi tidak ada yang ditunda. */
    praAntre.current = praAntre.current.then(async () => {
      for (const r of lain) {
        if (praBatal.current) return;
        await praRentang.current(tgl(r.from), tgl(r.to));
      }
    });
  }, [kunciRentangAktif, data.rentangTampil, range, hariIni]);

  /* Rentang yang tampil sudah selesai ditarik? Kalau belum, angka di layar
     masih milik rentang sebelumnya — dan tabel kosong bisa berarti dua hal
     yang berbeda: "tidak ada struk di rentang ini" atau "belum selesai
     ditarik". Tanpa penanda, yang kedua terbaca sebagai yang pertama. */
  const menungguRentang = data.rentangTampil !== kunciRentangAktif;

  const daftarCustomer = data.customers;

  /* data.struk sudah hasil query berfilter rentang dari server, jadi di
     sini tidak perlu memotong tanggal lagi — cukup filter customer. */
  const struk = useMemo(() => {
    const nama = daftarCustomer.find((c) => c.id === customer)?.name;
    if (!nama) return data.struk;
    return data.struk.filter((s) => s.customer === nama);
  }, [customer, data.struk, daftarCustomer]);

  /* Tag area per nama customer datang dari data layer, bukan dihitung di
     sini lagi: peta itu harus sama dengan yang dipakai Beranda dan Piutang.
     Dulu halaman ini menyusun sendiri dan hanya di sini alias disertakan,
     jadi tiga halaman bisa menampilkan area berbeda dari data yang sama.

     Wajib di atas `barisDetail`, bukan di bawah: kolom Tag ikut masuk ke
     sana, jadi `tagUntukNama` harus sudah ada ketika barisDetail
     dihitung. Menaruhnya setelahnya membuat barisDetail membaca nilai
     yang belum pernah dihitung. */
  const { tagUntukNama } = data;

  /* Status struk membatasi tabel Detail Struk, juga membatasi rekap hasil
     pencarian menu supaya angka ringkasan sama dengan tab yang sedang dilihat. */
  const strukPerStatus = useMemo(
    () =>
      status === "hapus"
        ? struk.filter((s) => s.status === "terhapus")
        : struk.filter((s) => s.status !== "terhapus"),
    [struk, status],
  );

  /* Hasil fuzzy menu dihitung sekali untuk pencarian aktif. `tampil` berisi
     struk utuh, jadi baris tetap memperlihatkan seluruh isi struk. */
  const ringkasanCariMenu = useMemo(
    () =>
      cari.trim()
        ? ringkasMenu(strukPerStatus, cari)
        : { tampil: [], jumlahStruk: 0, totalPorsi: 0, rincian: [] },
    [strukPerStatus, cari],
  );

  /* Baris yang benar-benar tampil di tabel Detail Struk: `struk` sudah
     difilter rentang + customer, lalu disaring lagi oleh kotak pencarian
     dan diurutkan sesuai kolom yang diklik.

     Pencarian sengaja membandingkan seluruh isi baris yang relevan, bukan
     hanya kolom Customer: yang dicari kasir biasanya nomor struk ("048"),
     dan mengetik itu di kolom customer akan selalu kosong. Pencocokan
     dilakukan case-insensitive dan tanpa spasi di tepi, jadi "  sari  "
     tetap menemukan "Sari".

     Angka ikut dicari lewat `total` mentah, bukan hasil format rupiah —
     orang menulis "725500", bukan "Rp 725.500". Format rupiah memakai
     titik pemisah ribuan yang sama dengan teks lain, jadi mengira
     "2.725.500" sebagai satu token hanya menambah sumber Miss. */
  const barisDetail = useMemo(() => {
    /* Tab Aktif/Terhapus dulunya cuma mengubah angka di badge, tidak
       menyentuh baris yang tampil — `struk` dipakai apa adanya. Dipindah
       ke sini, dan itu yang membuat tabnya berarti: tanpa filter ini,
       "hapus struk" tidak akan terlihat efeknya karena barisnya tetap
       nangkring di tabel. */
    const perStatus: BarisStruk[] = strukPerStatus.map((s) => ({
      ...s,
      tag: tagUntukNama(s.customer).trim(),
    }));
    const kunci = cari.trim().toLowerCase();
    const strukCocokMenu = new Set(ringkasanCariMenu.tampil.map((s) => s.id));
    /* Tag ikut dicari karena area punya kaitan dengan kurir: satu area = satu
       kurir, jadi "semua kiriman Sutorejo" lebih sering ditanyakan
       daripada nama per struk. Kurir (yang diturunkan dari tag) juga dicari,
       supaya mengetik "Raka" atau "Yanto" langsung memfilter struk yang
       areanya masuk ke kurir itu — tanpa harus tahu tag alamatnya dulu. */
    const disaring = kunci
      ? perStatus.filter((s) => {
          const kurir = kurirDariTag(s.tag);
          return (
            [s.receiptNo, s.customer, s.tag, kurir, s.payment, s.status].some((t) =>
              t.toLowerCase().includes(kunci),
            ) || String(s.total).includes(kunci) || strukCocokMenu.has(s.id)
          );
        })
      : perStatus;
    return urutkan(disaring, urutan, kolomNilai);
  }, [strukPerStatus, cari, urutan, tagUntukNama, ringkasanCariMenu]);

  /* Selection is tied to currently visible live rows. Context changes clear
     it synchronously; refreshes also prune removed rows before they can print. */
  const barisPilih = useMemo(
    () => barisDetail.filter((sale) => sale.status !== "terhapus"),
    [barisDetail],
  );
  const idsTampil = useMemo(() => new Set(barisPilih.map((sale) => sale.id)), [barisPilih]);
  useEffect(() => {
    setStrukTerpilih((current) => {
      const next = new Set([...current].filter((id) => idsTampil.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [idsTampil]);
  const jumlahTerpilih = barisPilih.filter((sale) => strukTerpilih.has(sale.id)).length;
  const semuaTerpilih = barisPilih.length > 0 && jumlahTerpilih === barisPilih.length;

  const pilihSemuaTampil = (checked: boolean) => {
    setStrukTerpilih((current) => {
      const next = new Set([...current].filter((id) => idsTampil.has(id)));
      for (const id of idsTampil) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const cetakStrukTerpilih = () => {
    const dipilih = barisPilih
      .filter((sale) => strukTerpilih.has(sale.id))
      .sort((a, b) => {
        const waktu = new Date(a.completedIso).getTime() - new Date(b.completedIso).getTime();
        return waktu || a.receiptNo.localeCompare(b.receiptNo, "id-ID", { numeric: true });
      });
    void cetakStruk(
      dipilih.map((sale) => {
        const data = dataStrukDariSale(sale);
        return { html: strukHtml(data, setelanStruk), setelan: setelanStruk, judul: sale.receiptNo };
      }),
      setelanStruk,
    );
  };

  const ubahCari = (nilai: string) => {
    setStrukTerpilih(new Set());
    setCari(nilai);
  };
  const ubahUrutan = (kolom: string) => {
    setStrukTerpilih(new Set());
    toggle(kolom);
  };

  /* KOT bukan daftar struk: itu rekap per nama menu untuk rentang yang
     sama dengan laporan. Pakai data yang sudah difilter, supaya angka di
     KOT dan angka di laporan tidak pernah beda. */
  const omsetRentang = useMemo(
    () => struk.reduce((a, s) => a + (s.status === "terhapus" ? 0 : s.total), 0),
    [struk],
  );
  const jumlahTransaksi = struk.filter((s) => s.status !== "terhapus").length;
  const piutangRentang = useMemo(() => {
    const belum = struk.filter((s) => s.status === "belum");
    return {
      nominal: belum.reduce((a, s) => a + (s.total - (s.diskon ?? 0) + (s.ongkir ?? 0)), 0),
      count: belum.length,
    };
  }, [struk]);
  const labelRentangPendek = `${jumlahHari} hari`;

  /* Jumlah tab harus ikut rentang & filter. Angka tetap di sini pernah
    melompat ke 1.000 struk begitu tab Harian mengirim seluruh riwayat. */
  const jumlahAktif = struk.filter((x) => x.status !== "terhapus").length;
  const jumlahTerhapus = struk.filter((x) => x.status === "terhapus").length;

  /* Hapus = void, restore = balikin. Keduanya soft delete lewat
     `deleted_at`, dan setelahnya dataharus ditarik ulang PAKSA.
     `muatRentang` biasa akan skip karena rentangnya sama, jadi tanpa
     `segarkanRentang` tabelnya tetap nampilin struk yang barusan dihapus
     dan kelihatan seperti tombolnya mati. */
  const jalankan = async (s: Sale, aksi: "hapus" | "restore" | "permanen") => {
    setSedangProses(s.id);
    try {
      const hasil =
        aksi === "hapus"
          ? await hapusStruk(s.id)
          : aksi === "restore"
            ? await restoreStruk(s.id)
            : await hapusStrukPermanen(s.id);
      if (!hasil.ok) {
        setCatatan({ tone: "warn", text: hasil.pesan });
        return;
      }
      if (aksi !== "restore") {
        setStrukTerpilih((current) => {
          const next = new Set(current);
          next.delete(s.id);
          return next;
        });
      }
      await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
      setKonfirmasi(null);
      setKonfirmasiPermanen(null);
      /* Drawer ditutup setelah berhasil. `strukAktif` masih menunjuk
         objek lama — statusnya "lunas" walau barisnya sudah terhapus di
         server — dan drawer hanya mereset form kalau `receiptNo` berubah.
         Kalau dibiarkan terbuka, panelnya menampilkan struk seolah masih
         hidup, padahal sudah tidak ada. */
      setStrukAktif(null);
      setCatatan({
        tone: "ok",
        text:
          aksi === "hapus"
            ? `${s.receiptNo} dipindahkan ke Terhapus.`
            : aksi === "restore"
              ? `${s.receiptNo} dikembalikan ke Aktif.`
              : `${s.receiptNo} dihapus permanen.`,
      });
    } finally {
      setSedangProses(null);
    }
  };

  /* Muat ulang dari server, dengan laporan sebelum dan sesudahnya.
   *
   * Dulu satu-satunya tanda tombol ini bekerja adalah ikonnya yang
   * berputar — dan itu pun bergantung pada `data.status`, yang tetap
   * "live" selama muat ulang saat halaman sudah terisi. Hasilnya: ditekan,
   * tidak ada apa pun yang berubah di layar, dan kasir tidak tahu apakah
   * struk kasir sebelah sudah masuk atau tombolnya tidak jalan.
   *
   * Sekarang: ikon langsung berganti jadi pemutar begitu ditekan, dan
   * hasilnya dilaporkan lewat toast. Laporan gagal itu bagian penting —
   * "tidak ada struk baru" dan "server tidak terjawab" terlihat sama saja
   * di layar, padahal yang kedua berarti angka di halaman ini masih lama. */
  const segarkan = async () => {
    setMenyegarkan(true);
    setCatatan({ tone: "info", spin: true, text: "Menarik data terbaru dari server…" });
    const berhasil = await data.muatUlang();
    setMenyegarkan(false);
    setCatatan(
      berhasil
        ? { tone: "ok", text: "Data ditarik ulang — struk terbaru dari server sudah masuk." }
        : {
            tone: "warn",
            text: "Gagal menarik data dari server — angka di halaman ini masih yang lama.",
          },
    );
  };

  /* Tulis form Ubah Data.
   *
   * After success the range is refetched with `segarkanRentang`, not
   * `muatRentang`: the latter skips an unchanged range, so the table would keep
   * showing the old qty, price and notes even though the server has the new
   * ones.
   *
   * The drawer is left open so the cashier can go straight to Cetak Ulang, but
   * `strukAktif` has to be replaced with the refreshed object — it still points
   * at the pre-edit copy, so the header subtotal and the print preview would
   * keep using the old figures. */
  const simpanUbah = async (payload: UbahStrukInput): Promise<HasilUbah> => {
    setSedangProses(payload.saleId);
    try {
      const hasil = await ubahStruk(payload);
      if (!hasil.ok) {
        setCatatan({ tone: "warn", text: hasil.pesan ?? "Gagal menyimpan perubahan." });
        return hasil;
      }

      await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));

      const segar = (data.struk as Sale[]).find((s) => s.id === payload.saleId);
      if (segar) setStrukAktif(segar);

      setCatatan({
        tone: "ok",
        text:
          (hasil.dibuang ?? 0) > 0
            ? `${strukAktif?.receiptNo ?? "Struk"} disimpan. ${hasil.dibuang} item qty 0 dibuang.`
            : `${strukAktif?.receiptNo ?? "Struk"} disimpan.`,
      });
      return hasil;
    } catch (e) {
      const pesan = `Gagal menyimpan: ${(e as Error).message}`;
      setCatatan({ tone: "warn", text: pesan });
      return { ok: false, pesan };
    } finally {
      setSedangProses(null);
    }
  };

  /* Tandai Lunas dari drawer: cicil tepat sebanyak sisa tagihan, tanpa
     deposit. Refresh rentangnya sama dengan simpanUbah — status "Lunas"
     dihitung dari `paid_amount >= total`, jadi tanpa penarikan ulang Pill
     struknya tetap "Belum Lunas". */
  const tandaiLunas = async (s: Sale, opsi: { batch?: boolean } = {}): Promise<HasilPiutang> => {
    setSedangProses(s.id);
    try {
      const hasil = await lunasKanPiutang(s.id);
      if (!hasil.ok) {
        if (!opsi.batch) setCatatan({ tone: "warn", text: hasil.pesan });
        return hasil;
      }
      /* Status "Lunas" dihitung dari paid_amount >= total. Supabase sudah
         menulis paid_amount lewat lunasKanPiutang di atas; di sini yang
         dilakukan adalah menampilkannya segera — tanpa ini Pill struknya
         tetap "Belum Lunas" sampai rentang ditarik ulang, dan kasir
         mengira pelunasan tidak masuk. */
      if (!opsi.batch) {
        setStrukAktif((prev) =>
          prev && prev.id === s.id ? { ...prev, status: "lunas" } : prev,
        );
        await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
        const segar = (data.struk as Sale[]).find((x) => x.id === s.id);
        if (segar && segar.status === "lunas") setStrukAktif(segar);
        setCatatan({
          tone: "ok",
          text: `${s.receiptNo} dilunasi${hasil.deposit > 0 ? ` — Rp ${hasil.deposit.toLocaleString("id-ID")} masuk deposit` : ""}.`,
        });
      }
      return hasil;
    } catch (e) {
      const pesan = `Gagal mencatat pelunasan: ${(e as Error).message}`;
      if (!opsi.batch) setCatatan({ tone: "warn", text: pesan });
      return { ok: false, pesan };
    } finally {
      setSedangProses(null);
    }
  };

  const jalankanBulkLunas = async () => {
    const target = barisPilih.filter((sale) => strukTerpilih.has(sale.id) && sale.status !== "lunas");
    if (target.length === 0) {
      setKonfirmasiBulk(null);
      setCatatan({ tone: "warn", text: "Semua pilihan sudah lunas." });
      return;
    }
    setKonfirmasiBulk(null);
    setBatchBerjalan(true);
    setProgresBatch({ selesai: 0, total: target.length, label: "Menandai lunas" });
    let gagal = 0;
    try {
      for (let i = 0; i < target.length; i += 1) {
        const hasil = await tandaiLunas(target[i], { batch: true });
        if (!hasil.ok) gagal += 1;
        setProgresBatch({ selesai: i + 1, total: target.length, label: "Menandai lunas" });
      }
      setStrukTerpilih(new Set());
      if (gagal < target.length) {
        await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
      }
      setCatatan({
        tone: gagal ? "warn" : "ok",
        text: gagal
          ? `${target.length - gagal} transaksi berhasil, ${gagal} gagal.`
          : `${target.length} transaksi ditandai lunas.`,
      });
    } finally {
      setProgresBatch(null);
      setBatchBerjalan(false);
    }
  };

  const jalankanBulkHapus = async () => {
    const target = barisPilih.filter((sale) => strukTerpilih.has(sale.id) && sale.status !== "terhapus");
    if (target.length === 0) {
      setKonfirmasiBulk(null);
      return;
    }
    setKonfirmasiBulk(null);
    setBatchBerjalan(true);
    setProgresBatch({ selesai: 0, total: target.length, label: "Menghapus" });
    let gagal = 0;
    try {
      for (let i = 0; i < target.length; i += 1) {
        try {
          const hasil = await hapusStruk(target[i].id);
          if (!hasil.ok) gagal += 1;
        } catch {
          gagal += 1;
        }
        setProgresBatch({ selesai: i + 1, total: target.length, label: "Menghapus" });
      }
      setStrukTerpilih(new Set());
      if (gagal < target.length) {
        await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
      }
      setCatatan({
        tone: gagal ? "warn" : "ok",
        text: gagal
          ? `${target.length - gagal} transaksi berhasil, ${gagal} gagal.`
          : `${target.length} transaksi dipindahkan ke Terhapus.`,
      });
    } finally {
      setProgresBatch(null);
      setBatchBerjalan(false);
    }
  };

  /* Tandai lunas dengan uang diterima: kasir mengetik nominal, kelebihan
     masuk deposit atau dikembalikan tunai. */
  const lunasDenganUang = async (s: Sale, uangDiterima: number, keDeposit: boolean): Promise<HasilPiutang> => {
    setSedangProses(s.id);
    try {
      const hasil = await lunasDenganUangDiterima(s.id, uangDiterima, keDeposit);
      if (!hasil.ok) {
        setCatatan({ tone: "warn", text: hasil.pesan });
        return hasil;
      }

      setStrukAktif((prev) =>
        prev && prev.id === s.id ? { ...prev, status: "lunas" } : prev,
      );
      await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
      const segar = (data.struk as Sale[]).find((x) => x.id === s.id);
      if (segar && segar.status === "lunas") setStrukAktif(segar);

      const kembalian = (hasil as any).kembalian ?? 0;
      setCatatan({
        tone: "ok",
        text:
          `${s.receiptNo} diterima Rp ${uangDiterima.toLocaleString("id-ID")}` +
          `${kembalian > 0 ? ` — kembalian Rp ${kembalian.toLocaleString("id-ID")}` : ""}` +
          `${hasil.deposit > 0 ? ` — deposit Rp ${hasil.deposit.toLocaleString("id-ID")}` : ""}.`,
      });
      return hasil;
    } catch (e) {
      const pesan = `Gagal mencatat pembayaran: ${(e as Error).message}`;
      setCatatan({ tone: "warn", text: pesan });
      return { ok: false, pesan };
    } finally {
      setSedangProses(null);
    }
  };

  /* Batalkan lunas: buka konfirmasi. Penulisan dijalankan dari modal,
     sama seperti pola `onHapus`. */
  const batalLunasHandler = (s: Sale) => setKonfirmasiBatalLunas(s);

  /* Jalankan pembatalan lunas setelah dikonfirmasi. */
  const jalankanBatalLunas = async (s: Sale) => {
    setSedangProses(s.id);
    try {
      const hasil = await batalkanLunasPiutang(s.id);
      if (!hasil.ok) {
        setCatatan({ tone: "warn", text: hasil.pesan });
        return;
      }

      setStrukAktif((prev) =>
        prev && prev.id === s.id ? { ...prev, status: "belum" } : prev,
      );
      await data.segarkanRentang(tgl(effectiveRange.from), tgl(effectiveRange.to));
      const segar = (data.struk as Sale[]).find((x) => x.id === s.id);
      if (segar) setStrukAktif(segar);
      setKonfirmasiBatalLunas(null);

      setCatatan({
        tone: "ok",
        text: `${s.receiptNo} dikembalikan ke Belum Lunas.`,
      });
    } catch (e) {
      setCatatan({ tone: "warn", text: `Gagal membatalkan pelunasan: ${(e as Error).message}` });
    } finally {
      setSedangProses(null);
    }
  };

  /* Ubah tag alamat di master customer. Dipanggil dari drawer saat kasir
     mengganti tag lewat form Ubah Data. Kalau nama tidak ada di master,
     dibuat otomatis — tidak perlu mengimpor customer dulu.
     Setelah sukses, `perbaruiSetelahTulis` menyegarkan data customer
     dan tagUntukNama, jadi baris "Kurir" di drawer langsung berubah. */
  const ubahTagStruk = async (nama: string, tag: string): Promise<{ ok: boolean; pesan?: string }> => {
    const hasil = await tagCustomer(nama, tag);
    if (!hasil.ok) return hasil;
    await data.perbaruiSetelahTulis();
    return { ok: true };
  };

  /* Grafik memakai struk yang sedang tampil, jadi grafik dan tabel di bawahnya
     tidak mungkin beda.
     Per jam HANYA untuk rentang satu hari — untuk rentang seminggu atau
     sebulan, "jam berapa ramai" tidak bisa dijawab dari data itu dan
     perbandingan antar hari justru jadi kabur. */
  const perJam = jumlahHari === 1;
  const trenHarian = useMemo(() => trenPerHari(struk), [struk]);
  const trenJam = useMemo(() => (perJam ? trenPerJam(struk) : []), [struk, perJam]);
  const tren = perJam ? trenJam : trenHarian;

  /* Sumbu Y tidak boleh dikunci di 5 juta: per jam, omset satu jam cuma
     ratusan ribu, jadi grafiknya akan rata seperti garis datar dan
     kelihatan sepi padahal ramai. Batas atas dibulatkan ke angka yang enak
     dibaca supaya nilai teratas tidak persis menempel di garis. */
  const batasOmzet = useMemo(() => {
    const maks = Math.max(0, ...tren.map((t) => t.omset));
    if (maks <= 0) return 100_000;
    const langkah = maks <= 500_000 ? 100_000 : maks <= 5_000_000 ? 1_000_000 : 5_000_000;
    return Math.ceil((maks * 1.15) / langkah) * langkah;
  }, [tren]);

  /* "30 September 2026" untuk rentang satu hari — nama hari yang sedang
     dilihat, bukan nama bulan berjalan. */
  const labelPeriode = useMemo(() => {
    const f = effectiveRange.from;
    const t = effectiveRange.to;
    const bulan = (d: Date) => `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
    return f.getTime() === t.getTime() ? bulan(f) : `${bulan(f)} – ${bulan(t)}`;
  }, [effectiveRange]);

  const terlaris = useMemo(() => menuTerlarisDari(struk, 6), [struk]);
  const metode = useMemo(() => {
    const peta = new Map<string, number>();
    let total = 0;
    for (const x of struk) {
      if (x.status === "terhapus") continue;
      peta.set(x.payment, (peta.get(x.payment) ?? 0) + x.total);
      total += x.total;
    }
    return [...peta.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, v]) => ({ name, total: v, pct: total ? Math.round((v / total) * 100) : 0 }));
  }, [struk]);

  /* Kurir diturunkan dari tag area di customers, sama seperti script.js
     lama. Struk di halaman ini sudah terpotong rentang dan customer, jadi
     angkanya ikut terpotong — tidak perlu query kedua. */
  const ongkirRentang = useMemo(() => {
    const rekap = rekapOngkirPerKurir(
      struk.map((x) => ({
        ongkir: x.ongkir ?? 0,
        customerName: x.customer,
        statusTerhapus: x.status === "terhapus",
        tanggal: x.completedOn,
      })),
      tagUntukNama,
    );
    return { ...rekap, grup: grupPerKurir(rekap.rows) };
  }, [struk, tagUntukNama]);

  const kot = useMemo(
    () => buildKitchenOrderTicket(struk, effectiveRange.from, effectiveRange.to),
    [struk, effectiveRange],
  );

  /* Opsi tag untuk dropdown Tag Alamat di drawer: gabungan unik dari tag
     customer yang tidak kosong + tag dari KURIR_GROUPS, diurutkan. */
  const opsiTag = useMemo(() => {
    const set = new Set<string>();
    for (const c of data.customers) {
      if (c.tag?.trim()) set.add(c.tag.trim());
    }
    for (const g of KURIR_GROUPS) {
      for (const t of g.tags) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, "id-ID"));
  }, [data.customers]);

  /* Label rentang untuk judul laporan: "Hari ini, Rabu, 30 September 2026"
     untuk satu hari, "… - …" untuk rentang. Format ini ikut formatDateLabel
     di script.js lama supaya cetakan tidak berubah. */
  const labelRentangLaporan = useMemo(() => {
    const t = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return labelRentang(t(effectiveRange.from), t(effectiveRange.to));
  }, [effectiveRange]);

  /* Laporan memakai data yang sama dengan yang sedang tampil — rentang dan
     filter customer yang sama — supaya angka di kertas sama dengan angka di
     layar. Kalau laporan menarik sendiri, dua laporan bisa berbeda. */
  const cetakLaporanSekarang = useMemo(() => {
    return () => {
      if (struk.length === 0) return;
      const hidup = struk.filter((x) => x.status !== "terhapus");
      const totalOngkir = hidup.reduce((a, x) => a + (x.ongkir ?? 0), 0);
      const petaBayar = new Map<string, Pembayaran>();
      for (const x of hidup) {
        const cur = petaBayar.get(x.payment) ?? { name: x.payment, count: 0, total: 0 };
        cur.count += 1;
        cur.total += x.total;
        petaBayar.set(x.payment, cur);
      }
      const ongkirRekap = rekapOngkirPerKurir(
        hidup.map((x) => ({
          ongkir: x.ongkir ?? 0,
          customerName: x.customer,
          statusTerhapus: false,
          tanggal: x.completedOn,
        })),
        tagUntukNama,
      );

      cetakLaporan({
        struk: hidup,
        labelRentang: labelRentangLaporan,
        ringkasan: {
          omset: omsetRentang,
          transaksi: jumlahTransaksi,
          item: hidup.reduce((a, x) => a + x.itemCount, 0),
          ongkir: totalOngkir,
        },
        pembayaran: [...petaBayar.values()].sort((a, b) => b.total - a.total),
        ongkirPerTag: ongkirRekap.rows,
        ongkirTotal: ongkirRekap.total,
        kurirUntuk: (x) => kurirDariTag(tagUntukNama(x.customer)),
        dicetakPada: new Date().toLocaleString("id-ID", {
          day: "numeric",
          month: "long",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    };
  }, [struk, tagUntukNama, labelRentangLaporan, omsetRentang, jumlahTransaksi]);

  /* Export CSV memakai struk yang sama dengan laporan: rentang + filter
     customer yang sama. Kalau menarik data sendiri, file yang diunduh bisa
     berisi transaksi yang tidak terlihat di layar.

     Tombolnya mati kalau rentang ini benar-benar kosong: klik yang tidak
     melakukan apa-apa terasa lebih baik daripada file CSV berisi header
     saja yang nanti dibuka Excel. */
  const exportCsvSekarang = useMemo(() => {
    return () => {
      const hasil = exportPenjualanCsv(
        { struk, labelRentang: labelRentangLaporan },
        tgl(effectiveRange.from),
        tgl(effectiveRange.to),
      );
      setCatatan(
        hasil.ok
          ? { tone: "ok", text: `${hasil.baris} baris transaksi diexport ke ${hasil.namaFile}.` }
          : { tone: "warn", text: hasil.pesan },
      );
    };
  }, [struk, labelRentangLaporan, effectiveRange]);

  const jumlahExport = struk.filter((s) => s.status !== "terhapus").length;

  /* F4 = cetak laporan, seperti di aplikasi lama. */
  const pintasan = useMemo(() => ({ F4: cetakLaporanSekarang }), [cetakLaporanSekarang]);
  usePintasan(pintasan);

  return (
    <div>
      <PageHeader
        title="Dashboard Penjualan"
        sub="Ringkasan omzet, closing harian, dan detail transaksi."
        action={
          /* Action TIDAK dilebar penuh di bawah sm. PageHeader memakai
             justify-between, jadi blok action tetap duduk di kiri dan
             ikut isinya — tombol selebar layar hanya terlihat seperti
             banner, bukan kendali.

             Tingginya campur dengan sengaja: "Export CSV" satu-satunya
             tombol berteks dan tingginya h-11, sedangkan dua tombol ikon
             memakai h-10 bawaan `IconButton` — bentuk yang sama dengan
             tombol ikon di header halaman lain. Yang dijaga bukan
             keseragaman tinggi, melainkan target sentuh yang tidak
             mengecil di layar sempit: di 390px ketiganya masih
             berdampingan (44 + 110 + 44 + jarak = 214px). */
          <div className="flex items-center gap-2">
            {/* Muat ulang data. Sebelumnya satu-satunya cara menyegarkan
                halaman ini adalah me-refresh browser — padahal struk dari
                perangkat lain (kasir kedua) hanya muncul setelah data ditarik
                ulang, dan halaman ini yang paling lama dibiarkan terbuka.

                Saat sibuk, ikonnya BERGANTI jadi pemutar berputar — bukan
                ikon yang sama yang diputar. Dua alasan: ikon panah berputar
                gampang terbaca sebagai "sedang memuat halaman" padahal yang
                berjalan menarik data di belakang, dan pergantian bentuk
                adalah tanda yang tidak bisa dikacaukan oleh animasi yang
                belum jalan di perangkat lambat. */}
            <IconButton
              onClick={() => void segarkan()}
              disabled={menyegarkan || data.status === "memuat"}
              sibuk={menyegarkan}
              label="Muat ulang data"
              title={
                menyegarkan
                  ? "Sedang menarik data dari server"
                  : "Muat ulang dari server — struk dari perangkat lain ikut masuk"
              }
            >
              {menyegarkan ? (
                <svg
                  viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
                  strokeLinecap="round" className="h-[18px] w-[18px] animate-spin" aria-hidden="true"
                >
                  <path d="M12 3v3" />
                  <path d="M12 18v3" />
                  <path d="M3 12h3" />
                  <path d="M18 12h3" />
                  <path d="M5.6 5.6l2.1 2.1" />
                  <path d="M16.3 16.3l2.1 2.1" />
                  <path d="M18.4 5.6l-2.1 2.1" />
                  <path d="M7.7 16.3l-2.1 2.1" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
                  strokeLinecap="round" strokeLinejoin="round"
                  className="h-[18px] w-[18px]"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 1 1-3.5-7.1" />
                  <path d="M21 4v5h-5" />
                </svg>
              )}
            </IconButton>
            <button
              onClick={exportCsvSekarang}
              disabled={jumlahExport === 0}
              title={
                jumlahExport === 0
                  ? "Belum ada transaksi di rentang ini"
                  : `Export CSV — ${jumlahExport} transaksi, ${labelRentangPendek}`
              }
              className="h-11 shrink-0 whitespace-nowrap rounded-full border border-input bg-card px-4 text-sm font-semibold transition-colors enabled:hover:border-ring disabled:cursor-not-allowed disabled:opacity-45"
            >
              Export CSV
            </button>
            {/* Tombol icon saja: F4 tetap jalan, shortcut-nya ada di title
                dan aria-label. Menulis "F4" di dalam tombol memudahkan
                pembaca, tapi jadi lubang di layout — tombol ini duduk di
                baris yang sama dengan "Export CSV". */}
            <IconButton
              onClick={cetakLaporanSekarang}
              disabled={jumlahTransaksi === 0}
              label="Cetak laporan penjualan (F4)"
              title={
                jumlahTransaksi === 0
                  ? "Belum ada transaksi di rentang ini"
                  : `Cetak laporan penjualan (F4) — ${labelRentangPendek}, ${jumlahTransaksi} transaksi`
              }
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
                strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true">
                <path d="M6 9V3h12v6M6 19H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 15h10v6H7v-6Z" />
              </svg>
            </IconButton>
          </div>
        }
      />

      {/* Baris filter. Di bawah sm tiap kontrol jadi satu baris penuh:
            `w-64`/`w-72` di dalam flex-wrap pada layar 390px menyisakan
            ruang kosong di sebelah kanan dan membuat tombol berikutnya
            turun setengah — terbaca seperti layout yang gagal, bukan
            pilihan yang disengaja. Tabs tetap boleh melebar penuh dan
            menggulir horizontal sendiri. */}
      <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <Tabs
          className="self-start"
          value={range}
          onChange={(id) => {
            setStrukTerpilih(new Set());
            setRange(id);
            if (id !== "Custom") setCustom(null);
          }}
          items={[
            { id: "Harian", label: "Harian" },
            { id: "Mingguan", label: "Mingguan" },
            { id: "Bulanan", label: "Bulanan" },
            { id: "Custom", label: "Custom" },
          ]}
        />

        <Select
          className="w-full sm:w-64"
          ariaLabel="Filter customer"
          searchable
          searchPlaceholder="Cari nama atau alamat…"
          value={customer}
          onChange={(value) => {
            setStrukTerpilih(new Set());
            setCustomer(value);
          }}
          options={[
            { value: "semua", label: "Semua customer" },
            ...daftarCustomer.map((c) => ({
              value: c.id,
              label: c.name,
              hint: c.tag ?? undefined,
              keywords: kurirDariTag(c.tag ?? "") || undefined,
            })),
          ]}
        />

        <DateRangePicker
          className="w-full sm:w-72"
          value={effectiveRange}
          onChange={(r) => {
            setStrukTerpilih(new Set());
            setCustom(r);
            if (r) setRange("Custom");
          }}
          /* Klik tanggal kedua sudah menentukan rentangnya. Tarik sekarang:
             tombol "Terapkan" masih perlu satu gerakan tangan lagi, dan
             selama itu datanya sudah mendarat. */
          onPratinjau={(r) => void data.praRentang(tgl(r.from), tgl(r.to))}
        />

        <span className="self-start rounded-full bg-muted px-3 py-1.5 text-xs font-semibold text-muted-foreground figure sm:self-auto">
          {jumlahHari} hari
        </span>

        {/* Angka di kartu dan tabel masih milik rentang sebelumnya sampai
            tarikan selesai. Jeda itu biasanya tidak terasa (rentangnya sudah
            dipanaskan lebih dulu), tapi pada rentang custom yang benar-benar
            baru permintaannya harus jalan dulu — dan tanpa keterangan, layar
            yang tidak berubah terbaca sebagai tombol yang tidak bekerja. */}
        {menungguRentang ? (
          <span className="self-start text-xs font-semibold text-muted-foreground sm:self-auto">
            Memuat rentang…
          </span>
        ) : null}
      </div>

      {/* KPI dihitung dari struk yang sedang ditampilkan, bukan dari angka
          tetap: kartu ini dan tabel di bawahnya harus selalu sama. */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile
          label="Omset"
          value={rupiah(omsetRentang)}
          hint={labelRentangPendek}
          tone="accent"
        />
        <StatTile label="Transaksi" value={String(jumlahTransaksi)} hint="pada rentang ini" />
        <StatTile
          label="Rata-rata"
          value={rupiahShort(jumlahTransaksi > 0 ? Math.round(omsetRentang / jumlahTransaksi) : 0)}
          hint="per transaksi"
        />
        <StatTile
          label="Piutang"
          value={rupiahShort(piutangRentang.nominal)}
          hint={`${piutangRentang.count} struk`}
          tone="warn"
        />
      </div>

      {/* chart + payment */}
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card
          fillBody
          className="min-h-[300px] sm:min-h-[340px]"
          title={<CardTitle hint>{perJam ? `Omset per jam · ${labelPeriode}` : `Omset harian · ${labelPeriode}`}</CardTitle>}
        >
          <ChartBox fill>
            {(w, h) => {
              /* Sama seperti di Beranda: di layar sempit sumbu Y dan jumlah
                 tick X memakan sebagian besar lebar chart, jadi lebar axes,
                 jumlah tick, dan jarak tick ikut mengikuti lebar yang benar-
                 benar tersedia. Tanpa ini chart melebar keluar kartu di
                 tablet, tempat lebarnya cukup untuk sepenuhnya tapi tidak
                 cukup untuk sumbu Y 60px + tick X setiap 4 label. */
              const sempit = w < 420;
              return (
                <AreaChart
                  width={w}
                  height={h}
                  data={tren}
                  margin={{ top: 8, right: 8, left: sempit ? 0 : -8, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="gPenjualan" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.5} />
                      <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={perJam ? (sempit ? 3 : 2) : (sempit ? 7 : 4)}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  <YAxis tickLine={false} axisLine={false} width={sempit ? 44 : 60} tickCount={sempit ? 4 : 6} domain={[0, batasOmzet]}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickFormatter={(v: number) => ringkasTick(v)} />
                  <Tooltip
                    content={<ChartTip kind={perJam ? "Jam" : "Tanggal"} />}
                    cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "4 4" }}
                  />
                  <Area type="monotone" dataKey="omset" stroke="var(--chart-3)" strokeWidth={3}
                    fill="url(#gPenjualan)" {...CHART_ANIM} />
                </AreaChart>
              );
            }}
          </ChartBox>
        </Card>

        <Card title="Metode Pembayaran">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <ChartDonut data={metode} />
            <ul className="min-w-0 flex-1 space-y-2.5">
              {metode.map((m, i) => (
                <li key={m.name} className="flex items-center gap-2 text-sm">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: CHART[i % CHART.length] }} />
                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                  <span className="font-semibold figure">{m.pct}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      {/* menu terlaris + KOT + kurir.
          Urutannya mengikuti alur kerja: lihat menu yang laku → cetak KOT →
          lihat ongkir. Ongkir paling sempit karena isinya cuma 4 baris.

          Breakpoint dua kolom mulai di lg, bukan xl. Tablet punya ruang
          untuk dua kolom yang nyaman; memaksakan tiga kolom hanya di xl
          berarti tablet (768-1280px) turun ke satu kolom dengan tinggi
          tetap 340px, dan KOT + BarChart + KurirCard jadi tiga kartu
          setinggi itu, masing-masing dengan banyak ruang kosong —
          sementara donut pembayaran di sebelahnya tetap melebar penuh. */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(0,0.7fr)]">
        <Card
          fillBody
          /* min-h, bukan h: tinggi mengikuti isi kartu di mobile/tablet
             supaya tidak ada kotak kosong 340px yang isinya 4 baris.
             Di xl kartu ini disejajarkan dengan KOT di sebelahnya lewat
             h tetap pada masing-masing kartu. */
          className="min-h-[300px] xl:h-[340px]"
          title={`Menu Terlaris (${labelRentangPendek})`}
        >
          <ChartBox fill>
            {(w, h) => (
              <BarChart width={w} height={h} data={terlaris} layout="vertical" margin={{ top: 4, right: 34, left: 4, bottom: 4 }}>
                <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="4 4" />
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={Math.min(132, Math.round(w * 0.34))} tickLine={false} axisLine={false}
                  tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  content={<ChartTip format={(v) => `${v} terjual`} />}
                />
                <Bar dataKey="qty" fill="var(--chart-3)" radius={8} barSize={14} {...CHART_ANIM}>
                  {/* Angkanya ditulis di dalam chart, bukan cuma di tooltip:
                      angka ini yang dicari supervisor, jadi harus terbaca
                      tanpa perlu hover. */}
                  <LabelList
                    dataKey="qty"
                    position="insideRight"
                    offset={10}
                    style={{ fill: "var(--primary-foreground)", fontSize: 11, fontWeight: 700 }}
                  />
                </Bar>
              </BarChart>
            )}
          </ChartBox>
        </Card>

        <KotCard ticket={kot} />


        <Card fillBody className="min-h-[300px] xl:h-[340px]" title="Ongkir per Kurir">
          <KurirCard
            kurir={ongkirRentang.grup}
            total={ongkirRentang.total}
            rentang={labelRentangPendek}
          />
        </Card>
      </div>

      {/* detail struk */}
      <Card
        className="mt-4 px-3 py-5 sm:p-5"
        title="Detail Struk"
        /* `self-start`: Tabs di header Card yang melebar penuh menyisakan
           ruang kosong setelah tab terakhir. */
        action={
          <Tabs
            className="self-start"
            value={status}
            onChange={(value) => {
              setStrukTerpilih(new Set());
              setStatus(value);
            }}
            items={[
              { id: "aktif", label: "Aktif", count: jumlahAktif },
              { id: "hapus", label: "Terhapus", count: jumlahTerhapus },
            ]}
          />
        }
      >
        {/* Pencarian + pengurutan baris. Kotak cari jadi selebar layar di bawah
            sm: kalau hanya ikut flex dengan lebar tetap, sisa ruang habis
            dipakai tombol "Batal" yang ikut terpotong. */}
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <TableSearch
            value={cari}
            onChange={ubahCari}
            placeholder="Cari no struk, customer, atau nama menu..."
            className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px]"
          />
          {/* Jumlah yang tampil harus jujur soal hasil saringan, bukan
             jumlah keseluruhan: tanpa ini, mengetik yang tidak cocok
              membuat tabel kosong tanpa penjelasan. */}
          {cari.trim() ? (
            <button
              onClick={() => ubahCari("")}
              className="h-9 shrink-0 rounded-full border border-border px-3 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            >
              {barisDetail.length} dari {struk.length} · Batal
            </button>
          ) : null}
          {cari.trim() && ringkasanCariMenu.rincian.length > 0 ? (
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="min-w-0 break-words text-xs text-muted-foreground sm:basis-full"
            >
              {/* Angka yang ditanya lebih dulu ("ada berapa orang order rawon"),
                  rincian menu menyusul supaya tidak mendahului jawabannya. */}
              {`${ringkasanCariMenu.jumlahStruk} struk · ${ringkasanCariMenu.totalPorsi} porsi · `}
              {ringkasanCariMenu.rincian.length === 1
                ? ringkasanCariMenu.rincian[0].nama
                : ringkasanCariMenu.rincian
                    .slice(0, 3)
                    .map((item) => `${item.nama} (${item.porsi})`)
                    .join(", ") +
                  (ringkasanCariMenu.rincian.length > 3
                    ? `, +${ringkasanCariMenu.rincian.length - 3} lagi`
                    : "")}
            </p>
          ) : null}
        </div>

        {jumlahTerpilih > 0 ? (
          <div className="mb-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" role="group" aria-label="Aksi struk terpilih">
            <button
              type="button"
              onClick={() => setKonfirmasiBulk("lunas")}
              disabled={batchBerjalan}
              className="h-9 min-w-0 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:shrink-0 sm:px-4"
            >
              Tandai Lunas
            </button>
            <button
              type="button"
              onClick={cetakStrukTerpilih}
              disabled={batchBerjalan}
              className="h-9 min-w-0 rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:shrink-0 sm:px-4"
            >
              Cetak ulang {jumlahTerpilih} struk
            </button>
            <button
              type="button"
              onClick={() => setKonfirmasiBulk("hapus")}
              disabled={batchBerjalan}
              className="col-span-2 h-9 rounded-full border border-destructive px-3 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-1 sm:shrink-0"
            >
              Hapus
            </button>
            <span className="col-span-2 self-center text-xs text-muted-foreground sm:col-span-1" role="status" aria-live="polite">
              {jumlahTerpilih} struk dipilih dari baris yang tampil.
            </span>
            {progresBatch ? (
              <span className="col-span-2 text-xs font-medium text-muted-foreground sm:basis-full" role="status" aria-live="polite">
                {progresBatch.label} {progresBatch.selesai}/{progresBatch.total}
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Customer jadi kolom pertama agar tetap terbaca sejak posisi awal.
            Tabel tunggal dipakai di semua layar; sisanya digeser horizontal. */}
        <div className="relative min-w-0">
          <div
            ref={tabelScrollRef}
            tabIndex={0}
            role="region"
            aria-label="Tabel Detail Struk, geser horizontal untuk melihat kolom lainnya"
            className="max-h-[65vh] overflow-auto overscroll-contain [scroll-padding-left:240px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            onPointerDownCapture={(e) => {
              posisiAwalPointer.current = { x: e.clientX, y: e.clientY };
              abaikanKlikSetelahGeser.current = false;
            }}
            onPointerMoveCapture={(e) => {
              const awal = posisiAwalPointer.current;
              if (!awal) return;
              if (Math.hypot(e.clientX - awal.x, e.clientY - awal.y) > 8) {
                abaikanKlikSetelahGeser.current = true;
              }
            }}
            onPointerUpCapture={() => {
              posisiAwalPointer.current = null;
            }}
            onPointerCancelCapture={() => {
              posisiAwalPointer.current = null;
            }}
            onClickCapture={(e) => {
              /* `detail === 0` adalah aktivasi keyboard; jangan menahannya. */
              if ((e.target as HTMLElement).closest("[data-checkbox-control]")) {
                abaikanKlikSetelahGeser.current = false;
                return;
              }
              if (abaikanKlikSetelahGeser.current && e.detail !== 0) {
                e.preventDefault();
                e.stopPropagation();
                abaikanKlikSetelahGeser.current = false;
              }
            }}
          >
            <table className="w-full min-w-[1090px] table-fixed text-sm">
              <colgroup>
                <col className="w-[240px]" />
                <col className="w-[170px]" />
                <col className="w-[130px]" />
                <col className="w-[170px]" />
                <col className="w-[130px]" />
                <col className="w-[130px]" />
                <col className="w-[120px]" />
              </colgroup>
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th
                  scope="col"
                  aria-sort={urutan?.kolom === "customer" ? (urutan.arah === "asc" ? "ascending" : "descending") : "none"}
                  className="sticky left-0 top-0 z-30 w-[240px] min-w-[240px] max-w-[240px] border-r border-border bg-card px-2 pb-2 pt-2 text-left font-semibold"
                >
                  <div className="flex items-start gap-1">
                    {status !== "hapus" ? (
                      <div data-checkbox-control onClick={(event) => event.stopPropagation()} className="mt-[2px]">
                        <Checkbox
                          checked={semuaTerpilih}
                          indeterminate={jumlahTerpilih > 0 && !semuaTerpilih}
                          disabled={barisPilih.length === 0}
                          label={`Pilih semua ${barisPilih.length} struk Aktif yang tampil; ${jumlahTerpilih} dipilih`}
                          onChange={pilihSemuaTampil}
                          ukuran="sm"
                        />
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => ubahUrutan("customer")}
                      className={`group -mb-1 -ml-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:text-foreground ${urutan?.kolom === "customer" ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      <span>Customer</span>
                      <span
                        aria-hidden="true"
                        className={`text-[10px] leading-none transition-opacity ${urutan?.kolom === "customer" ? "opacity-100" : "opacity-0 group-hover:opacity-40"}`}
                      >
                        {urutan?.kolom === "customer" ? (urutan.arah === "asc" ? "▲" : "▼") : "▼"}
                      </span>
                    </button>
                  </div>
                </th>
                <SortableTh kolom="no" urutan={urutan} onToggle={ubahUrutan} className="sticky top-0 z-20 bg-card pt-2">
                  No Struk
                </SortableTh>
                <SortableTh kolom="tag" urutan={urutan} onToggle={ubahUrutan} className="sticky top-0 z-20 bg-card pt-2">
                  Tag
                </SortableTh>
                <SortableTh kolom="waktu" urutan={urutan} onToggle={ubahUrutan} className="sticky top-0 z-20 bg-card pt-2">
                  Waktu
                </SortableTh>
                <SortableTh kolom="total" urutan={urutan} onToggle={ubahUrutan} align="right" className="sticky top-0 z-20 bg-card pt-2 pr-5">
                  Total
                </SortableTh>
                <SortableTh kolom="status" urutan={urutan} onToggle={ubahUrutan} className="sticky top-0 z-20 bg-card pl-5 pt-2">
                  Status
                </SortableTh>
                <th scope="col" className="sticky top-0 z-20 bg-card pb-2 pt-2 text-right font-semibold">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {barisDetail.map((s) => (
                <tr
                  key={s.receiptNo}
                  onClick={() => setStrukAktif(s)}
                  tabIndex={0}
                  role="button"
                  onKeyDown={(e) => {
                    if ((e.target as HTMLElement).closest("[data-checkbox-control]")) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setStrukAktif(s);
                    }
                  }}
                  /* Baris terpilih diberi latar yang sama dengan tabel Piutang
                     (`bg-muted/70`), supaya seleksi tidak cuma bergantung pada
                     centang kecil di kolom kiri. */
                  className={`group cursor-pointer border-b border-border transition-colors last:border-0 ${
                    strukTerpilih.has(s.id) ? "bg-muted/70" : "hover:bg-muted/50"
                  }`}
                >
                  {/* Vertical padding sets single-line rows to 44px; wrapped
                      names grow only for their second line.

                      Sel ini sticky dan punya latar sendiri, jadi latar baris
                      TIDAK tembus ke sini — tanpa cabang terpilih di bawah,
                      kolom Customer tetap putih sementara kolom lain hijau. */}
                  <td
                    className={`sticky left-0 z-10 w-[240px] min-w-[240px] max-w-[240px] border-r border-border px-2 py-[11px] transition-colors ${
                      strukTerpilih.has(s.id) ? "bg-muted/70" : "bg-card group-hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-1 leading-5">
                      <NamaCustomerPinned teks={s.customer} />
                      {status !== "hapus" ? (
                        <div
                          data-checkbox-control
                          onClick={(event) => event.stopPropagation()}
                          className="order-first shrink-0"
                        >
                          <Checkbox
                            checked={strukTerpilih.has(s.id)}
                            label={`Pilih struk ${s.receiptNo} untuk ${s.customer}`}
                            onChange={(checked) => {
                              setStrukTerpilih((current) => {
                                const next = new Set(current);
                                if (checked) next.add(s.id);
                                else next.delete(s.id);
                                return next;
                              });
                            }}
                            ukuran="sm"
                          />
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td className="py-1 text-xs font-normal text-muted-foreground figure">{s.receiptNo}</td>
                  <td className="py-1">
                    {s.tag ? (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                        {s.tag}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">{TANPA_TAG}</span>
                    )}
                  </td>
                  <td className="py-1 text-muted-foreground figure">{s.completedAt}</td>
                  <td className="py-1 pr-5 text-right font-semibold figure">{rupiah(s.total)}</td>
                  <td className="py-1 pl-5">
                    {s.status === "lunas" && <Pill tone="success">Lunas</Pill>}
                    {s.status === "belum" && <Pill tone="warning">Belum Lunas</Pill>}
                    {s.status === "terhapus" && <Pill tone="danger">Terhapus</Pill>}
                  </td>
                  <td className="py-1 text-right">
                    {/* `stopPropagation` wajib: seluruh baris ini adalah
                        tombol besar yang membuka detail struk. Tanpa
                        penghentian, klik "Hapus" akan membuka drawer DAN
                        sekaligus menyiapkan konfirmasi — dua aksi untuk
                        satu klik. */}
                    {s.status === "terhapus" ? (
                      /* Dua ikon berdampingan, bukan dua kata: kolom Aksi
                         tidak perlu selebar "Hapus permanen", dan bentuknya
                         (panah berputar vs api) sudah bedakan tanpa dibaca.
                         stopPropagation pindah ke pembungkusnya supaya dua
                         tombol ini tetap tidak membuka drawer. */
                      <div
                        className="flex items-center justify-end gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <IkonAksi
                          label={"Kembalikan struk " + s.receiptNo + " ke tab Aktif"}
                          title="Kembalikan ke Aktif"
                          onClick={() => void jalankan(s, "restore")}
                          disabled={sedangProses === s.id}
                        >
                          <IkonRestore />
                        </IkonAksi>
                        <IkonAksi
                          label={"Hapus permanen struk " + s.receiptNo}
                          title="Hapus permanen — tidak bisa dikembalikan"
                          nada="hapus"
                          onClick={() => setKonfirmasiPermanen(s)}
                          disabled={sedangProses === s.id}
                        >
                          <IkonHapusPermanen />
                        </IkonAksi>
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setKonfirmasi(s);
                        }}
                        disabled={sedangProses === s.id}
                        className="h-8 rounded-full border border-border px-3 text-xs font-semibold text-muted-foreground transition-colors hover:border-destructive hover:text-destructive disabled:opacity-40"
                      >
                        Hapus
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {/* Tabel kosong tanpa penjelasan sama dengan error: yang
                  terjadi bisa "salah cari" atau memang tidak ada struk
                  di rentang ini, dan keduanya perlu kalimat yang
                  berbeda supaya kasir tahu harus mengetik apa. */}
              {barisDetail.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    {cari.trim()
                      ? `Tidak ada struk yang cocok dengan "${cari.trim()}".`
                      : "Tidak ada struk pada rentang dan filter ini."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          </div>
          {adaKolomLanjutan ? (
            <div
              aria-hidden="true"
              data-testid="detail-struk-scroll-fade"
              className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-card to-transparent"
            />
          ) : null}
        </div>
      </Card>

      <StrukDrawer
        sale={strukAktif ? { ...strukAktif, tag: tagUntukNama(strukAktif.customer) } : null}
        onClose={() => setStrukAktif(null)}
        /* Void dari drawer tidak langsung menulis: yang dipanggil hanya
           membuka konfirmasi. Menulis dari dalam drawer tanpa konfirmasi
           berarti satu klik menghapus struk. */
        onHapus={(s) => setKonfirmasi(s)}
        onRestore={(s) => void jalankan(s, "restore")}
        onHapusPermanen={(s) => setKonfirmasiPermanen(s)}
        onSimpan={simpanUbah}
        onLunas={tandaiLunas}
        onLunasDiterima={lunasDenganUang}
        onBatalLunas={batalLunasHandler}
        onUbahTag={ubahTagStruk}
        /* Katalog menu dimuat saat diminta, bukan saat halaman dibuka:
           Penjualan tidak butuh 1.095 produk untuk menampilkan tabel struk,
           dan menunggu katalognya berarti menunggu tanpa alasan. */
        produk={data.produk}
        onMintaProduk={() => data.pastikanProduk()}
        produkDimuat={data.produkDimuat}
        produkMemuat={data.produkMemuat}
        sedangProses={strukAktif !== null && sedangProses === strukAktif.id}
        opsiTag={opsiTag}
      />

      <Modal
        open={konfirmasiBulk !== null}
        onClose={() => !batchBerjalan && setKonfirmasiBulk(null)}
        title={konfirmasiBulk === "lunas" ? `Tandai lunas ${jumlahTerpilih} struk?` : `Hapus ${jumlahTerpilih} struk?`}
        footer={
          <div className="flex gap-2">
            <button onClick={() => setKonfirmasiBulk(null)} className={btnGhost + " flex-1"} disabled={batchBerjalan}>
              Batal
            </button>
            <button
              onClick={() => void (konfirmasiBulk === "lunas" ? jalankanBulkLunas() : jalankanBulkHapus())}
              disabled={batchBerjalan}
              className={
                konfirmasiBulk === "hapus"
                  ? "h-11 flex-1 rounded-full bg-destructive px-4 font-semibold text-white transition-opacity disabled:opacity-50"
                  : "h-11 flex-1 rounded-full bg-primary px-4 font-semibold text-primary-foreground transition-opacity disabled:opacity-50"
              }
            >
              {konfirmasiBulk === "lunas" ? "Ya, tandai lunas" : "Ya, hapus"}
            </button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">
          {konfirmasiBulk === "lunas"
            ? "Setiap struk yang belum lunas akan dibayar tepat sebesar sisa tagihan. Deposit tidak berubah."
            : "Struk aktif akan dipindahkan ke Terhapus. Data tetap bisa dikembalikan dari tab Terhapus."}
        </p>
      </Modal>

      {/* Konfirmasi hapus.

          Hapus struk itu keputusan yang tidak bisa dibalik dari sisi kasir
          ( harus lewat tab Terhapus), jadi konfirmasi di sini menyebut nomornya
          dan akibatnya. Tanpa itu, satu klik salah target akan menghapus
          struk yang sebenarnya masih hidup. */}
      <Modal
        open={konfirmasi !== null}
        onClose={() => setKonfirmasi(null)}
        title="Hapus struk ini?"
        subtitle={konfirmasi ? `${konfirmasi.receiptNo} · ${konfirmasi.customer}` : undefined}
        footer={
          <div className="flex gap-2">
            <button onClick={() => setKonfirmasi(null)} className={btnGhost + " flex-1"}>
              Batal
            </button>
            <button
              onClick={() => konfirmasi && void jalankan(konfirmasi, "hapus")}
              disabled={sedangProses === konfirmasi?.id}
              className="h-11 flex-1 rounded-full bg-destructive px-4 font-semibold text-white transition-opacity disabled:opacity-50"
            >
              {sedangProses === konfirmasi?.id ? "Menghapus..." : "Ya, hapus struk"}
            </button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">
          Struk akan dipindahkan ke tab <strong className="text-foreground">Terhapus</strong> dan
          dikeluarkan dari omset, KPI, dan piutang. Datanya tidak hilang — bisa dikembalikan dari
          tab Terhapus selama masih ada di rentang tanggal ini.
        </p>
      </Modal>

      {/* Konfirmasi hapus permanen.

          Struk ini sudah tidak ada di omset, KPI, maupun piutang — jadi
          menghapus barisnya tidak mengubah satu pun angka di halaman ini.
          Yang hilang adalah buktinya: kalau ternyata struk ini salah hapus,
          tidak ada jalan lagi untuk membacanya. Karena itu modal ini menyebut
          nomornya, nominalnya, dan mencatat bahwa tidak bisa dibalikin. */}
      <Modal
        open={konfirmasiPermanen !== null}
        onClose={() => setKonfirmasiPermanen(null)}
        title="Hapus permanen?"
        subtitle={
          konfirmasiPermanen
            ? `${konfirmasiPermanen.receiptNo} · ${konfirmasiPermanen.customer} · ${rupiah(konfirmasiPermanen.total)}`
            : undefined
        }
        footer={
          <div className="flex gap-2">
            <button onClick={() => setKonfirmasiPermanen(null)} className={btnGhost + " flex-1"}>
              Batal
            </button>
            <button
              onClick={() => konfirmasiPermanen && void jalankan(konfirmasiPermanen, "permanen")}
              disabled={sedangProses === konfirmasiPermanen?.id}
              className="h-11 flex-1 rounded-full bg-destructive px-4 font-semibold text-white transition-opacity disabled:opacity-50"
            >
              {sedangProses === konfirmasiPermanen?.id ? "Menghapus..." : "Ya, hapus permanen"}
            </button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">
          Baris struk ini beserta seluruh rincian item dan pembayarannya{" "}
          <strong className="text-foreground">dihapus dari database</strong>. Angka di halaman ini
          tidak berubah — struknya sudah tidak dihitung di omset, KPI, maupun piutang.
        </p>
        <p className="mt-2 text-sm font-semibold text-destructive">
          Tidak bisa dikembalikan, tidak ada backup di aplikasi ini. Kalau struk ini ternyata
          masih dibutuhkan, tekan Batal dan biarkan di tab Terhapus.
        </p>
      </Modal>

      {/* Konfirmasi batalkan lunas.
          Tidak bisa dibalik dari sini — harus lewat Tandai Lunas lagi. */}
      <Modal
        open={konfirmasiBatalLunas !== null}
        onClose={() => setKonfirmasiBatalLunas(null)}
        title="Batalkan lunas?"
        subtitle={
          konfirmasiBatalLunas
            ? `${konfirmasiBatalLunas.receiptNo} · ${konfirmasiBatalLunas.customer} · ${rupiah(konfirmasiBatalLunas.total)}`
            : undefined
        }
        footer={
          <div className="flex gap-2">
            <button onClick={() => setKonfirmasiBatalLunas(null)} className={btnGhost + " flex-1"}>
              Batal
            </button>
            <button
              onClick={() => konfirmasiBatalLunas && void jalankanBatalLunas(konfirmasiBatalLunas)}
              disabled={sedangProses === konfirmasiBatalLunas?.id}
              className="h-11 flex-1 rounded-full bg-warning font-semibold text-white transition-opacity disabled:opacity-50"
            >
              {sedangProses === konfirmasiBatalLunas?.id ? "Memproses..." : "Ya, batalkan lunas"}
            </button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">
          Riwayat pembayaran struk ini akan dihapus dan deposit dikembalikan.
          Status struk kembali menjadi <strong className="text-foreground">Belum Lunas</strong>.
        </p>
      </Modal>

      {/* Toast laporan hasil aksi (hapus / restore / permanen / export).
          Dipakai komponen yang sama dengan halaman lain supaya timer
          hilangnya seragam — dan supaya tidak ada lagi toast yang hanya
          hilang setelah halaman di-refresh. */}
      <Toast toast={catatan} />
    </div>
  );
}
