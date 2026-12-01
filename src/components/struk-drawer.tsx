import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

import { Drawer } from "@/components/ui/drawer";
import { SheetBawah } from "@/components/ui/sheet-bawah";
import { TeksPotong } from "@/components/ui/tooltip";
import { Modal } from "@/components/ui/modal";
import { Struk, type StrukHandle } from "@/components/struk";
import { Pill } from "@/components/ui/card";
import { btnGhost, btnPrimary, inputClass } from "@/components/ui/kit";
import { IkonAksi, IkonHapusPermanen, IkonRestore } from "@/components/ui/ikon-aksi";
import { Select, type SelectOption } from "@/components/ui/select";
import { rupiah } from "@/lib/format";
import { formatRupiah } from "@/lib/struk";
import { kurirDariTag } from "@/lib/kurir";
import { useSetelan } from "@/lib/setelan";
import type { HasilUbah, UbahStrukInput } from "@/lib/supabase-tulis";
import type { HasilPiutang } from "@/lib/piutang-tulis";
import { InputRupiah } from "@/components/ui/input-rupiah";
import { cariOpsiItem, opsiItemStruk, type OpsiItemStruk } from "@/lib/pilih-item-struk";
import type { Product } from "@/lib/menu-seed";
import type { Sale } from "@/lib/sale";

/* ==========================================================================
   Detail Struk — drawer yang dibuka dari tabel Detail Struk.

   Isinya tiga hal yang selalu ditanyakan: apa saja yang dibeli, uangnya
   bagaimana, dan siapa yang mengantar. Aksi edit/cetak ulang duduk di kaki
   drawer, tidak di dalam daftar, supaya tabelnya tetap ringkas.
   ========================================================================== */

const STATUS_TONE = { lunas: "success", belum: "warning", terhapus: "danger" } as const;
const STATUS_LABEL = { lunas: "Lunas", belum: "Belum Lunas", terhapus: "Dihapus" } as const;

/* -------------------------------------------------------------------------
   Form Ubah Data

   `sendNote`, bukan `address`. Kolom `sales.send_note` yang dicetak struk
   sebagai "CATATAN KIRIM"; alamat customer tidak pernah masuk ke kertas, jadi
   field "Alamat Kirim" yang lama hanya menghasilkan data yang tidak terlihat
   di mana pun — dan membiarkan kasir mengira mengeditnya berarti sesuatu.

   `note` per baris ikut dibawa karena struk mencetaknya sebagai catatan item
   ("saos bnyakin", "tanpa lombok") dan KOT membacanya untuk dapur. Sebelumnya
   keduanya hilang begitu Cetak Ulang ditekan, walau struk aslinya memuatnya.
   -------------------------------------------------------------------------- */

/* `id` dibuat wajib di sini (walau di `SaleLine` opsional) karena baris form
   selalu dibangun lewat `formDariStruk`, dan hanya baris form yang dikirim ke
   `ubahStruk`. `id: 0` berarti baris tanpa primary key — lihat `formDariStruk`.

   `baru` menandai baris yang ditambahkan lewat "Tambah item": baris itu belum
   ada di `sale_items`, jadi `ubahStruk` harus INSERT, bukan PATCH. Ditandai
   eksplisit karena baris hasil baca yang tidak punya primary key juga ber-id 0,
   dan menebak keduanya sama berarti menulis ulang seluruh struk. `name` dan
   varian hanya dipakai jalur INSERT itu. */
type BarisForm = {
  id: number;
  name: string;
  variant: string;
  /** Angka, atau "" selagi inputnya sedang kosong. "" adalah keadaan
   *  nyata dari kotak yang belum diisi — dipaksa jadi 0 berarti kasir
   *  tidak bisa menghapus isinya untuk mengetik ulang angkanya dari
   *  awal, karena setiap bolong buru-buru dijejal angka 0. */
  qty: number | "";
  price: number;
  note: string;
  baru?: boolean;
  productClientId?: string;
  variantClientId?: string;
};
type FormUbah = { customer: string; sendNote: string; lines: BarisForm[] };

const FORM_KOSONG: FormUbah = { customer: "", sendNote: "", lines: [] };

function formDariStruk(sale: Sale): FormUbah {
  return {
    customer: sale.customer,
    sendNote: sale.sendNote ?? "",
    lines: (sale.lines ?? []).map((l) => ({
      /* `?? 0` menandai baris yang tidak punya id. `ubahStruk` menolak
         angka itu daripada menulis ke `id=eq.0`. */
      id: l.id ?? 0,
      name: l.name,
      variant: l.variant,
      qty: l.qty,
      price: l.price,
      note: l.note ?? "",
    })),
  };
}

function useFormUbah() {
  return useState<FormUbah>(FORM_KOSONG);
}

/** Baris yang akan hilang kalau disimpan dalam keadaan sekarang: qty-nya 0
 *  atau minus. Nama barisnya dipakai untuk peringatan sebelum disimpan —
 *  konfirmasi tanpa nama tidak membuat orang berhenti sebelum menekan Simpan. */
function barisDibuang(lines: BarisForm[]): BarisForm[] {
  return lines.filter((l) => (Number(l.qty) || 0) <= 0);
}

/* Panel yang ikut bentuk layar: bottom sheet (SheetBawah) di mobile & tablet,
   panel kanan (Drawer) di desktop — pola sama dengan menu.tsx dan
   customer.tsx. `width` hanya milik Drawer (lebar panel), `maxH` hanya
   milik SheetBawah (batas tinggi). */
function Panel({
  isMobile,
  maxH,
  width,
  ...rest
}: { isMobile: boolean } & React.ComponentProps<typeof SheetBawah> & {
    width?: string;
  }) {
  return isMobile ? (
    <SheetBawah maxH={maxH} {...rest} />
  ) : (
    <Drawer width={width} {...rest} />
  );
}

