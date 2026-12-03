import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FormEvent,
} from "react";
import { Drawer } from "@base-ui/react/drawer";

import logoShanti from "@/assets/logo-shanti-catering.png";
import { rupiahNumber } from "@/lib/pricing";
import "./mockup-pesan.css";

type JenisMenu = "makanan" | "minuman";
type Varian = "normal" | "separuh" | "custom";

type Menu = {
  id: string;
  nama: string;
  harga: number;
  jenis: JenisMenu;
};

type BarisPesanan = {
  id: string;
  menuId: string;
  nama: string;
  varian: Varian;
  harga: number;
  jumlah: number;
  catatan: string;
};

type DraftMenu = {
  menu: Menu;
  varian: Varian;
  jumlah: number;
  hargaCustom: string;
  catatan: string;
};

// Data contoh sengaja tinggal di halaman mockup ini; tidak membaca katalog asli.
const MENU_CONTOH: Menu[] = [
  { id: "ayam-spesial", nama: "Ayam Spesial", harga: 35_000, jenis: "makanan" },
  { id: "es-teh-manis", nama: "Es Teh Manis", harga: 8_000, jenis: "minuman" },
  { id: "gule-daging", nama: "Gule Daging", harga: 35_000, jenis: "makanan" },
  { id: "air-mineral", nama: "Air Mineral", harga: 5_000, jenis: "minuman" },
  { id: "lontong-kikil", nama: "Lontong Kikil", harga: 30_000, jenis: "makanan" },
  { id: "es-kacang-ijo", nama: "Es Kacang Ijo", harga: 10_000, jenis: "minuman" },
  { id: "lodeh-rebung", nama: "Lodeh Rebung", harga: 25_000, jenis: "makanan" },
  { id: "nasi-goreng-rumahan", nama: "Nasi Goreng Rumahan", harga: 20_000, jenis: "makanan" },
  { id: "sayur-sop", nama: "Sayur Sop", harga: 15_000, jenis: "makanan" },
  { id: "tempe-mendol", nama: "Tempe Mendol", harga: 10_000, jenis: "makanan" },
];

const JUMLAH_TINT_THUMBNAIL = 5;
const RENTANG_LAYANAN_CONTOH = "1–2 Desember 2026";

function rupiah(nilai: number) {
  return `Rp ${Math.round(nilai).toLocaleString("id-ID")}`;
}

/* Harga sendiri disimpan sebagai digit murni ("10000") dan hanya dirapikan
   saat digambar ("10.000"). Dua hal ini sengaja dipisah: Number("10.000")
   bernilai 10, bukan 10000, jadi teks berformat tidak boleh masuk Number().

   Maksimal 9 digit, sehingga harga tertinggi adalah 999.999.999. */
const HARGA_CUSTOM_MAKS_DIGIT = 9;

/** Teks mentah -> digit murni: buang non-digit, buang nol di depan, batasi 9 digit. */
function digitHargaCustom(mentah: string) {
  const semua = mentah.replace(/\D/g, "");
  const tanpaNol = semua.replace(/^0+(?=\d)/, "");
  return {
    digit: tanpaNol.slice(0, HARGA_CUSTOM_MAKS_DIGIT),
    /* Berapa digit nol di depan yang hilang, dipakai menggeser hitungan caret. */
    nolDibuang: semua.length - tanpaNol.length,
  };
}

/** Digit murni -> tampilan bertitik: "10000" -> "10.000". Tanpa Number(). */
function tampilkanHargaCustom(digit: string) {
  return digit.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatWaktuMasuk(waktu: Date) {
  const duaDigit = (nilai: number) => String(nilai).padStart(2, "0");
  return `${duaDigit(waktu.getDate())}/${duaDigit(waktu.getMonth() + 1)}/${waktu.getFullYear()} ${duaDigit(waktu.getHours())}.${duaDigit(waktu.getMinutes())}.${duaDigit(waktu.getSeconds())}`;
}

/* Info pengantaran diingat di localStorage supaya pelanggan yang memesan lagi
   beberapa hari kemudian tidak perlu mengetik ulang nama, alamat, dan nomor WA.
   Yang disimpan hanya identitas pengantaran: catatan kirim, item, jumlah, total,
   dan waktu pesanan sengaja tidak ikut, karena itu milik pesanan hari itu.

   Kenapa di halaman ini, bukan di src/lib: halaman ini masih mockup. Saat
   halaman pesan publik yang asli dibangun, helper ini pindah ke src/lib
   bersama tesnya.

   Semua akses storage dibungkus try/catch dan gagal diam-diam: Safari private
   mode dan kuota penuh sama-sama melempar, dan form harus tetap bisa dipakai
   walau data tidak bisa diingat. */
const KUNCI_INFO_PENGANTARAN = "kasir.pesan.info.v1";

type InfoPengantaran = { nama: string; alamat: string; wa: string };

function bacaInfoPengantaran(): InfoPengantaran | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const mentah = localStorage.getItem(KUNCI_INFO_PENGANTARAN);
    if (mentah === null) return null;
    const nilai: unknown = JSON.parse(mentah);
    if (typeof nilai !== "object" || nilai === null) return null;
    const { nama, alamat, wa } = nilai as Record<string, unknown>;
    /* Bentuk yang tidak dikenal dianggap tidak ada: lebih baik mulai kosong
       daripada mengisi kolom dengan nilai yang bukan teks. */
    if (typeof nama !== "string" || typeof alamat !== "string" || typeof wa !== "string") return null;
    return { nama, alamat, wa };
  } catch {
    return null;
  }
}

