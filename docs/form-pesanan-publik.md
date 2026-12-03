# Form pesanan publik

Link yang bisa dibagikan, berisi form pesanan untuk hari masak berikutnya.
Semua kiriman ditampung mentah di satu tabel, lalu dieksport jadi CSV sembilan
kolom yang sudah bisa dibaca aplikasi. Form ini **menampung**; ia tidak
mencocokkan customer dan tidak membuat struk.

Status: **desain sudah final, belum diimplementasikan.**

> Dokumen ini sengaja berbahasa Indonesia atas permintaan pemilik. Aturan bahasa
> di `AGENTS.md` tetap berlaku untuk dokumen lain dan untuk kode.

Alasan form ini ada: pesanan sekarang masuk sebagai teks bebas di grup WhatsApp,
dan yang paling sering gagal adalah ada pesanan yang terlewat. Form yang mencatat
setiap kiriman apa adanya — dan tidak pernah membuangnya diam-diam — menutup
celah itu.

---

## Model dua tanggal

Ini bagian yang membentuk semua keputusan lain. Memesan dan memasak terjadi di
hari yang berbeda.

```
3 Jul 16.00   jendela buka — menu untuk 4 Jul harus sudah ada
3 Jul sore    foto menu diposting ke grup, link ikut ditempel
3–4 Jul       pesanan masuk: sore, malam, dan subuh
4 Jul 09.00   dapur mulai masak
4 Jul 12.00   jendela tutup otomatis
4 Jul         eksport CSV, diproses seperti biasa
```

Dua tanggal, dua-duanya disimpan:

| Kolom | Arti |
| --- | --- |
| `tanggal_pesan` | kapan pembeli benar-benar mengirim |
| `tanggal_layanan` | untuk hari apa makanannya |

Pesanan jam 00.30 tanggal 4 Jul tetap masuk batch 4 Jul. Itu bukan pesanan hari
baru, dan tidak boleh dipisah. Karena itulah jendela diikat ke **tanggal
layanan**, tidak pernah ke tanggal kalender.

Data asli membenarkan ritme ini. `impor-pesanan.test.ts` memuat baris sungguhan
dengan `chatDate` `06/10/2026 05.55.00` — jam 5:55 pagi, untuk layanan hari itu
juga.

---

## Keputusan

| Topik | Keputusan |
| --- | --- |
| Isian form | nama, alamat, WhatsApp (opsional), menu + qty + catatan per menu, catatan kirim |
| Harga | harga satuan dan total tampil; ongkir tidak termasuk |
| Stok | tidak ditampilkan, tidak dikunci |
| Jendela pesanan | otomatis, 16.00 → 12.00 hari berikutnya (Asia/Jakarta) |
| Tutup lebih awal | tombol manual "Tutup lebih awal" |
| Hari tanpa layanan | penanda "Libur" per tanggal |
| Varian dasar | tiap menu: Normal + Custom; Separuh untuk makanan di atas Rp 10.000 |
| Lantai harga Custom | harga Normal — Custom tidak bisa menurunkan harga |
| Foto | satu per item menu |
| Link | permanen, `/pesan/<slug>` — isinya berganti tiap hari, URL tidak |
| Penyuntingan menu | layar khusus "Menu Harian" |
| Pencocokan customer | **tidak di aplikasi.** Pemilik yang mengurus setelahnya |
| Pembuatan struk | **tidak dari form ini** |
| Eksport | CSV sembilan kolom, per tanggal layanan, `Order-tanggal 4 Jul 2026.csv` |
| `payment`, `ongkir` | dikosongkan saat eksport |
| Kiriman mencurigakan | tetap di daftar, ditandai — tidak pernah dibuang |
| Anti-bot tambahan | token bertanda tangan / proof-of-work / Turnstile — ditandai fitur ke depan, belum dipakai |

---

## Data