export function StrukDrawer({
  sale,
  onClose,
  onHapus,
  onRestore,
  onHapusPermanen,
  onSimpan,
  onLunas,
  onLunasDiterima,
  onBatalLunas,
  onUbahTag,
  produk,
  onMintaProduk,
  produkDimuat = false,
  produkMemuat = false,
  sedangProses = false,
  opsiTag = [],
}: {
  sale: Sale | null;
  onClose: () => void;
  /** Void struk. Kosong = aksi disembunyikan (dipakai struk contoh). */
  onHapus?: (sale: Sale) => void;
  onRestore?: (sale: Sale) => void;
  /** Hapus permanen. Kosong = aksi disembunyikan. Pemanggilnya yang membuka
   *  konfirmasi — drawer ini tidak menulis apa pun sendiri. */
  onHapusPermanen?: (sale: Sale) => void;
  /** Tulis form Ubah Data ke server. Kosong = tombol Simpan disembunyikan,
   *  karena tanpa ini "✓ Tersimpan" cuma bohong: tidak ada yang masuk
   *  database dan seluruh ketikan hilang saat drawer ditutup. */
  onSimpan?: (payload: UbahStrukInput) => Promise<HasilUbah>;
  /** Tandai struk ini lunas (cicil tepat sebanyak sisa). Kosong = tombol
   *  Tandai Lunas disembunyikan, sama seperti aksi lain yang butuh penulis. */
  onLunas?: (sale: Sale) => Promise<HasilPiutang>;
  /** Tandai lunas dengan uang diterima (input nominal). Kosong = blok
   *  disembunyikan (pola yang sama dengan `onLunas`). */
  onLunasDiterima?: (sale: Sale, uangDiterima: number, keDeposit: boolean) => Promise<HasilPiutang>;
  /** Batalkan lunas (kembalikan ke Belum Lunas). Kosong = tombol
   *  disembunyikan. Drawer tidak menulis sendiri — konfirmasi di halaman,
   *  sama seperti pola `onHapus`. */
  onBatalLunas?: (sale: Sale) => void;
  /** Ubah tag alamat customer. Kosong = tanpa aksi edit. Dipanggil hanya
   *  kalau tag berubah. */
  onUbahTag?: (namaCustomer: string, tag: string) => Promise<{ ok: boolean; pesan?: string }>;
  /** Katalog menu untuk "Tambah item". Kosong = katalognya belum dimuat. */
  produk?: Product[];
  /** Dipanggil saat kasir membuka pemilih menu. Katalog Penjualan dimuat
   *  sesuai kebutuhan: 1.095 produk tidak diambil untuk struk yang cuma
   *  dilihat. */
  onMintaProduk?: () => void;
  /** True kalau katalog SUDAH selesai ditarik. "Belum dimuat" dan "memang
   *  kosong" pesannya berbeda, dan menyamakan keduanya membuat kasir mengira
   *  menunya sudah dihapus. */
  produkDimuat?: boolean;
  /** True selagi katalog ditarik. */
  produkMemuat?: boolean;
  /** True selama request ke server berjalan — tombol dinonaktifkan supaya
   *  dua klik cepat tidak mengirim dua permintaan. */
  sedangProses?: boolean;
  /** Daftar tag alamat yang dikenal, untuk dropdown Tag Alamat di mode edit. */
  opsiTag?: string[];
}) {
  const [mode, setMode] = useState<"lihat" | "edit" | "cetak">("lihat");
  const [tersimpan, setTersimpan] = useState(false);
  const [galatSimpan, setGalatSimpan] = useState<string | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  /* Tandai Lunas. Pesannya ditahan sampai struk berikutnya dibuka, supaya
     kegagalan tidak menghilang bersama animasi yang berjalan sendiri. */
  const [lunasSedang, setLunasSedang] = useState(false);
  const [lunasPesan, setLunasPesan] = useState<{ ok: boolean; text: string } | null>(null);
  const [uangDiterima, setUangDiterima] = useState<number>(0);
  const [pembayaranBuka, setPembayaranBuka] = useState(false);
  const [galatPembayaran, setGalatPembayaran] = useState<string | null>(null);
  /* Id baris yang sudah dibuang dari form lewat tombol hapus. Dikirim ke
     `ubahStruk` sebagai `hapusIds` supaya barisnya benar-benar dihapus dari
     `sale_items`, bukan hanya menghilang dari layar. */
  const [hilang, setHilang] = useState<number[]>([]);
  /* Preview receipt lives in mode "cetak". Ref needed so "Cetak Ulang" can
     call its own print() — the button used to just setMode("cetak"), which
     was a no-op while already in that mode. */
  const strukRef = useRef<StrukHandle>(null);
  /* Cetak ulang harus memakai setelan yang benar-benar aktif, bukan
     STRUK_DEFAULT. Kalau kasir menyetel 80mm, struk yang dicetak ulang akan
     tetap 48mm dan keluar terpotong. */
  const [setelan] = useSetelan();
  const [form, setForm] = useFormUbah();
  const [ongkir, setOngkir] = useState<number>(0);
  const [tagForm, setTagForm] = useState("");
  /* Pemilih menu untuk baris baru. Ditutup setiap kali drawer pindah struk,
     supaya daftar pilihan tidak menyambung dari struk sebelumnya. */
  const [pilihBuka, setPilihBuka] = useState(false);

  /* Mobile SML & tablet: "Detail Struk" tampil sebagai bottom sheet
     (Panel → SheetBawah), desktop tetap panel kanan. Pola sama dengan
     menu.tsx dan customer.tsx. */
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    /* Guard matchMedia: lingkungan uji (jsdom) tidak punya media query. */
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 1279px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [cariMenu, setCariMenu] = useState("");

  /* Opsi dibangun dari katalog yang sudah dimuat; kosong selama katalog
     belum diminta, dan itu ditampilkan sebagai "memuat", bukan sebagai
     "menu tidak ada". */
  const semuaOpsi = useMemo(() => opsiItemStruk(produk ?? []), [produk]);
  const { tampil: opsiTampil, total: opsiTotal } = cariOpsiItem(semuaOpsi, cariMenu);

  /* Opsi dropdown Tag Alamat: "— Tanpa tag —" dulu, lalu nilai tagForm saat
     ini (kalau tidak ada di opsiTag), lalu semua opsiTag yang dikenal. */
  const opsiTagOptions = useMemo((): SelectOption[] => {
    const hasil: SelectOption[] = [{ value: "", label: "— Tanpa tag —" }];
    const dikenal = new Set(opsiTag);
    if (tagForm.trim() && !dikenal.has(tagForm.trim())) {
      hasil.push({ value: tagForm.trim(), label: tagForm.trim() });
    }
    for (const t of opsiTag) {
      hasil.push({ value: t, label: t });
    }
    return hasil;
  }, [opsiTag, tagForm]);

  /* Buka dengan isi struk yang dipilih. Dilakukan di sini supaya panel
     selalu mulai dari data yang benar, tidak dari sisa edit sebelumnya. */
  const key = sale?.receiptNo ?? "";
  const [lastKey, setLastKey] = useState("");
  if (sale && key !== lastKey) {
    setLastKey(key);
    setMode("lihat");
    setTersimpan(false);
    setGalatSimpan(null);
    setPilihBuka(false);
    setCariMenu("");
    setLunasPesan(null);
    setUangDiterima(0);
    setPembayaranBuka(false);
    setGalatPembayaran(null);
    setHilang([]);
    setForm(formDariStruk(sale));
    setOngkir(sale.ongkir ?? 0);
    setTagForm(sale.tag ?? "");
  }

  const subtotal = form.lines.reduce((a, l) => a + l.price * (Number(l.qty) || 0), 0);
  const diskon = sale?.diskon ?? 0;
  const totalBaru = Math.max(0, subtotal + ongkir);
  const totalLama = sale?.total ?? 0;
  const tagihanPembayaran = sale ? sale.total - (sale.usedDeposit ?? 0) : 0;
  const langkahNominal =
    tagihanPembayaran < 50_000 ? 10_000 : tagihanPembayaran <= 500_000 ? 50_000 : tagihanPembayaran <= 1_000_000 ? 100_000 : 500_000;
  const nominalPertama = Math.ceil((tagihanPembayaran + 1) / langkahNominal) * langkahNominal;
  const nominalCepat = [0, 1, 2, 3].map((i) => nominalPertama + i * langkahNominal);

  const ubahBaris = (i: number, patch: Partial<{ qty: number | ""; price: number; note: string }>) =>
    setForm((f) => ({
      ...f,
      lines: f.lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)),
    }));

  /* Hapus eksplisit: barisnya langsung hilang dari daftar, bukan dijadikan
     qty 0. Kasir yang salah pilih menu (tertekan B padahal maksudnya A)
     harus bisa membuang barisnya dan memilih ulang dari pemilih menu,
     persis urutan kerja itu.
     Baris lama dicatat `hilang` supaya `ubahStruk` menghapusnya dari
     `sale_items` saat Simpan — baris yang dibuang diam-diam dari form tanpa
     tanda itu tidak akan pernah berhenti ada di database. Baris baru belum
     ada di server, jadi cukup hilang dari form. */
  const hapusBaris = (i: number) => {
    const l = form.lines[i];
    if (!l) return;
    if (!l.baru && l.id > 0) {
      setHilang((h) => (h.includes(l.id) ? h : [...h, l.id]));
    }
    setForm((f) => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }));
  };

  /* Tandai lunas tanpa mengetik nominal di Piutang. Hasilnya ditampilkan di
     tempat; status Pill ikut berubah begitu penulisnya menyegarkan rentang. */
  const tandaiLunas = async () => {
    if (!sale || !onLunas || lunasSedang) return;
    setLunasPesan(null);
    setLunasSedang(true);
    try {
      const hasil = await onLunas(sale);
      setLunasPesan(
        hasil.ok
          ? { ok: true, text: "Pelunasan dicatat — struk ini sekarang Lunas." }
          : { ok: false, text: hasil.pesan },
      );
    } catch (e) {
      setLunasPesan({ ok: false, text: `Gagal mencatat pelunasan: ${(e as Error).message}` });
    } finally {
      setLunasSedang(false);
    }
  };

  /* Tandai lunas dengan uang diterima. Hasil sukses kembali ke drawer;
     kegagalan tetap di modal agar kasir bisa langsung memperbaiki nominal. */
  const lunasDenganUang = async (keDeposit: boolean) => {
    const tagihan = sale ? sale.total - (sale.usedDeposit ?? 0) : 0;
    if (!sale || !onLunasDiterima || lunasSedang || uangDiterima < tagihan) return;
    setGalatPembayaran(null);
    setLunasSedang(true);
    try {
      const hasil = await onLunasDiterima(sale, uangDiterima, keDeposit);
      if (hasil.ok) {
        setLunasPesan({ ok: true, text: "Pembayaran dicatat — struk ini sekarang Lunas." });
        setPembayaranBuka(false);
        setUangDiterima(0);
      } else {
        setGalatPembayaran(hasil.pesan);
      }
    } catch (e) {
      setGalatPembayaran(`Gagal mencatat pembayaran: ${(e as Error).message}`);
    } finally {
      setLunasSedang(false);
    }
  };

  const bukaPembayaran = () => {
    if (!sale) return;
    setLunasPesan(null);
    setGalatPembayaran(null);
    setUangDiterima(sale.total - (sale.usedDeposit ?? 0));
    setPembayaranBuka(true);
  };

  /* Item yang tidak tercatat saat transaksi dulu — pelanggan menambah satu
     menu lewat chat, kasir lupa memasukkannya. Tanpa ini satu-satunya jalan
     adalah membatalkan struk dan mengetik ulang seluruh orderan.

     Baris baru mulai dari qty 1 dan harga variannya; varian berharga custom
     mulai dari 0 karena hanya kasir yang tahu nominalnya. */
  const tambahItem = (o: OpsiItemStruk) => {
    setForm((f) => ({
      ...f,
      lines: [
        ...f.lines,
        {
          id: 0,
          baru: true,
          name: o.name,
          variant: o.variant,
          qty: 1,
          price: o.price,
          note: "",
          productClientId: o.productClientId,
          variantClientId: o.variantClientId,
        },
      ],
    }));
    setPilihBuka(false);
    setCariMenu("");
  };

  const bukaPilihItem = () => {
    onMintaProduk?.();
    setPilihBuka(true);
  };

  /* Menulis ke server. Gagal = tetap di mode edit dan alasannya ditampilkan;
     keluar dari mode edit padahal tidak ada yang tersimpan adalah cara paling
     cepat membuat kasir mengira perubahannya sudah masuk. */
  const simpan = async () => {
    if (!sale || !onSimpan || menyimpan) return;
    setGalatSimpan(null);
    setMenyimpan(true);
    try {
      const hasil = await onSimpan({
        saleId: sale.id,
        customer: form.customer,
        sendNote: form.sendNote,
        ongkir,
        diskon,
        lines: form.lines.map((l) => ({
          id: l.id,
          /* "" (kotak yang kosong) sama dengan 0: barisnya nanti dibuang
             aturan qty 0 yang sudah ada. */
          qty: Number(l.qty) || 0,
          price: l.price,
          note: l.note,
          /* Hanya baris baru yang dibawa; baris lama cukup id karena PATCH
             tidak menyentuh nama maupun variannya. */
          baru: l.baru,
          name: l.name,
          variant: l.variant,
          productClientId: l.productClientId,
          variantClientId: l.variantClientId,
        })),
        /* Baris yang dihapus lewat tombol: dikirim terpisah supaya server
           menghapus barisnya dari sale_items juga. */
        hapusIds: hilang,
      });
      if (!hasil.ok) {
        setGalatSimpan(hasil.pesan ?? "Gagal menyimpan perubahan.");
        return;
      }
      /* antrean hapus kosong lagi — daftar yang tersimpan sudah sama dengan
         state di layar, dan menekan Simpan kedua tidak boleh mengulang DELETE. */
      setHilang([]);
      /* Simpan tag ke master customer kalau berubah. Dipanggil setelah
         onSimpan sukses supaya urutannya: struk dulu, baru customer. */
      if (onUbahTag && tagForm !== (sale?.tag ?? "")) {
        try {
          const hasilTag = await onUbahTag(sale!.customer, tagForm);
          if (!hasilTag.ok) {
            setGalatSimpan(hasilTag.pesan ?? "Gagal menyimpan tag alamat.");
            return;
          }
        } catch (e) {
          setGalatSimpan(`Gagal menyimpan tag: ${(e as Error).message}`);
          return;
        }
      }
      /* Total naik = `paid_amount` jadi lebih kecil dari total, jadi struk
         berbalik jadi "Belum Lunas". Diberi tahu di sini, bukan dibiarkan
         muncul sendiri di tabel tanpa penjelasan. */
      if (hasil.statusBerubah) {
        setGalatSimpan(
          `Tersimpan, tapi struk jadi BELUM LUNAS: total naik dari Rp ${totalLama.toLocaleString("id-ID")} ke Rp ${(hasil.total ?? totalBaru).toLocaleString("id-ID")}, sedangkan uang yang sudah dibayar tidak berubah.`,
        );
      } else {
        setGalatSimpan(null);
      }
      setTersimpan(true);
      setTimeout(() => {
        setTersimpan(false);
        setMode("lihat");
      }, 620);
    } catch (e) {
      setGalatSimpan(`Gagal menyimpan: ${(e as Error).message}`);
    } finally {
      setMenyimpan(false);
    }
  };


  return (
    <>
    <Panel
        isMobile={isMobile}
        open={sale !== null}
        onClose={() => {
          if (pembayaranBuka) setPembayaranBuka(false);
          else onClose();
        }}
        title={
          sale ? (
            <TeksPotong teks={sale.customer} />
          ) : (
            "Detail Struk"
          )
        }
        subtitle={sale ? `${sale.receiptNo} · ${setelan.receiptWidth}mm` : undefined}
        width="sm:max-w-[480px]"
        footer={
          sale && (
            <AnimatePresence mode="wait" initial={false}>
              {mode === "lihat" && (
                <motion.div
                  key="lihat"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className="flex items-center gap-2"
                >
                  {/* Aksi void/restore ada di drawer, bukan cuma di baris
                      tabel. Drawer adalah tempat kasir berada saat sedang
                      mengecek satu struk — jadi tombol "Void" harus
                      terjangkau tanpa menutup panel dulu. Meletakkan aksi
                      ini hanya di baris tabel memaksa menutup drawer, buka
                      lagi, lalu klik baris yang benar. */}
                  {sale.status === "terhapus" ? (
                    /* Struk terhapus punya dua jalan keluar: dikembalikan, atau dihapus
                       permanen. Keduanya icon-only supaya kaki drawer tetap
                       muat untuk "Ubah Data" + "Cetak Ulang". Restore tidak
                       perlu konfirmasi (dapat dibalikin); hapus permanen
                       membuka konfirmasi di halaman, bukan langsung menulis. */
                    <div className="flex items-center gap-2">
                      <IkonAksi
                        label={"Kembalikan struk " + sale.receiptNo + " ke tab Aktif"}
                        title="Kembalikan ke Aktif"
                        ukuran="md"
                        onClick={() => onRestore?.(sale)}
                        disabled={!onRestore || sedangProses}
                      >
                        <IkonRestore />
                      </IkonAksi>
                      <IkonAksi
                        label={"Hapus permanen struk " + sale.receiptNo}
                        title="Hapus permanen — tidak bisa dikembalikan"
                        nada="hapus"
                        ukuran="md"
                        onClick={() => onHapusPermanen?.(sale)}
                        disabled={!onHapusPermanen || sedangProses}
                      >
                        <IkonHapusPermanen />
                      </IkonAksi>
                    </div>
                  ) : (
                    /* Ikon aja, bukan tulisan "Void". Kata "void" bahasa
                       kasir dan tidak selalu berarti batal: struk yang
                       dibatalkan struknya masih ada di tab Terhapus dan bisa
                       dikembalikan. Ikon tong sampah langsung
                       menyampaikan "buang dari daftar aktif" tanpa perlu
                       diterjemahkan dulu, dan tetap punya aria-label plus
                       title supaya maknanya tidak hilang untuk pembaca
                       layar. */
                    <button
                      onClick={() => onHapus?.(sale)}
                      disabled={!onHapus || sedangProses}
                      aria-label={`Hapus struk ${sale.receiptNo}`}
                      title={`Hapus struk ${sale.receiptNo} — bisa dikembalikan dari tab Terhapus`}
                      className={
                        "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border " +
                        "text-muted-foreground transition-colors hover:border-destructive hover:text-destructive " +
                        "disabled:opacity-40"
                      }
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.75}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-[18px] w-[18px]"
                        aria-hidden="true"
                      >
                        <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6" />
                      </svg>
                    </button>
                  )}
                  <button
                    onClick={() => setMode("edit")}
                    className={btnGhost + " flex-1"}
                  >
                    Ubah Data
                  </button>
                  <button onClick={() => setMode("cetak")} className={btnPrimary + " flex-1"}>
                    Cetak Ulang
                  </button>
                </motion.div>
              )}

              {mode === "edit" && (
                <motion.div
                  key="edit"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className="flex items-center gap-2"
                >
                  {tersimpan && (
                    <motion.span
                      initial={{ opacity: 0, scale: 0.7 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.7 }}
                      transition={{ type: "spring", stiffness: 500, damping: 22 }}
                      className="inline-flex h-11 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground"
                    >
                      ✓ Tersimpan
                    </motion.span>
                  )}
                  <button
                    onClick={() => {
                      setGalatSimpan(null);
                      setMode("lihat");
                    }}
                    disabled={tersimpan || menyimpan}
                    className={btnGhost + " disabled:opacity-40"}
                  >
                    Kembali
                  </button>
                  {/* Rendered only when there is a writer. A permanently disabled "Simpan"
                    is worse than no button: it looks like the action exists,
                    and clicking it explains nothing. */}
                  {onSimpan && (
                    <motion.button
                      onClick={() => void simpan()}
                      disabled={tersimpan || menyimpan}
                      whileTap={{ scale: 0.96 }}
                      className={btnPrimary + " disabled:opacity-40"}
                    >
                      {menyimpan ? "Menyimpan…" : "Simpan"}
                    </motion.button>
                  )}
                </motion.div>
              )}

              {mode === "cetak" && (
                <motion.div
                  key="cetak"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className="flex gap-2"
                >
                  <button onClick={() => setMode("lihat")} className={btnGhost}>
                    Kembali
                  </button>
                  {/* Gunakan ref struk, bukan mode: `setMode("cetak")` di
                      dalam mode "cetak" itu set state ke nilai yang sama,
                      jadi nol-op dan dialog cetak tidak pernah muncul.
                      PRINTER_DEFAULT.receiptWidth juga bukan sumber
                      kebenaran di sini — setelan bisa 80mm. */}
                  <button
                    onClick={() => void strukRef.current?.cetak()}
                    className={btnPrimary}
                  >
                    Cetak Ulang
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          )
        }
      >
        {sale && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={STATUS_TONE[sale.status]}>{STATUS_LABEL[sale.status]}</Pill>
              <Pill>{sale.payment}</Pill>
              <Pill>{sale.completedAt}</Pill>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {mode === "lihat" && (
                <motion.div
                  key="rincian"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="space-y-4"
                >
                  <section>
                    <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Rincian Item
                    </h3>
                    <ul className="divide-y divide-border rounded-2xl border border-border">
                      {form.lines.map((l, i) => (
                        <li key={i} className="flex items-center gap-3 p-3">
                          <span className="figure w-7 shrink-0 rounded-lg bg-accent py-0.5 text-center text-xs font-bold text-accent-foreground">
                            {l.qty}×
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{l.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {l.variant} · {rupiah(l.price)} / porsi
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-semibold figure">
                            {rupiah(l.price * (Number(l.qty) || 0))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section>
                    <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Pembayaran
                    </h3>
                    <dl className="space-y-1.5 rounded-2xl border border-border p-3 text-sm">
                      <Line label="Subtotal" value={formatRupiah(subtotal)} />
                      {/* Baris "Diskon" disembunyikan kalau isinya cuma
                          ongkir yang menulis ulang dirinya sendiri.

                          Kolom `discount` di tabel sales bukan diskon harga:
                          aplikasi lama menulis ongkir ke sana. `ongkirDari`
                          sudah mengetahuinya dan menghitung ongkir dari
                          `total - subtotal`, jadi menampilkan kedua kolom
                          sekaligus berarti ongkir yang sama muncul dua
                          kali — dan penjumlahannya terlihat salah:
                          45.000 - 15.000 + 15.000 = 45.000 padahal total
                          60.000. Baris diskon baru muncul kalau nilainya
                          memang berbeda dari ongkir, yaitu struk berdiskon
                          asli. */}
                      {diskon !== ongkir && (
                        <Line label="Diskon" value={rupiah(diskon)} />
                      )}
                      <Line label="Ongkir" value={rupiah(ongkir)} />
                      {(sale.usedDeposit ?? 0) > 0 && (
                        <Line label="Deposit terpakai" value={rupiah(-(sale.usedDeposit ?? 0))} />
                      )}
                      <div className="flex items-center justify-between border-t border-border pt-1.5 text-base font-bold">
                        <dt>Total</dt>
                        <dd className="figure">{rupiah(sale.total - (sale.usedDeposit ?? 0))}</dd>
                      </div>
                      <Line label="Dibayar dengan" value={sale.payment} />
                    </dl>

                    {/* Tandai lunas dari sini, tanpa pindah ke halaman
                        Piutang dan mengetik nominalnya lagi. Sisa yang
                        tercatat dihitung server, bukan dari total di layar
                        — struk dengan cicilan sebagian tetap tertangani
                        dengan benar.

                        Pembayaran uang tunai memakai modal agar nominal, kembalian,
                        dan tujuan kembalian terlihat sebelum dicatat. */}
                    {sale.status === "belum" && (
                      <>
                        {onLunasDiterima ? (
                          <div className="mt-2 space-y-2">
                            <button
                              type="button"
                              onClick={bukaPembayaran}
                              disabled={sedangProses}
                              className={btnPrimary + " min-h-11 w-full disabled:opacity-40"}
                            >
                              Tandai Lunas
                            </button>
                            {lunasPesan && (
                              <p
                                role="alert"
                                className={
                                  "mt-1.5 rounded-2xl px-3.5 py-2.5 text-xs font-medium " +
                                  (lunasPesan.ok
                                    ? "bg-primary/10 text-primary"
                                    : "bg-destructive/10 text-destructive")
                                }
                              >
                                {lunasPesan.text}
                              </p>
                            )}
                          </div>
                        ) : onLunas && (
                          <div className="mt-2">
                            <button
                              type="button"
                              onClick={() => void tandaiLunas()}
                              disabled={lunasSedang || sedangProses}
                              className={btnPrimary + " w-full disabled:opacity-40"}
                            >
                              {lunasSedang ? "Menyimpan…" : "Tandai Lunas"}
                            </button>
                            {lunasPesan && (
                              <p
                                role="alert"
                                className={
                                  "mt-1.5 rounded-2xl px-3.5 py-2.5 text-xs font-medium " +
                                  (lunasPesan.ok
                                    ? "bg-primary/10 text-primary"
                                    : "bg-destructive/10 text-destructive")
                                }
                              >
                                {lunasPesan.text}
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {/* Batalkan lunas — hanya untuk struk yang sudah Lunas.
                        Konfirmasi dilakukan di halaman (pola `onHapus`). */}
                    {sale.status === "lunas" && onBatalLunas && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => onBatalLunas(sale)}
                          disabled={sedangProses}
                          className={btnGhost + " w-full disabled:opacity-40"}
                        >
                          Batalkan Lunas
                        </button>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Menghapus riwayat pembayaran &amp; mengembalikan deposit struk ini.
                        </p>
                      </div>
                    )}
                  </section>

                  <section>
                    <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Pengiriman
                    </h3>
                    <dl className="space-y-1.5 rounded-2xl border border-border p-3 text-sm">
                      <Line label="Customer" value={sale.customer} />
                      <Line label="Alamat" value={sale.address ?? "—"} />
                      <Line label="Tag Alamat" value={sale.tag?.trim() ? sale.tag : "—"} />
                      <Line label="Kurir" value={sale.tag?.trim() ? (kurirDariTag(sale.tag) || "—") : "Ambil sendiri"} />
                    </dl>
                  </section>
                </motion.div>
              )}

              {mode === "edit" && (
                <motion.div
                  key="edit"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="space-y-3"
                >
                  <label className="block">
                    <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Nama Customer
                    </span>
                    <input
                      value={form.customer}
                      onChange={(e) => setForm({ ...form, customer: e.target.value })}
                      className={inputClass}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Catatan Kirim
                    </span>
                    <input
                      aria-label="Catatan kirim"
                      value={form.sendNote}
                      onChange={(e) => setForm({ ...form, sendNote: e.target.value })}
                      className={inputClass}
                      placeholder=" Dicetak di struk sebagai CATATAN KIRIM"
                    />
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Yang muncul di kertas. Alamat customer sudah tersimpan di
                      data customer dan tidak dicetak di struk.
                    </span>
                  </label>

                  {onUbahTag && (
                    <div className="block">
                      <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Tag Alamat
                      </span>
                      <Select
                        ariaLabel="Tag alamat"
                        value={tagForm}
                        onChange={setTagForm}
                        options={opsiTagOptions}
                      />
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Area/franchise customer. Perubahan disimpan langsung ke
                        master customer, bukan ke struk ini saja.
                      </span>
                    </div>
                  )}

                  {/* Item bisa salah ketik: qty kelewat atau harga keliru
                      saat input. Membatalkan struk seluruhnya hanya untuk
                      satu angka adalah langkah yang terlalu berat, jadi
                      keduanya bisa dikoreksi di sini. */}
                  <div className="pt-1">
                    <div className="mb-1.5 flex items-baseline justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Rincian Item
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Subtotal{" "}
                        <span className="figure font-bold text-foreground">
                          {formatRupiah(subtotal)}
                        </span>
                      </span>
                    </div>

                    <ul className="space-y-1.5">
                      {form.lines.map((l, i) => (
                        /* Baris lama dikunci `id`-nya: menu yang sama bisa
                           muncul dua kali dalam satu struk dengan varian
                           berbeda, dan namanya bisa diedit, jadi key berbasis
                           nama membuat React memakai ulang input baris yang
                           salah. Baris BARU belum punya id — semuanya ber-id 0
                           — jadi dikunci `baru-<urutan>`; urutannya tetap
                           selama form ini terbuka. */
                        <li
                          key={l.baru ? `baru-${i}` : l.id}
                          className="rounded-2xl border border-input bg-card p-2.5"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                              {l.name}
                              {l.variant && l.variant !== "Normal" && (
                                <span className="ml-1 text-xs font-normal text-muted-foreground">
                                  {l.variant}
                                </span>
                              )}
                              {(Number(l.qty) || 0) <= 0 && (
                                <span className="ml-1.5 text-[10px] font-bold uppercase text-destructive">
                                  dibuang
                                </span>
                              )}
                            </span>
                            {/* Hapus item eksplisit, di samping angka subtotal
                                barisnya. Menyetel qty ke 0 saja tidak jelas
                                maknanya; tong sampah menyampaikan niatnya
                                langsung, dan peringatan di bawah masih
                                memberi kesempatan membatalkan. */}
                            <button
                              type="button"
                              aria-label={`Hapus ${l.name} dari struk`}
                              title="Hapus item — dibuang saat disimpan"
                              onClick={() => hapusBaris(i)}
                              className={
                                "shrink-0 text-muted-foreground transition-colors hover:text-destructive " +
                                "disabled:opacity-40"
                              }
                            >
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth={1.75}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-4 w-4"
                                aria-hidden="true"
                              >
                                <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6" />
                              </svg>
                            </button>
                            <span className="shrink-0 text-xs font-semibold figure">
                              {formatRupiah(l.price * (Number(l.qty) || 0))}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <label className="flex-1">
                              <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                Qty
                              </span>
                              <input
                                aria-label={`Qty ${l.name}`}
                                type="number"
                                min={0}
                                step="1"
                                /* "" ditampilkan apa adanya: membersihkan
                                   kotak lalu mengetik ulang angkanya harus
                                   bisa. Memaksa 0 berarti backspace langsung
                                   dijejal angka dan angka lama menempel. */
                                value={l.qty === "" ? "" : l.qty}
                                placeholder="0"
                                onChange={(e) =>
                                  ubahBaris(i, {
                                    qty: e.target.value === "" ? "" : Number(e.target.value),
                                  })
                                }
                                className="h-9 w-full rounded-lg border border-input bg-card px-2 text-right text-sm figure outline-none focus:border-ring"
                              />
                            </label>
                            <label className="flex-[2]">
                              <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                Harga / porsi
                              </span>
                              <InputRupiah
                                aria-label={`Harga per porsi ${l.name}`}
                                value={l.price}
                                onChange={(n) => ubahBaris(i, { price: n })}
                                className="h-9 px-2"
                              />
                            </label>
                          </div>

                          {/* Catatan per baris: "saos bnyakin", "tanpa lombok".
                              Ini yang dicetak struk dan dibaca dapur lewat KOT.
                              Tidak ada input-nya sebelumnya, jadi catatan yang
                              sudah tersimpan hilang begitu struk di-cetak ulang. */}
                          <label className="mt-1.5 block">
                            <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              Catatan item
                            </span>
                            <input
                              aria-label={`Catatan item ${l.name}`}
                              value={l.note}
                              onChange={(e) => ubahBaris(i, { note: e.target.value })}
                              className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none placeholder:text-muted-foreground focus:border-ring"
                              placeholder="saos bnyakin, tanpa lombok…"
                            />
                          </label>
                        </li>
                      ))}
                    </ul>

                    {/* Tambah item di dalam form, bukan di kaki drawer: yang
                        ditambahkan ikut tersimpan bersama perubahan lain, dan
                        batal = tidak jadi menambah. */}
                    <div className="mt-2">
                      {pilihBuka ? (
                        <div className="rounded-2xl border border-input bg-card p-2.5">
                          <input
                            autoFocus
                            aria-label="Cari menu untuk ditambah"
                            value={cariMenu}
                            onChange={(e) => setCariMenu(e.target.value)}
                            placeholder="Cari menu…"
                            className={
                              "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm " +
                              "outline-none placeholder:text-muted-foreground focus:border-ring"
                            }
                          />
                          {semuaOpsi.length === 0 ? (
                            produkMemuat || !produkDimuat ? (
                              <p className="px-1 py-2 text-xs text-muted-foreground">
                                Memuat daftar menu…
                              </p>
                            ) : (
                              <p className="px-1 py-2 text-xs text-muted-foreground">
                                Daftar menu kosong. Muat ulang halaman, lalu coba lagi.
                              </p>
                            )
                          ) : opsiTampil.length === 0 ? (
                            <p className="px-1 py-2 text-xs text-muted-foreground">
                              Tidak ada menu yang cocok dengan “{cariMenu}”.
                            </p>
                          ) : (
                            <ul className="mt-1.5 max-h-56 divide-y divide-border overflow-y-auto">
                              {opsiTampil.map((o) => (
                                <li key={o.key}>
                                  <button
                                    type="button"
                                    onClick={() => tambahItem(o)}
                                    className="flex w-full items-baseline justify-between gap-3 px-1 py-2 text-left text-sm transition-colors hover:bg-accent"
                                  >
                                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                                    <span className="shrink-0 text-xs font-semibold figure text-muted-foreground">
                                      {o.custom ? "isi harga" : formatRupiah(o.price)}
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          {opsiTotal > opsiTampil.length && (
                            <p className="px-1 pt-1.5 text-[11px] text-muted-foreground">
                              {opsiTotal - opsiTampil.length} menu lain disembunyikan — ketik
                              untuk mempersempit.
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPilihBuka(false);
                              setCariMenu("");
                            }}
                            className={btnGhost + " mt-2 w-full"}
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={bukaPilihItem}
                          className={
                            "flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl " +
                            "border border-dashed border-input px-3 py-2 text-sm font-semibold " +
                            "text-muted-foreground transition-colors active:border-ring active:text-foreground"
                          }
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2.25}
                            strokeLinecap="round"
                            className="h-5 w-5 shrink-0"
                            aria-hidden="true"
                          >
                            <path d="M12 5v14M5 12h14" />
                          </svg>
                          <span>Tambah item</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Ongkir bisa diedit di sini: hasilnya ikut dihitung ulang
                      ke total dan tercetak di struk saat Cetak Ulang. */}
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Ongkir
                    </span>
                    <InputRupiah
                      aria-label="Ongkir"
                      value={ongkir}
                      onChange={(n) => setOngkir(n)}
                      className="h-9 px-2"
                    />
                  </label>

                  {totalBaru !== totalLama && (
                    <p className="rounded-2xl bg-[#F3DBA2] px-3.5 py-2.5 text-xs font-medium text-[#6B4A0A] dark:bg-[#3A2A10] dark:text-[#F0C987]">
                      Total berubah {formatRupiah(totalLama)} → {formatRupiah(totalBaru)}.
                      Uang yang sudah dibayar tidak ikut berubah, jadi kalau total
                      naik struk ini akan jadi{" "}
                      <strong>Belum Lunas</strong>.
                    </p>
                  )}
                  {barisDibuang(form.lines).length > 0 && (
                    /* One string, not several nodes: a sentence broken across
                       elements cannot be read by a screen reader as a
                       sentence, and cannot be matched in a test either. */
                    <p className="rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                      {`${barisDibuang(form.lines)
                        .map((l) => l.name)
                        .join(", ")} qty 0 — barisnya akan dihapus, catatan yang ikut hilang.`}
                    </p>
                  )}
                  <p className="rounded-2xl bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">
                    Item ber&nbsp;qty 0 otomatis dibuang saat disimpan. Diskon
                    tidak bisa diedit dari sini — ubah dari menu Penjualan.
                  </p>
                  {/* role="alert": tanpa itu, kegagalan simpan hanya terlihat
                      karena mode tidak berubah, dan itu alasan yang sama
                      dengan animasi biasa. */}
                  {galatSimpan && (
                    <p
                      role="alert"
                      className="rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
                    >
                      {galatSimpan}
                    </p>
                  )}
                </motion.div>
              )}

              {mode === "cetak" && (
                <motion.div
                  key="cetak"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="mx-auto max-w-[320px] rounded-2xl bg-muted/60 p-3"
                >
                  {/* Pratinjau memakai modul struk yang sama dengan hasil
                      cetak, jadi tidak mungkin melenceng dari struk asli. */}
                  <Struk
                    ref={strukRef}
                    data={{
                      receiptNo: sale.receiptNo,
                      payment: sale.payment,
                      customerName: form.customer,
                      chatDate: sale.completedAt,
                      queueNo: sale.queueNo ?? null,
                      kurir: kurirDariTag(tagForm || sale.tag),
                      /* Dari form, bukan string kosong — begitu pula `note`
                         per item di bawah. Keduanya dulu di-hardcode/dibuang,
                         jadi Cetak Ulang mencetak struk yang isinya berbeda
                         dari struk yang aslinya sudah keluar dari printer. */
                      sendNote: form.sendNote,
                      subtotal,
                      shipping: ongkir,
                      /* Total ikut mengikuti form: kalau qty/harga diedit, yang
                         dicetak harus angkanya yang baru, bukan total lama. */
                      total: totalBaru,
                      usedDeposit: sale.usedDeposit ?? 0,
                      items: form.lines.map((l) => ({
                        name: l.name,
                        variant: l.variant,
                        qty: Number(l.qty) || 0,
                        price: l.price,
                        lineTotal: l.price * (Number(l.qty) || 0),
                        note: l.note,
                      })),
                    }}
                    setelan={setelan}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </Panel>
      <MotionConfig reducedMotion="user">
        <Modal
          open={pembayaranBuka && sale !== null}
          onClose={() => {
            if (!lunasSedang) setPembayaranBuka(false);
          }}
          title="Tandai Lunas"
          subtitle={sale?.customer}
          size="sm:max-w-md"
          footer={
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => void lunasDenganUang(true)}
                disabled={uangDiterima < tagihanPembayaran || lunasSedang || sedangProses}
                className={btnPrimary + " min-h-11 w-full flex-1 whitespace-normal disabled:opacity-40"}
              >
                {lunasSedang ? "Menyimpan…" : "Kembalian ke deposit"}
              </button>
              <button
                type="button"
                onClick={() => void lunasDenganUang(false)}
                disabled={uangDiterima < tagihanPembayaran || lunasSedang || sedangProses}
                className={btnGhost + " min-h-11 w-full flex-1 whitespace-normal disabled:opacity-40"}
              >
                {lunasSedang ? "Menyimpan…" : "Kembalikan tunai"}
              </button>
            </div>
          }
        >
          <div className="min-w-0 space-y-5 overflow-x-hidden">
            <section aria-label="Ringkasan tagihan" className="rounded-2xl bg-accent/60 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Tagihan</p>
              <p className="mt-1 text-right text-3xl font-bold tracking-tight figure tabular-nums">
                {formatRupiah(tagihanPembayaran)}
              </p>
            </section>

            <section>
              <p className="mb-2 text-xs font-semibold text-muted-foreground">Pilih nominal</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={uangDiterima === tagihanPembayaran}
                  onClick={() => setUangDiterima(tagihanPembayaran)}
                  className={
                    "min-h-11 rounded-full border px-3.5 text-sm font-semibold transition-colors " +
                    (uangDiterima === tagihanPembayaran
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-input bg-card hover:border-ring")
                  }
                >
                  Uang pas
                </button>
                {nominalCepat.map((nominal) => (
                  <button
                    key={nominal}
                    type="button"
                    aria-label={formatRupiah(nominal)}
                    aria-pressed={uangDiterima === nominal}
                    onClick={() => setUangDiterima(nominal)}
                    className={
                      "min-h-11 rounded-full border px-3.5 text-sm font-semibold figure transition-colors " +
                      (uangDiterima === nominal
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-card hover:border-ring")
                    }
                  >
                    {formatRupiah(nominal)}
                  </button>
                ))}
              </div>
            </section>

            <label className="block min-w-0">
              <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">Uang diterima</span>
              <InputRupiah
                aria-label="Uang diterima"
                inputMode="numeric"
                value={uangDiterima}
                onChange={setUangDiterima}
                className="h-12 px-3 text-base"
              />
            </label>

            <div className="flex min-w-0 items-center justify-between gap-3 border-t border-border pt-3">
              <span className="text-sm text-muted-foreground">Kembalian</span>
              <strong
                className={
                  "shrink-0 text-right figure tabular-nums " +
                  (uangDiterima > tagihanPembayaran ? "text-lg font-bold text-foreground" : "text-sm font-medium text-muted-foreground")
                }
              >
                {formatRupiah(Math.max(0, uangDiterima - tagihanPembayaran))}
              </strong>
            </div>

            {galatPembayaran && (
              <p role="alert" className="rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive">
                {galatPembayaran}
              </p>
            )}
          </div>
        </Modal>
      </MotionConfig>
    </>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-right font-semibold figure">{value}</dd>
    </div>
  );
}