function simpanInfoPengantaran(info: InfoPengantaran) {
  try {
    localStorage.setItem(KUNCI_INFO_PENGANTARAN, JSON.stringify(info));
  } catch {
    /* Kuota penuh atau storage dimatikan: form tetap jalan, data hanya tidak
       diingat untuk kunjungan berikutnya. */
  }
}

function hapusInfoPengantaran() {
  try {
    localStorage.removeItem(KUNCI_INFO_PENGANTARAN);
  } catch {
    // Diam-diam: tidak ada yang bisa dilakukan kalau storage menolak.
  }
}

function hargaSeparuh(harga: number) {
  return Math.max(Math.ceil(harga / 2), 10_000);
}

function bolehSeparuh(menu: Menu) {
  return menu.jenis === "makanan" && menu.harga > 10_000;
}

function inisial(nama: string) {
  return nama.split(/\s+/).slice(0, 2).map((kata) => kata[0]).join("").toUpperCase();
}

function tintUntuk(nama: string) {
  const jumlah = [...nama].reduce((total, karakter) => total + karakter.charCodeAt(0), 0);
  return jumlah % JUMLAH_TINT_THUMBNAIL;
}

/** Slot foto tetap; ganti span inisial di sini dengan img object-cover saat foto tersedia. */
function ThumbnailMenu({ nama, kecil = false }: { nama: string; kecil?: boolean }) {
  return (
    <div
      className={`mock-thumb ${kecil ? "mock-thumb--kecil" : ""}`}
      data-tint={tintUntuk(nama)}
      aria-hidden="true"
    >
      <span>{inisial(nama)}</span>
    </div>
  );
}

function namaVarian(varian: Varian) {
  if (varian === "separuh") return "Separuh";
  if (varian === "custom") return "Harga sendiri";
  return "Normal";
}