```
menu_hari        tanggal_layanan (date), aktif, libur, catatan,
                 ditutup_manual_pada (null = ikut jadwal)

menu_hari_item   menu_hari_id, product_client_id, variant_client_id,
                 nama_tampil, harga, foto_url, urutan, aktif

pesanan_masuk    id, created_at, tanggal_pesan, tanggal_layanan,
                 menu_hari_id, nama, alamat, wa, catatan_kirim,
                 items jsonb [{nama, varian, harga, qty, catatan}],
                 status, perlu_dicek, alasan_tanda, ip_hash
```

`menu_hari_item` merujuk `products` / `product_variants` lewat `client_id`,
supaya nama menu yang dieksport sama persis dengan katalog yang dipakai
importer.

`pesanan_masuk` tidak menyimpan `customer_id`, tidak menyimpan `match_status`,
tidak menyimpan `sale_id`. Pencocokan adalah pekerjaan pemilik, dilakukan di
luar aplikasi dengan aturan fuzzy yang sudah dipakai parser.

### Kenapa data mentah disimpan apa adanya

`nama`, `alamat`, dan `catatan_kirim` disimpan persis seperti yang diketik —
tanpa trim, tanpa kapitalisasi ulang, tanpa koreksi ejaan. Langkah parsing AI
bergantung pada teks aslinya, termasuk typo dan singkatan. Merapikannya justru
menghapus bukti.

Harga dan nama di-snapshot ke `items` saat dikirim. Mengubah menu besok tidak
boleh menulis ulang pesanan kemarin.

---

## Varian dasar

Setiap menu mendapat tiga varian dasar dengan id tetap dari
`variantClientId`: `p::normal`, `p::half`, `p::custom`. Karena id-nya
deterministik, backfill ke produk lama bisa dijalankan berulang tanpa
menghasilkan duplikat.

| Varian | `pricing_type` | Harga | Berlaku untuk |
| --- | --- | --- | --- |
| Normal | `fixed` | harga produk | semua menu |
| Separuh | `fixed` | `halfVariantPrice(harga)` | makanan, harga > Rp 10.000 |
| Custom | `custom` | diisi pemesan, minimal harga Normal | semua menu |

### Harga Separuh

`halfVariantPrice(price) = max(ceil(price / 2), 10_000)` — sudah ada di
`src/lib/pricing.ts` dan tidak diubah.

| Menu | Harga | Separuh |
| --- | --- | --- |
| Sayur Sop | 15.000 | 7.500 → **10.000** (kena lantai) |
| Nasi Goreng | 20.000 | **10.000** |
| Lodeh Rebung | 25.000 | **12.500** |
| Ayam Spesial | 35.000 | **17.500** |

### Kapan Separuh tidak dibuat

- **Minuman** — dilewati lewat `products.category`. "Es Teh Separuh" tidak
  berarti apa-apa.
- **Harga ≤ Rp 10.000** — Separuh akan sama persis dengan porsi penuh, jadi
  disembunyikan daripada membingungkan pembeli.

Varian di luar tiga itu tetap bisa ditambah manual seperti sekarang, dengan
`client_id` bebas.

### Custom

`pricing_type: "custom"`, dipakai untuk porsi yang lebih besar — misalnya Ayam
Spesial 35.000 diminta porsi 50.000. **Lantai harganya adalah harga Normal**,
jadi Custom tidak bisa dipakai menurunkan harga. Pembeli di form publik boleh
mengisi sendiri, tetap tunduk pada lantai itu.

### Sinkron harga

Mengubah harga Normal menghitung ulang harga Separuh. Riwayat aman:
`sale_items` dan `items` di `pesanan_masuk` menyimpan snapshot harga saat
transaksi.

### Dampak ke layar kasir

Tiga varian per menu membuat kisi kasir tiga kali lebih padat. Kartu menu tetap
satu; varian muncul sebagai pemilih setelah kartu ditekan, bukan tiga tombol
berjajar di dalam kartu.

---

## Jendela pesanan

```
buka    tanggal_layanan − 1 hari, jam 16.00 WIB
tutup   tanggal_layanan,          jam 12.00 WIB
```

Dua puluh jam, melintasi tengah malam. Jendela berurutan tidak pernah tumpang
tindih:

```
layanan 4 Jul   ████ 3 Jul 16.00 ──── 4 Jul 12.00
layanan 5 Jul                          ████ 4 Jul 16.00 ──── 5 Jul 12.00
                                            ↑
                             4 Jul 12.00–16.00 = tidak ada jendela
```

Jeda empat jam itu memang begitu, bukan kerusakan. Halaman harus mengatakannya
dengan bahasa manusia:

> Pesanan untuk besok dibuka jam 16.00.

Halaman kosong di jam itu terbaca sebagai link rusak, dan orangnya tidak akan
kembali jam empat.

### Cara menentukan menu yang ditampilkan

```
1. cari menu_hari yang aktif, tidak libur, dan jendelanya sedang terbuka
2. ambil yang tanggal_layanannya paling dekat
3. kalau tidak ada → tampilkan "belum tersedia" atau "sudah ditutup"
```

### Tiga hal yang akan merusaknya

1. **Zona waktu.** Vercel berjalan di UTC. Jam 16.00 WIB adalah 09.00 UTC.
   Menghitung jendela dengan jam lokal server akan menggeser pembukaan ke jam
   23.00. Semua perhitungan jendela wajib memakai `Asia/Jakarta` secara
   eksplisit.

2. **Menu belum dipublikasikan.** Jendela terbuka jam 16.00, ada atau tidak ada
   menunya. Artinya tenggat sebenarnya bagi pemilik adalah jam 16.00, bukan jam
   12.00. Kalau terlewat, halaman harus menampilkan "Menu besok belum tersedia",
   tidak pernah layar putih.

3. **Pesanan telat saat sudah memasak.** Dapur mulai jam 09.00 dan jendela tetap
   buka sampai 12.00. Itu disengaja. Pesanan yang masuk di antaranya tetap
   pesanan normal; hanya ditandai *"masuk setelah mulai masak"* di daftar supaya
   pemilik sadar ada yang menyusul, bukan kaget.

---

## Layar

| Layar | Akses | Isi |
| --- | --- | --- |
| `/pesan/<slug>` | publik, tanpa login | nama, alamat, WhatsApp, menu + qty + catatan, catatan kirim |
| Menu Harian | login | isi menu untuk satu tanggal layanan, harga, satu foto, urutan, Libur, Tutup lebih awal |
| Pesanan Masuk | login | daftar, filter tanggal layanan, tanda, eksport CSV |

### Rute publik berada di luar auth gate

`App.tsx` sekarang merender `MasukPage` sampai ada sesi, dan `DataProvider`
dipasang **di dalam** gate itu. Form publik tidak boleh menyentuh keduanya. Ia
hanya membaca dan menulis lewat `api/pesan/*`. Memasang `DataProvider` di rute
ini akan memicu pengambilan data tanpa autentikasi dan setiap halaman
menampilkan menu kosong.

### Mobile-first, dan tetap mobile di desktop

Form ini dipakai di HP, di dalam browser WhatsApp, di koneksi lambat.

- Rentang sasaran: **mobile S (320px) sampai tablet.**
- Di desktop **tidak** melebar jadi dua kolom. Satu kolom, `max-width` sekitar
  430px, ditengahkan, dengan ruang kosong di kiri-kanan. Tidak ada layout desktop
  terpisah sama sekali.
- Font input minimal 16px, supaya iOS tidak melakukan zoom saat fokus.
- Target sentuh minimal 44px.
- Tombol Kirim menempel di bawah.
- Kartu menu: foto dengan rasio tetap, nama, harga, stepper qty. Tidak ada
  affordance yang hanya muncul saat hover.

---

## Eksport CSV

Header, tidak berubah:

```
customer,chatDate,payment,ongkir,item,quantity,harga,note,sendNote
```

Pemetaan dari satu kiriman. Satu kiriman menghasilkan satu grup baris; tiga item
berarti tiga baris yang mengulang `customer` / `chatDate` / `payment` /
`ongkir`.