export function MockupPesanPage() {
  const [infoAwal] = useState(bacaInfoPengantaran);
  const [nama, setNama] = useState(() => infoAwal?.nama ?? "");
  const [alamat, setAlamat] = useState(() => infoAwal?.alamat ?? "");
  const [whatsapp, setWhatsapp] = useState(() => infoAwal?.wa ?? "");
  const [infoDariStorage, setInfoDariStorage] = useState(infoAwal !== null);
  const [catatanKirim, setCatatanKirim] = useState("");
  const [pesanan, setPesanan] = useState<BarisPesanan[]>([]);
  const [draft, setDraft] = useState<DraftMenu | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [modeDrawer, setModeDrawer] = useState<"menu" | "detail" | null>(null);
  const [sudahCobaKirim, setSudahCobaKirim] = useState(false);
  const [berhasil, setBerhasil] = useState(false);
  const [kirimSedang, setKirimSedang] = useState(false);
  const [confettiAktif, setConfettiAktif] = useState(false);
  const [waktuPesanan, setWaktuPesanan] = useState<string | null>(null);
  const pemicuEditorRef = useRef<HTMLButtonElement | null>(null);
  const pemicuDetailRef = useRef<HTMLButtonElement | null>(null);
  const timerKirimRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerKirimRef.current !== null) window.clearTimeout(timerKirimRef.current);
  }, []);

  const total = useMemo(
    () => pesanan.reduce((jumlah, baris) => jumlah + baris.harga * baris.jumlah, 0),
    [pesanan],
  );
  const jumlahItem = useMemo(
    () => pesanan.reduce((jumlah, baris) => jumlah + baris.jumlah, 0),
    [pesanan],
  );

  function bukaEditor(menu: Menu, baris?: BarisPesanan, pemicu?: HTMLButtonElement) {
    if (pemicu) pemicuEditorRef.current = pemicu;
    setEditId(baris?.id ?? null);
    setModeDrawer("menu");
    setDraft({
      menu,
      varian: baris?.varian ?? "normal",
      jumlah: baris?.jumlah ?? 1,
      hargaCustom: baris?.varian === "custom" ? String(baris.harga) : String(menu.harga),
      catatan: baris?.catatan ?? "",
    });
  }

  function tutupEditor() {
    setDraft(null);
    setEditId(null);
    setModeDrawer(null);
  }

  function bukaDetailPesanan() {
    pemicuEditorRef.current = pemicuDetailRef.current;
    setDraft(null);
    setEditId(null);
    setModeDrawer("detail");
  }

  function ubahItemPesanan(baris: BarisPesanan) {
    const menu = MENU_CONTOH.find((item) => item.id === baris.menuId);
    if (!menu) return;
    bukaEditor(menu, baris);
  }

  function tambahAtauSimpan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft) return;

    const harga = draft.varian === "separuh"
      ? hargaSeparuh(draft.menu.harga)
      : draft.varian === "custom"
        ? rupiahNumber(draft.hargaCustom)
        : draft.menu.harga;
    if (!Number.isInteger(harga)) return;
    if (draft.varian === "custom" && harga < draft.menu.harga) return;

    const baris: BarisPesanan = {
      id: editId ?? `${draft.menu.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      menuId: draft.menu.id,
      nama: draft.menu.nama,
      varian: draft.varian,
      harga,
      jumlah: Math.max(1, Math.floor(draft.jumlah)),
      catatan: draft.catatan,
    };

    setPesanan((sebelumnya) => editId
      ? sebelumnya.map((item) => item.id === editId ? baris : item)
      : [...sebelumnya, baris]);
    setSudahCobaKirim(false);
    tutupEditor();
  }

  function kirimPesanan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (kirimSedang) return;
    setSudahCobaKirim(true);
    if (!nama.trim()) {
      document.getElementById("mock-nama")?.focus();
      return;
    }
    if (!alamat.trim()) {
      document.getElementById("mock-alamat")?.focus();
      return;
    }
    if (!pesanan.length) {
      document.getElementById("mock-menu")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const waktuTercatat = waktuPesanan ?? formatWaktuMasuk(new Date());
    setWaktuPesanan(waktuTercatat);

    /* Disimpan hanya di sini, saat kirim benar-benar lolos validasi, bukan
       tiap ketikan. Nama dan alamat yang kosong dua-duanya tidak disimpan,
       supaya kunjungan tanpa isi tidak menghapus data yang sudah ada. */
    const namaBersih = nama.trim();
    const alamatBersih = alamat.trim();
    if (namaBersih || alamatBersih) {
      simpanInfoPengantaran({ nama: namaBersih, alamat: alamatBersih, wa: whatsapp.trim() });
    }

    setConfettiAktif(!reducedMotion);
    if (reducedMotion) {
      setBerhasil(true);
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    setKirimSedang(true);
    timerKirimRef.current = window.setTimeout(() => {
      timerKirimRef.current = null;
      setKirimSedang(false);
      setBerhasil(true);
      window.scrollTo({ top: 0, behavior: "auto" });
    }, 620);
  }

  function hapusInfoTersimpan() {
    hapusInfoPengantaran();
    setNama("");
    setAlamat("");
    setWhatsapp("");
    setInfoDariStorage(false);
    setSudahCobaKirim(false);
  }

  function mulaiUlang() {
    setNama("");
    setAlamat("");
    setWhatsapp("");
    setInfoDariStorage(false);
    setCatatanKirim("");
    setPesanan([]);
    setSudahCobaKirim(false);
    setModeDrawer(null);
    setKirimSedang(false);
    setConfettiAktif(false);
    setWaktuPesanan(null);
    setBerhasil(false);
  }

  if (berhasil) {
    return (
      <main className="mock-page mock-page--success">
        {confettiAktif && <ConfettiBurst />}
        <div className="mock-wrap mock-success-wrap">
          <HeaderMock />
          <section className="mock-success" aria-labelledby="judul-berhasil">
            <div className="mock-success__icon" aria-hidden="true">✓</div>
            <p className="mock-eyebrow">SIMULASI SELESAI</p>
            <h1 id="judul-berhasil">Pesanan kamu sudah masuk</h1>
            <p className="mock-success__copy">
              Ini hanya contoh tampilan. Pesananmu tidak dikirim dan belum diterima dapur.
            </p>
            <p className="mock-success__reassurance">Pesanan sudah tercatat. Jangan kirim ulang ke grup ya.</p>
            <div className="mock-success__summary">
              <div className="mock-success__person">
                <span>Nama pemesan</span>
                <strong>{nama}</strong>
              </div>
              <div className="mock-success__person">
                <span>Alamat</span>
                <strong>{alamat}</strong>
              </div>
            </div>
            <OrderReceipt items={pesanan} total={total} waktuMasuk={waktuPesanan} />
            <button type="button" className="mock-button mock-button--secondary mock-restart" onClick={mulaiUlang}>
              Coba isi lagi
            </button>
          </section>
          <MockNote />
        </div>
      </main>
    );
  }

  const namaError = sudahCobaKirim && !nama.trim();
  const alamatError = sudahCobaKirim && !alamat.trim();
  const menuError = sudahCobaKirim && !pesanan.length;
  const menuSudahDipilih = new Set(pesanan.map((baris) => baris.menuId));

  return (
    <main className="mock-page">
      <div className="mock-wrap">
        <HeaderMock />

        <section className="mock-hero" aria-labelledby="judul-pesan">
          <div className="mock-hero__topline">
            <span className="mock-live-dot" />
            <span>MENU PILIHAN</span>
          </div>
          <h1 id="judul-pesan"><span>Makan enak,</span><br /><em>tinggal pesan.</em></h1>
          <p>Masakan rumahan untuk dinikmati bersama. Pilih yang kamu suka, nanti kami siapkan.</p>
          <div className="mock-notice" role="note">
            <span aria-hidden="true">i</span>
            <p><strong>Ini tampilan contoh.</strong> Menu dan harga hanya simulasi, pesanan tidak benar-benar dikirim.</p>
          </div>
        </section>

        <form onSubmit={kirimPesanan} noValidate>
          <section id="mock-menu" className="mock-section" aria-labelledby="judul-menu">
            <div className="mock-section-heading">
              <div>
                <p className="mock-eyebrow">MENU PILIHAN</p>
                <h2 id="judul-menu">Mau makan apa?</h2>
              </div>
              <span className="mock-count">10 menu</span>
            </div>

            {menuError && (
              <p className="mock-error mock-error--box" role="alert">Pilih minimal satu menu untuk melanjutkan.</p>
            )}

            <MenuGrid menu={MENU_CONTOH} sudahDipilih={menuSudahDipilih} onPilih={bukaEditor} />
          </section>

          <section className="mock-section mock-details" aria-labelledby="judul-data">
            <div className="mock-section-heading mock-section-heading--form">
              <div>
                <p className="mock-eyebrow">INFO PENGANTARAN</p>
                <h2 id="judul-data">Dikirim ke mana?</h2>
              </div>
            </div>

            <FieldMock id="mock-nama" label="Nama" wajib error={namaError ? "Nama belum diisi." : undefined}>
              <input id="mock-nama" value={nama} onChange={(event) => setNama(event.target.value)} autoComplete="name" placeholder="Nama kamu" aria-invalid={namaError} aria-describedby={namaError ? "mock-nama-error" : undefined} />
            </FieldMock>
            <FieldMock id="mock-alamat" label="Alamat" wajib error={alamatError ? "Alamat belum diisi." : undefined}>
              <textarea id="mock-alamat" value={alamat} onChange={(event) => setAlamat(event.target.value)} autoComplete="street-address" rows={2} placeholder="Nama jalan, nomor rumah, patokan" aria-invalid={alamatError} aria-describedby={alamatError ? "mock-alamat-error" : undefined} />
            </FieldMock>
            <FieldMock id="mock-wa" label="Nomor WhatsApp" keterangan="Tidak wajib diisi">
              <input id="mock-wa" type="tel" inputMode="tel" autoComplete="tel" value={whatsapp} onChange={(event) => setWhatsapp(event.target.value)} placeholder="08xx xxxx xxxx" />
            </FieldMock>
            <FieldMock id="mock-catatan-kirim" label="Catatan kirim" keterangan="Tidak wajib diisi">
              <textarea id="mock-catatan-kirim" value={catatanKirim} onChange={(event) => setCatatanKirim(event.target.value)} rows={2} placeholder="Contoh: titip di pos satpam" />
            </FieldMock>

            <div className="mock-info-tersimpan">
              {infoDariStorage && (
                <p className="mock-info-tersimpan__hint">Data pengantaran terakhir dipakai lagi. Bisa diubah kok.</p>
              )}
              <button type="button" className="mock-info-tersimpan__hapus" onClick={hapusInfoTersimpan}>
                Hapus data tersimpan
              </button>
            </div>
          </section>

          <footer className="mock-footer">
            <p>Harga belum termasuk ongkir.</p>
            <p>© Shanti Catering</p>
          </footer>

          <div className="mock-sticky">
            <p className="mock-sticky__reassurance">Sudah isi di sini? Tidak perlu tulis lagi di grup — biar tidak dobel.</p>
            <div className="mock-sticky__inner">
              <button
                ref={pemicuDetailRef}
                type="button"
                className="mock-sticky__summary"
                aria-label={`Lihat detail ${jumlahItem} item pesanan, total ${rupiah(total)}`}
                onClick={bukaDetailPesanan}
              >
                <span className="mock-sticky__summary-copy">
                  <span>{jumlahItem} item · Lihat detail</span>
                  <strong>{rupiah(total)}</strong>
                </span>
                <span className="mock-sticky__summary-icon" aria-hidden="true">⌃</span>
              </button>
              <button type="submit" disabled={kirimSedang} className={`mock-button mock-button--primary mock-send-button ${kirimSedang ? "is-sending" : ""}`}>
                <span className="mock-send-label" aria-live="polite">{kirimSedang ? "Mengirim…" : "Kirim pesanan"}</span>
                <svg className={`mock-send-icon ${kirimSedang ? "is-sending" : ""}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path className="mock-send-arrow" d="M4 12h15m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <path className="mock-send-pot" d="M6 13h12v6H6zM8 13v-2h8v2M4.5 19h15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  <path className="mock-send-steam" d="M9 8c-1.2-1 1.2-1.8 0-3m6 3c-1.2-1 1.2-1.8 0-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
        </form>

        <EditorMenu
          mode={modeDrawer}
          draft={draft}
          editMode={Boolean(editId)}
          itemRows={pesanan}
          total={total}
          jumlahItem={jumlahItem}
          waktuPesanan={waktuPesanan}
          finalFocusRef={pemicuEditorRef}
          onChange={setDraft}
          onClose={tutupEditor}
          onSubmit={tambahAtauSimpan}
          onEditItem={ubahItemPesanan}
          onRemoveItem={(id) => setPesanan((items) => items.filter((item) => item.id !== id))}
        />
      </div>
    </main>
  );
}

function HeaderMock() {
  return (
    <header className="mock-header">
      <div className="mock-header__top">
        <img className="mock-brand-logo" src={logoShanti} alt="" aria-hidden="true" />
        <div className="mock-brand-name">
          <strong>SHANTI</strong>
          <span>CATERING</span>
        </div>
        <span className="mock-sample-badge">CONTOH</span>
      </div>
      <div className="mock-service-date" aria-label={`Tanggal layanan ${RENTANG_LAYANAN_CONTOH}`}>
        <span>TANGGAL LAYANAN</span>
        <strong>{RENTANG_LAYANAN_CONTOH}</strong>
      </div>
    </header>
  );
}

function MockNote() {
  return <p className="mock-bottom-note">Tampilan simulasi · Tidak ada pesanan yang dikirim</p>;
}

function ConfettiBurst() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 1_700);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div className="mock-confetti" aria-hidden="true">
      {Array.from({ length: 24 }, (_, index) => {
        const offsetX = ((index * 29) % 161) - 80;
        const turn = (index % 2 ? -1 : 1) * (220 + (index % 5) * 75);
        return (
          <span
            key={index}
            className={`mock-confetti__piece mock-confetti__piece--${index % 3}`}
            style={{
              left: `${((index * 47 + 13) % 96) + 2}%`,
              backgroundColor: `var(--mp-confetti-${index % 4})`,
              animationDelay: `${(index % 6) * 24}ms`,
              "--fall-x": `${offsetX}px`,
              "--spin": `${turn}deg`,
            } as CSSProperties}
          />
        );
      })}
    </div>
  );
}