| Kolom | Sumber |
| --- | --- |
| `customer` | `"<nama> - <alamat>"`, persis seperti diketik |
| `chatDate` | waktu kirim, `DD/MM/YYYY HH.MM.SS` |
| `payment` | **kosong** |
| `ongkir` | **kosong** |
| `item` | nama menu + varian, mis. `"Lodeh Rebung Separuh"` |
| `quantity` | qty, bilangan bulat |
| `harga` | harga satuan snapshot |
| `note` | catatan per menu |
| `sendNote` | catatan kirim |

Tiga fakta yang sudah diverifikasi dari importer, bukan diasumsikan:

1. **`customer` adalah nama dan alamat digabung dengan `" - "`**, bukan dua
   kolom. Lihat fixture di `impor-pesanan.test.ts`.
2. **`payment` dan `ongkir` boleh kosong.** Baris asli di fixture itu sudah
   mengosongkan `payment`.
3. **`harga` adalah harga satuan**, bukan total baris — `impor-pesanan.ts`
   menghitung `subtotal += qty * harga`.

`chatDate` memakai titik sebagai pemisah (`06/10/2026 05.55.00`), bukan titik dua.

Hanya baris bersih yang dieksport. Baris yang masih bertanda menunggu keputusan
pemilik. Tidak ada yang hilang dalam kedua keadaan: tabel menyimpan semuanya,
jadi tanggal mana pun bisa dieksport ulang.

---

## Varian di kolom `item`

Varian dideteksi dari **teks nama item**, bukan dari `note`. Lihat
`varianDariNama` di `src/lib/cocok-produk.ts`:

```ts
if (/\b(separuh|setengah|1\s*\/?\s*2)\b/.test(n)) return "Separuh";
```

Jadi eksport menulis varian ke `item`:

```
item = "Lodeh Rebung Separuh"
note = "tanpa lombok"
```

Bukan menaruh varian di `note`. Ini menutup masalah lama di mana CSV menulis
`quantity 0.5` dengan catatan `"setengah porsi"`, sementara katalog memakai
varian `"Separuh"` dengan qty 1 — dua bentuk yang tidak pernah bertemu.

Konsekuensinya, `quantity` di eksport **selalu bilangan bulat**. Tidak boleh ada
baris dengan qty 0.5, karena setengah porsi sudah menjadi varian, bukan pecahan
kuantitas.

`namaPokok()` di file yang sama membuang kata varian sebelum mencocokkan nama
ke katalog, jadi `"Lodeh Rebung Separuh"` tetap ketemu produk `Lodeh Rebung`.

---

## Anti-spam

Aturan pemandunya: **karantina, jangan buang.** Filter spam yang menghapus data
diam-diam merusak tujuan form ini. Dan bagi pembeli awam, perlindungannya harus
tidak terlihat — apa pun yang perlu diklik atau dipecahkan akan menghilangkan
pesanan.

### Lapis 1 — aktif sejak awal, nol gesekan

| Mekanisme | Perilaku |
| --- | --- |
| Slug acak | `/pesan/a7f3k9m2xq`; bot tidak bisa menebaknya |
| Honeypot | field tersembunyi yang hanya diisi bot |
| Cek waktu isi | kirim di bawah 3 detik setelah halaman terbuka berarti bot |
| Dedupe | isi identik dalam 10 menit dihitung satu kali |
| Validasi server | maks 20 item, qty ≤ 100, nama ≤ 80 karakter, `menu_hari_item` harus ada, harga harus cocok snapshot |

Semuanya tidak terlihat. Tidak ada layar tambahan, tidak ada tantangan.

### Lapis 2 — tandai dulu, blokir belakangan

Rate limit **menandai** pada volume sedang dan baru memblokir keras pada angka
yang tidak mungkin dicapai pembeli asli (sekitar 50 per hari). Wifi kantor dan
kampus berbagi satu IP, jadi memblokir per IP pada ambang rendah akan menolak
pesanan asli dari satu gedung sekaligus.

Ini menggantikan aturan umum "3 per 10 menit, diblokir", yang tidak aman di sini.

### Lapis 3 — kendali pemilik

- `perlu_dicek` dan `alasan_tanda` (`honeypot`, `terlalu_cepat`, `ip_berulang`)
  memberi tanda merah pada baris beserta alasannya tertulis.
- "Ini orderan asli" menghapus tanda. "Tandai spam" mengubah status jadi
  `diabaikan`.
- "Tutup lebih awal" menghentikan jendela seketika tanpa perlu deploy.

### Fitur ke depan: pertahanan anti-bot tambahan

Tiga mekanisme sudah ditinjau dan **belum dipakai**. Dicatat di sini supaya
keputusannya tidak hilang, dan supaya tidak ada yang memasangnya tanpa sadar.

| Mekanisme | Biaya | Kenapa ditunda |
| --- | --- | --- |
| Token form bertanda tangan (HMAC) | gratis, kode sendiri | Menutup POST langsung tanpa membuka halaman. Kecil, tapi belum diputuskan |
| Proof-of-work (`crypto.subtle`) | gratis, kode sendiri | Menambah 300–500 ms saat menekan Kirim di HP lambat |
| Cloudflare Turnstile | gratis | Pihak ketiga, dan mode invisible mewajibkan rujukan Turnstile Privacy Addendum di kebijakan privasi sendiri |

Enam lapis di Lapis 1 sudah memadai untuk ancaman yang nyata di sini: bot
penjelajah buta dan orang iseng. Yang tidak ditangani CAPTCHA mana pun adalah
manusia yang memang berniat mengganggu — untuk itu yang bekerja adalah Lapis 3,
bukan tantangan.

**Kalau nanti memasang Turnstile**, fakta yang sudah diverifikasi Desember 2026:

- gratis, tantangan tak terbatas, tanpa biaya per request; Enterprise hanya
  soal fitur, bukan kuota
- cukup akun Cloudflare gratis; **tidak perlu** proxy atau memindahkan DNS —
  Vercel tetap Vercel
- semua mode gratis termasuk invisible; batas 20 widget per akun dan 10
  hostname per widget
- syarat yang mengikat: mode invisible mewajibkan penyebutan Turnstile Privacy
  Addendum di kebijakan privasi sendiri. Cloudflare mencatat IP, TLS
  fingerprint, dan User-Agent pengunjung
- sumber: `developers.cloudflare.com/turnstile/plans`,
  `cloudflare.com/products/turnstile`

**Kalau nanti memasang proof-of-work**, aturannya:

- pakai `crypto.subtle` bawaan browser — jangan menulis algoritma kriptografi
  sendiri, yang custom adalah alurnya bukan matematikanya
- tantangan harus sekali pakai dan punya batas waktu
- browser harus boleh menyerah, dan penolakan wajib tercatat di `alasan_tanda`

Ditolak sejak awal: reCAPTCHA kotak centang (kelihatan, dan diblokir di sebagian
jaringan), OTP WhatsApp (API berbayar, dan orang malas menunggu), login
(mematikan seluruh gunanya link shareable).

### Kalimat error

Kiriman yang kena rate limit tidak boleh menjawab "429" atau "Too many requests".
Pakai kalimat yang orang memang ucapkan:

> Pesanan kamu sudah masuk kok. Tunggu sebentar ya, jangan kirim ulang.

---

## Keamanan

RLS tetap tertutup. Tidak ada policy `anon` yang ditambahkan. Semua lewat function
Vercel `api/pesan/*` memakai service role, jadi kunci rahasianya tidak pernah
sampai ke browser — bentuk yang sama dengan function itsfood yang sudah ada.

IP disimpan sebagai hash bersalt, tidak pernah mentah.

Slug dibuat sekali dan disimpan sebagai data tetap. Membuatnya ulang tiap deploy
akan mematikan setiap link yang sudah tersebar di WhatsApp.

---

## Yang tidak dibangun

Sengaja di luar cakupan, supaya tidak ada yang menambahkannya tanpa sadar:

- mencocokkan kiriman ke `customers` / `customer_aliases`
- membuat atau memperbarui customer
- membuat struk atau baris `sales`
- memutuskan pembayaran dan ongkir saat kirim
- menampilkan atau mengunci stok
- membuat gambar menu untuk grup — itu pekerjaan terpisah
- login atau akun apa pun untuk pembeli