function OrderReceipt({
  items,
  total,
  waktuMasuk,
  onEditItem,
  onRemoveItem,
}: {
  items: BarisPesanan[];
  total: number;
  waktuMasuk: string | null;
  onEditItem?: (baris: BarisPesanan) => void;
  onRemoveItem?: (id: string) => void;
}) {
  return (
    <section className="mock-receipt" aria-label="Struk pesanan">
      <header className="mock-receipt__header">
        <div className="mock-receipt__brand">SHANTI CATERING</div>
        <div className="mock-receipt__header-line">
          <span>STRUK PESANAN</span>
          <time>{RENTANG_LAYANAN_CONTOH}</time>
        </div>
        <time className="mock-receipt__timestamp">
          {waktuMasuk ? `Masuk ${waktuMasuk}` : "Waktu masuk dicatat saat dikirim"}
        </time>
      </header>
      <div className="mock-receipt__perforation" aria-hidden="true" />
      <div className="mock-receipt__items">
        {items.map((baris) => (
          <article className="mock-receipt__item" key={baris.id}>
            <div className="mock-receipt__main-line">
              <span className="mock-receipt__name">{baris.jumlah} × {baris.nama}</span>
              <strong className="mock-receipt__price">{rupiah(baris.harga * baris.jumlah)}</strong>
            </div>
            <div className="mock-receipt__sub-line">
              <span>{namaVarian(baris.varian)} · {rupiah(baris.harga)} per porsi</span>
              {baris.catatan.trim() && <span>Catatan: {baris.catatan}</span>}
              {onEditItem && onRemoveItem && (
                <div className="mock-receipt__actions">
                  <button type="button" aria-label={`Ubah ${baris.nama}`} onClick={() => onEditItem(baris)}>Ubah</button>
                  <button type="button" aria-label={`Hapus ${baris.nama}`} onClick={() => onRemoveItem(baris.id)}>Hapus</button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="mock-receipt__perforation" aria-hidden="true" />
      <div className="mock-receipt__total">
        <span>Total pesanan</span>
        <strong>{rupiah(total)}</strong>
      </div>
    </section>
  );
}

function MenuGrid({
  menu,
  sudahDipilih,
  onPilih,
}: {
  menu: Menu[];
  sudahDipilih: Set<string>;
  onPilih: (menu: Menu, baris?: BarisPesanan, pemicu?: HTMLButtonElement) => void;
}) {
  return (
    <div className="mock-menu-list">
      {menu.map((item) => (
          <article
            key={item.id}
            className={`mock-menu-card ${sudahDipilih.has(item.id) ? "is-added" : ""}`}
          >
            <button
              type="button"
              className="mock-menu-card__tap"
              onClick={(event) => onPilih(item, undefined, event.currentTarget)}
              aria-label={`${sudahDipilih.has(item.id) ? "Pilih lagi" : "Pilih"} ${item.nama}, ${rupiah(item.harga)}`}
            />
            <div className="mock-menu-card__photo">
              <div className="mock-menu-card__image">
                <ThumbnailMenu nama={item.nama} />
              </div>
              <button
                type="button"
                className="mock-menu-card__plus"
                onClick={(event) => onPilih(item, undefined, event.currentTarget)}
                aria-label={`Tambah ${item.nama}`}
              >+</button>
            </div>
            <span className="mock-menu-card__copy">
              <strong>{item.nama}</strong>
              <span>{rupiah(item.harga)}</span>
              {sudahDipilih.has(item.id)
                ? <small className="mock-already-added"><span aria-hidden="true">✓</span> Sudah ditambahkan</small>
                : <small>{item.jenis === "makanan" ? "Makanan" : "Minuman"}</small>}
            </span>
          </article>
      ))}
    </div>
  );
}

function FieldMock({
  id,
  label,
  wajib,
  keterangan,
  error,
  children,
}: {
  id: string;
  label: string;
  wajib?: boolean;
  keterangan?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mock-field">
      <label htmlFor={id} className="mock-field__label">
        <span>{label}{wajib && <b aria-hidden="true"> *</b>}</span>
      </label>
      {keterangan && <span className="mock-field__hint">{keterangan}</span>}
      {children}
      {error && <p id={`${id}-error`} className="mock-error" role="alert">{error}</p>}
    </div>
  );
}

function EditorMenu({
  mode,
  draft,
  editMode,
  itemRows,
  total,
  jumlahItem,
  waktuPesanan,
  finalFocusRef,
  onChange,
  onClose,
  onSubmit,
  onEditItem,
  onRemoveItem,
}: {
  mode: "menu" | "detail" | null;
  draft: DraftMenu | null;
  editMode: boolean;
  itemRows: BarisPesanan[];
  total: number;
  jumlahItem: number;
  waktuPesanan: string | null;
  finalFocusRef: React.RefObject<HTMLButtonElement | null>;
  onChange: (draft: DraftMenu) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onEditItem: (baris: BarisPesanan) => void;
  onRemoveItem: (id: string) => void;
}) {
  const detailMode = mode === "detail";
  const nilai = draft ?? {
    menu: MENU_CONTOH[0]!,
    varian: "normal" as const,
    jumlah: 1,
    hargaCustom: String(MENU_CONTOH[0]!.harga),
    catatan: "",
  };
  const customHarga = rupiahNumber(nilai.hargaCustom);
  const customError = nilai.varian === "custom" && nilai.hargaCustom !== "" &&
    (!Number.isInteger(customHarga) || customHarga < nilai.menu.harga);
  const customKosong = nilai.varian === "custom" && !nilai.hargaCustom;
  const hargaTampil = nilai.varian === "separuh"
    ? hargaSeparuh(nilai.menu.harga)
    : nilai.varian === "custom"
      ? (Number.isInteger(customHarga) ? Math.max(customHarga, nilai.menu.harga) : nilai.menu.harga)
      : nilai.menu.harga;

  const ganti = (perubahan: Partial<DraftMenu>) => {
    if (draft) onChange({ ...draft, ...perubahan });
  };

  /* Caret dijaga lewat digit, bukan lewat karakter: titik ribuan datang dan
     pergi, sedangkan digit yang sedang diketik tetap sama. Posisi baru dipasang
     setelah React menggambar ulang, karena mengganti value pada input yang
     dikendalikan melempar caret ke ujung. */
  const inputHargaRef = useRef<HTMLInputElement | null>(null);
  const caretHargaRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const posisi = caretHargaRef.current;
    caretHargaRef.current = null;
    const input = inputHargaRef.current;
    if (posisi === null || input === null || document.activeElement !== input) return;
    input.setSelectionRange(posisi, posisi);
  });

  const ubahHargaCustom = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const mentah = input.value;
    const caretMentah = input.selectionStart ?? mentah.length;

    const { digit, nolDibuang } = digitHargaCustom(mentah);
    let digitDiKiri = mentah.slice(0, caretMentah).replace(/\D/g, "").length - nolDibuang;
    digitDiKiri = Math.max(0, Math.min(digitDiKiri, digit.length));

    const tampil = tampilkanHargaCustom(digit);
    let caretBaru = 0;
    let terhitung = 0;
    while (caretBaru < tampil.length && terhitung < digitDiKiri) {
      if (tampil[caretBaru]! >= "0" && tampil[caretBaru]! <= "9") terhitung += 1;
      caretBaru += 1;
    }

    caretHargaRef.current = caretBaru;
    ganti({ hargaCustom: digit });
  };

  return (
    <Drawer.Root
      open={mode !== null}
      onOpenChange={(open) => { if (!open && mode !== null) onClose(); }}
      swipeDirection="down"
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="mock-drawer-backdrop" />
        <Drawer.Viewport className="mock-drawer-viewport">
          <Drawer.Popup className="mock-drawer-popup" finalFocus={finalFocusRef}>
            <div className="mock-drawer__handle" aria-hidden="true"><span /></div>
            <header className="mock-drawer__head">
              {detailMode
                ? <div className="mock-drawer__count-mark" aria-hidden="true">{jumlahItem}</div>
                : <ThumbnailMenu nama={nilai.menu.nama} />}
              <div className="mock-drawer__title">
                <p className="mock-eyebrow">{detailMode ? "RINCIAN PESANAN" : "ATUR PILIHAN"}</p>
                <Drawer.Title className="mock-drawer__title-text">
                  {detailMode ? "Detail pesanan" : `${nilai.menu.nama} — pilih varian`}
                </Drawer.Title>
                <Drawer.Description className="mock-drawer__description">
                  {detailMode ? `${jumlahItem} item · Total ${rupiah(total)}` : `Harga normal ${rupiah(nilai.menu.harga)}`}
                </Drawer.Description>
              </div>
              <Drawer.Close type="button" className="mock-close" aria-label="Tutup drawer">×</Drawer.Close>
            </header>

            {detailMode ? (
              <Drawer.Content className="mock-drawer-content mock-drawer-content--details">
                {itemRows.length ? (
                  <OrderReceipt items={itemRows} total={total} waktuMasuk={waktuPesanan} onEditItem={onEditItem} onRemoveItem={onRemoveItem} />
                ) : (
                  <div className="mock-empty-order">
                    <span aria-hidden="true">＋</span>
                    <p>Belum ada menu yang dipilih.</p>
                  </div>
                )}
              </Drawer.Content>
            ) : (
              <>
                <Drawer.Content className="mock-drawer-content">
                  <form id="mock-editor-form" onSubmit={onSubmit} noValidate>
                    <fieldset className="mock-variant-fieldset">
                      <legend>Pilih porsi</legend>
                      <div className={`mock-variant-grid ${bolehSeparuh(nilai.menu) ? "mock-variant-grid--three" : ""}`}>
                        <VariantChoice selected={nilai.varian === "normal"} onClick={() => ganti({ varian: "normal" })} label="Normal" harga={rupiah(nilai.menu.harga)} />
                        {bolehSeparuh(nilai.menu) && (
                          <VariantChoice selected={nilai.varian === "separuh"} onClick={() => ganti({ varian: "separuh" })} label="Separuh" harga={rupiah(hargaSeparuh(nilai.menu.harga))} />
                        )}
                        <VariantChoice selected={nilai.varian === "custom"} onClick={() => ganti({ varian: "custom" })} label="Harga sendiri" harga="Porsi lebih besar" />
                      </div>
                    </fieldset>

                    {nilai.varian === "custom" && (
                      <div className="mock-custom-price">
                        <label htmlFor="mock-harga-custom">Harga per porsi</label>
                        <div className="mock-price-input-wrap">
                          <span>Rp</span>
                          <input
                            ref={inputHargaRef}
                            id="mock-harga-custom"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            value={tampilkanHargaCustom(nilai.hargaCustom)}
                            onChange={ubahHargaCustom}
                            aria-invalid={Boolean(customError || customKosong)}
                            aria-describedby={customError || customKosong ? "mock-harga-error" : "mock-harga-bantuan"}
                            placeholder={tampilkanHargaCustom(String(nilai.menu.harga))}
                          />
                        </div>
                        {customError || customKosong
                          ? <p className="mock-error" id="mock-harga-error" role="alert">
                              {!Number.isInteger(customHarga) && nilai.hargaCustom ? "Harga harus berupa angka bulat." : `Harga minimal ${rupiah(nilai.menu.harga)}.`}
                            </p>
                          : <p className="mock-field-hint" id="mock-harga-bantuan">Isi harga untuk porsi lebih besar. Harga tidak boleh di bawah harga normal.</p>}
                      </div>
                    )}

                    <div className="mock-editor__row">
                      <div>
                        <span className="mock-control-label">Jumlah</span>
                        <div className="mock-stepper">
                          <button type="button" aria-label="Kurangi jumlah" onClick={() => ganti({ jumlah: Math.max(1, nilai.jumlah - 1) })}>−</button>
                          <output aria-live="polite">{nilai.jumlah}</output>
                          <button type="button" aria-label="Tambah jumlah" onClick={() => ganti({ jumlah: nilai.jumlah + 1 })}>+</button>
                        </div>
                      </div>
                      <div className="mock-editor__price">
                        <span>Harga satuan</span>
                        <strong>{rupiah(hargaTampil)}</strong>
                      </div>
                    </div>

                    <div className="mock-field mock-editor-note">
                      <label htmlFor="mock-catatan-menu" className="mock-field__label">
                        <span>Catatan untuk menu ini</span>
                      </label>
                      <span className="mock-field__hint">Tidak wajib diisi</span>
                      <textarea id="mock-catatan-menu" rows={2} value={nilai.catatan} onChange={(event) => ganti({ catatan: event.target.value })} placeholder="Contoh: tidak pedas" />
                    </div>
                  </form>
                </Drawer.Content>

                <footer className="mock-drawer__footer">
                  <button
                    type="submit"
                    form="mock-editor-form"
                    className="mock-button mock-button--primary mock-add-button"
                    disabled={Boolean(customError || customKosong)}
                  >
                    {editMode ? "Simpan perubahan" : "Tambah ke pesanan"}
                    <span>{rupiah(hargaTampil * nilai.jumlah)}</span>
                  </button>
                </footer>
              </>
            )}
            {detailMode && (
              <footer className="mock-drawer__footer">
                <Drawer.Close className="mock-button mock-button--secondary mock-detail-close">Tutup detail</Drawer.Close>
              </footer>
            )}
            <Drawer.Close className="sr-only">Tutup pilihan</Drawer.Close>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function VariantChoice({ selected, onClick, label, harga }: { selected: boolean; onClick: () => void; label: string; harga: string }) {
  return (
    <button type="button" aria-pressed={selected} className={`mock-variant-choice ${selected ? "is-selected" : ""}`} onClick={onClick}>
      <span className="mock-variant-choice__radio" aria-hidden="true">{selected && <i />}</span>
      <strong>{label}</strong>
      <small>{harga}</small>
    </button>
  );
}
