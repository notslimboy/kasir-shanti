import { expect, test } from "@playwright/test";

import { SALE_BARIS, SALE_FIXTURE, pakaiSupabasePalsu } from "./fixture-supabase";

/* Tombol "muat ulang" di header Dashboard Penjualan.

   Halaman ini yang paling lama dibiarkan terbuka di meja kasir, dan struk dari
   perangkat lain hanya muncul setelah data ditarik ulang. Sebelum ada tombol
   ini satu-satunya jalan adalah me-refresh browser — seluruh halaman, filter,
   dan posisi gulir ikut hilang. */

test("muat ulang menarik data dari server lagi", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });

  /* Dihitung dari request yang benar-benar keluar, bukan dari tampilan: kalau
     tombolnya cuma memutar ikonnya tanpa memanggil apa pun, halaman terlihat
     sama dan test berbasis tampilan akan tetap hijau. */
  let tarikanSales = 0;
  page.on("request", (r) => {
    if (r.url().includes("/rest/v1/sales")) tarikanSales++;
  });

  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const sebelum = tarikanSales;
  expect(
    sebelum,
    "halaman tidak menarik sales sama sekali — test ini tidak menguji apa pun",
  ).toBeGreaterThan(0);

  const muatUlang = page.getByRole("button", { name: "Muat ulang data" });
  await expect(muatUlang, "tombol muat ulang tidak ada di header penjualan").toBeVisible();
  await muatUlang.click();

  await expect
    .poll(() => tarikanSales, {
      message: "tombol muat ulang tidak menarik data lagi — ikonnya berputar tanpa memanggil apa pun",
    })
    .toBeGreaterThan(sebelum);
});

/* Muat ulang menarik 3 permintaan sales + katalog; di jaringan kasir itu
   beberapa detik. Selama itu tombolnya harus terlihat sedang bekerja, dan
   begitu selesai hasilnya harus dilaporkan — kalau tidak, "tidak ada struk
   baru" dan "tombolnya tidak jalan" terlihat sama saja. */

test("saat menarik data, ikon tombol berganti jadi pemutar", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });

  /* Perlambat sales-nya dulu. Route yang didaftarkan SETELAH fixture dijalankan
     lebih dulu, dan `fallback()` meneruskan ke handler fixture — jadi
     perlambatannya tidak menggantikan data, cuma menunda jawabannya. */
  await page.route("**/rest/v1/sales**", async (route) => {
    await new Promise((r) => setTimeout(r, 900));
    await route.fallback();
  });

  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const tombol = page.getByRole("button", { name: "Muat ulang data" });
  await tombol.click();

  await expect(
    tombol,
    "tombol muat ulang tidak menandai dirinya sedang bekerja (aria-busy)",
  ).toHaveAttribute("aria-busy", "true");

  /* Nama aksesibilitasnya TIDAK berubah saat sibuk: tombol yang berganti nama
     tidak bisa ditemukan lagi oleh pembaca layar maupun oleh test — persis
     saat kasir sedang menunggunya. */
  await expect(tombol, "nama tombol berubah saat sibuk").toHaveAttribute(
    "aria-label",
    "Muat ulang data",
  );

  /* Dijaring dari teksnya, bukan `getByRole("status")` telanjang: saat toast
     berganti, yang lama masih ada sebentar untuk animasi keluarnya, jadi ada
     dua elemen ber-role status dalam satu tarikan napas. */
  await expect(
    page.getByRole("status").filter({ hasText: "Menarik data terbaru" }),
    "tidak ada laporan apa pun saat data sedang ditarik",
  ).toBeVisible();
});

test("setelah selesai, hasil tarikan dilaporkan lewat toast", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Muat ulang data" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "Data ditarik ulang" }),
    "tidak ada laporan setelah data selesai ditarik — kasir tidak tahu apakah tarikannya berhasil",
  ).toBeVisible({ timeout: 20_000 });
});

test("tarikan yang gagal dilaporkan, dan tabel lama tidak dikosongkan", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const baris = page.locator("tbody tr").filter({ hasText: SALE_FIXTURE.receipt_no }).first();
  await expect(baris, "struk tidak muncul sebelum tombol ditekan").toBeVisible();

  /* Server mati setelah halaman terisi — keadaan yang paling membingungkan:
     yang tampil masih ada, yang baru gagal. */
  await page.route("**/rest/v1/**", (route) => route.fulfill({ status: 500, body: "boom" }));
  await page.getByRole("button", { name: "Muat ulang data" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "Gagal menarik data" }),
    "tarikan yang gagal tidak dilaporkan — sama saja dengan tarikan yang tidak membawa struk baru",
  ).toBeVisible({ timeout: 20_000 });

  /* Yang lama tetap di layar: menekan muat ulang saat server tidak terjawab
     tidak boleh menghapus tabel yang sedang dibaca kasir. */
  await expect(
    baris,
    "tabel dikosongkan padahal tarikan barunya gagal — data lama masih bisa dibaca",
  ).toBeVisible();
});

test("muat ulang duduk di sebelah kiri Export CSV", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const muat = await page.getByRole("button", { name: "Muat ulang data" }).boundingBox();
  const ekspor = await page.getByRole("button", { name: "Export CSV" }).boundingBox();
  if (!muat || !ekspor) throw new Error("tombol tidak punya kotak");

  expect(
    muat.x + muat.width,
    "tombol muat ulang tidak di sebelah kiri Export CSV",
  ).toBeLessThanOrEqual(ekspor.x);

  /* Satu baris, bukan bertumpuk: keduanya kendali header yang dibaca
     bersamaan. */
  expect(
    Math.abs(muat.y + muat.height / 2 - (ekspor.y + ekspor.height / 2)),
    "muat ulang dan Export CSV tidak sebaris",
  ).toBeLessThan(4);
});

/* Pindah tab tanggal (Harian / Mingguan / Bulanan / Custom).

   Dulu tiap rentang menarik datanya sendiri dari server: tab yang belum
   pernah dibuka menunggu jaringan — terukur 346ms (Mingguan) dan 530ms
   (Bulanan) pada server lokal berlatensi 150ms — dan itulah yang terasa
   "tidak instan", karena tabnya menyala seketika sementara isinya menyusul.

   Yang diuji di sini bukan durasinya (angka waktu di CI selalu goyah), tapi
   sebabnya: rentang lain sudah ditarik lebih dulu, jadi pindah tab TIDAK
   mengeluarkan permintaan baru. Kalau pemanasan latar belakang itu hilang,
   jumlah permintaannya naik dan testnya gagal. */
test("tab tanggal lain sudah disiapkan sebelum diklik", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });

  const batasRentang = new Set<string>();
  let tarikanSales = 0;
  page.on("request", (r) => {
    if (!r.url().includes("/rest/v1/sales")) return;
    tarikanSales++;
    for (const p of new URL(r.url()).searchParams.getAll("completed_at")) batasRentang.add(p);
  });

  await page.goto("/penjualan");
  await expect(page.getByRole("heading", { name: "Dashboard Penjualan" })).toBeVisible();

  /* Tiga batas bawah yang berbeda: rentang yang sedang dilihat + tab lain
     (bulan berjalan dan "30 hari" dari kalender Custom). Pada tanggal 1,
     Bulanan sama dengan Harian sehingga yang tersisa tiga — karena itu >= 3,
     bukan angka tetap. */
  await expect
    .poll(() => batasRentang.size, {
      message: "tab lain tidak ditarik di latar belakang — pindah tab akan menunggu jaringan",
    })
    .toBeGreaterThanOrEqual(3);

  /* Menunggu SEMUA permintaan pemanasan selesai, bukan cuma keluar: kalau
     tab diklik saat pemanasan masih jalan, jumlah permintaan berikutnya
     bergantung waktu, dan testnya jadi goyah. */
  await page.waitForLoadState("networkidle");
  const sebelum = tarikanSales;

  for (const tab of ["Mingguan", "Bulanan", "Harian"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
  }
  /* Beri kesempatan permintaan yang (kalau ada bug) menyusul untuk tercatat:
     tanpa jeda ini, permintaannya bisa belum sempat keluar saat diperiksa. */
  await page.waitForTimeout(600);

  expect(
    tarikanSales - sebelum,
    "pindah tab masih menarik data dari server — padahal rentangnya sudah disiapkan",
  ).toBe(0);
});

test("memilih rentang custom menarik datanya sebelum tombol Terapkan", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });

  let tarikanSales = 0;
  page.on("request", (r) => {
    if (r.url().includes("/rest/v1/sales")) tarikanSales++;
  });

  await page.goto("/penjualan");
  await expect(page.getByRole("heading", { name: "Dashboard Penjualan" })).toBeVisible();

  /* Pemanasan latar belakang diselesaikan dulu; kalau tidak, yang terhitung
     di bawah bisa saja permintaan pemanasan, bukan pratinjau rentangnya. */
  await page.waitForLoadState("networkidle");
  const sebelum = tarikanSales;

  /* Dua tanggal yang tidak mungkin sama dengan preset mana pun, dan yang
     rentangnya 2 hari sehingga bisa diperiksa dari chip di layar: H-3 dan H-2.

     Kalender terbuka di bulan berjalan, jadi di awal bulan H-3 jatuh di bulan
     sebelumnya dan tidak dirender. Mundurkan kalendernya dulu — jangan diganti
     jadi tanggal lain, karena tanggal yang berdekatan dengan hari ini bisa
     sudah masuk rentang yang dipanaskan di latar belakang, dan tes ini justru
     menguji bahwa rentang BARU ditarik saat tanggal kedua dipilih. */
  const hariLalu = (n: number) => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);
  };

  const pilihHari = async (d: Date) => {
    const sel = `[data-day="${d.toDateString()}"]`;
    for (let i = 0; i < 3; i++) {
      if (await page.locator(sel).count()) break;
      const contoh = await page.locator("[data-day]").first().getAttribute("data-day");
      const bulanTampil = new Date(contoh ?? "").getMonth();
      const mundur =
        d.getMonth() < bulanTampil || (bulanTampil === 0 && d.getMonth() === 11);
      await page
        .getByRole("button", { name: mundur ? "Bulan sebelumnya" : "Bulan berikutnya" })
        .click();
    }
    await page.locator(sel).click();
  };

  await page.getByRole("button", { name: "Pilih rentang tanggal" }).click();
  await pilihHari(hariLalu(3));
  await pilihHari(hariLalu(2));

  /* Jeda antara klik tanggal kedua dan "Terapkan" dipakai untuk menarik
     datanya. Diperiksa SEBELUM menekan Terapkan: kalau penarikannya baru
     mulai saat diterapkan, yang diuji di sini tidak ada. */
  await expect
    .poll(() => tarikanSales, {
      message: "rentang custom belum ditarik saat tanggal kedua dipilih — menerapkan jadi menunggu jaringan",
    })
    .toBeGreaterThan(sebelum);
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Terapkan" }).click();
  await expect(page.getByRole("tab", { name: "Custom" })).toHaveAttribute("aria-selected", "true");
  /* Chip "2 hari" di baris filter — dibedakan dari angka serupa di kartu
     KOT ("Menu Terlaris (2 hari)") yang juga menampilkan jumlah hari. */
  await expect(page.locator("span.figure", { hasText: /^2 hari$/ })).toBeVisible();

  /* Rentangnya sudah ada di memori: menekan Terapkan tidak menunggu
     permintaan baru, dan penanda "memuat" tidak perlu muncul. */
  const sesudahTerapkan = tarikanSales;
  await expect(page.getByText("Memuat rentang…")).toHaveCount(0);
  expect(
    tarikanSales - sesudahTerapkan,
    "menerapkan rentang custom menarik ulang data yang sudah ditarik",
  ).toBe(0);
});

/* Pencarian nama menu.

   Pertanyaan yang mau dijawab kasir bukan "struk mana yang nomornya begini",
   tapi "siapa saja yang pesan rawon, berapa orang". Karena itu pencarian juga
   mencocokkan ISI struk, bukan cuma kolom di barisnya, dan hasilnya tetap
   struk utuh — bukan potongan baris item. */
test("pencarian nama menu menemukan struk siapa saja yang memesan menu itu", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  const struk = (id: number, no: string, nama: string) => ({
    ...SALE_FIXTURE,
    id,
    receipt_no: no,
    customer_name: nama,
  });
  const item = (id: number, saleId: number, nama: string, qty: number) => ({
    ...SALE_BARIS,
    id,
    sale_id: saleId,
    name: nama,
    menu_name: nama,
    quantity: qty,
    line_total: 35_000 * qty,
  });

  await pakaiSupabasePalsu(page, {
    sales: [
      struk(1, "SH-20261006-0101", "Anis BTH"),
      struk(2, "SH-20261006-0102", "Sadikin 11"),
      struk(3, "SH-20261006-0103", "Toko Lain"),
    ],
    sale_items: [
      item(1, 1, "Tepo Tahu", 2),
      item(2, 2, "Rawon", 1),
      item(3, 3, "Tepo Tahu", 1),
      item(4, 3, "Rawon", 1),
    ],
  });

  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const cari = page.getByRole("textbox", { name: /cari no struk/i });
  /* Baris tabel yang benar-benar data: tabel juga merender satu baris
     keadaan kosong dengan `colSpan`, dan baris itu bukan hasil pencarian. */
  const baris = page.locator("tbody tr:not(:has(td[colspan]))");
  const ringkasan = page.getByRole("status").filter({ hasText: "struk ·" });

  await expect(baris, "tiga struk tidak tampil sebelum mencari").toHaveCount(3);

  await cari.fill("tepo");
  await expect(
    baris,
    "mencari nama menu tidak menyaring struk — struk yang memesan menu itu harus muncul, yang lain tidak",
  ).toHaveCount(2);
  await expect(
    ringkasan,
    "ringkasan jumlah pemesan menu tidak muncul — kasir tidak tahu ada berapa orang",
  ).toContainText("2 struk");
  await expect(ringkasan, "jumlah porsi tidak ikut dihitung").toContainText("3 porsi");
  await expect(ringkasan, "nama menu yang cocok tidak disebut").toContainText("Tepo Tahu");

  /* Salah ketik adalah keadaan normal di meja kasir, bukan pengecualian:
     "tepi tahu" harus tetap menemukan "Tepo Tahu". */
  await cari.fill("tepi tahu");
  await expect(baris, "salah ketik satu huruf membuat hasilnya kosong").toHaveCount(2);

  await cari.fill("rawon");
  await expect(baris, "pencarian menu kedua ikut menyaring").toHaveCount(2);
  await expect(ringkasan).toContainText("2 porsi");

  /* Menu yang tidak ada di struk mana pun: nol hasil, dan ringkasan menu
     tidak boleh muncul seolah ada yang cocok. */
  await cari.fill("lumpur");
  await expect(baris, "menu yang tidak dipesan siapa pun malah menampilkan struk").toHaveCount(0);
  await expect(ringkasan).toHaveCount(0);

  /* Dikosongkan = semua kembali. Pencarian kosong tidak boleh menyembunyikan
     daftar, karena itu keadaan awal halaman. */
  await cari.fill("");
  await expect(baris, "menghapus pencarian tidak mengembalikan seluruh daftar").toHaveCount(3);
});

test("cetak ulang pilihan memakai urutan tanggal struk, bukan urutan klik", async ({ page }) => {
  const sale = (id: number, receipt_no: string, customer_name: string, completed_at: string) => ({
    ...SALE_FIXTURE,
    id,
    receipt_no,
    customer_name,
    completed_at,
    created_at: completed_at,
  });
  const sales = [
    sale(1, "SH-20261006-0303", "Cetak Terakhir", "2026-10-06T05:00:00.000Z"),
    sale(2, "SH-20261006-0301", "Cetak Pertama", "2026-10-06T02:00:00.000Z"),
    sale(3, "SH-20261006-0302", "Tidak Dipilih", "2026-10-06T03:00:00.000Z"),
  ];
  await pakaiSupabasePalsu(page, {
    sales,
    sale_items: sales.map((item) => ({ ...SALE_BARIS, id: item.id, sale_id: item.id })),
  });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const terakhir = page.getByRole("checkbox", { name: /SH-20261006-0303 untuk Cetak Terakhir/ });
  const pertama = page.getByRole("checkbox", { name: /SH-20261006-0301 untuk Cetak Pertama/ });
  await terakhir.locator("..").click();
  await pertama.locator("..").click();
  await expect(terakhir).toBeChecked();
  await expect(pertama).toBeChecked();
  await expect(page.getByRole("button", { name: "Cetak ulang 2 struk" })).toBeVisible();
  await page.getByRole("button", { name: "Cetak ulang 2 struk" }).click();

  /* Read the actual batch document produced by cetakStruk(), not merely the
     checkbox order. The hidden iframe is the content sent to window.print(). */
  const frame = page.frameLocator("iframe.receipt-print-frame");
  await expect(frame.locator(".receipt-paper")).toHaveCount(2);
  await expect(frame.locator(".receipt-customer-name")).toHaveText(["Cetak Pertama", "Cetak Terakhir"]);
});

test("aksi pilihan hanya tiga tombol dan bar hilang saat pilihan dibatalkan", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const pilih = page.getByRole("checkbox", { name: /Pilih struk .* untuk/ });
  await pilih.locator("..").click();
  const bar = page.getByRole("group", { name: "Aksi struk terpilih" });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button")).toHaveCount(3);
  await expect(bar.getByRole("button", { name: "Tandai Lunas" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Cetak ulang 1 struk" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Hapus", exact: true })).toBeVisible();
  await expect(bar.getByText("Hapus pilihan", { exact: true })).toHaveCount(0);
  await expect(bar.getByRole("status")).toHaveText("1 struk dipilih dari baris yang tampil.");

  await pilih.locator("..").click();
  await expect(bar).toHaveCount(0);
});

test("bulk Tandai Lunas menulis berurutan, melewati lunas, dan merangkum kegagalan", async ({ page }) => {
  const sales = [
    { ...SALE_FIXTURE, id: 1, receipt_no: "SH-20261006-0501", customer_name: "Belum Satu", paid_amount: 0 },
    { ...SALE_FIXTURE, id: 2, receipt_no: "SH-20261006-0502", customer_name: "Sudah Lunas", paid_amount: 35_000 },
    { ...SALE_FIXTURE, id: 3, receipt_no: "SH-20261006-0503", customer_name: "Belum Tiga", paid_amount: 0 },
  ];
  await pakaiSupabasePalsu(page, { sales });

  const paymentWrites: number[] = [];
  let activePaymentWrites = 0;
  let maxActivePaymentWrites = 0;
  await page.route("**/rest/v1/sale_payments**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const payload = request.postDataJSON() as { sale_id: number };
    paymentWrites.push(payload.sale_id);
    activePaymentWrites += 1;
    maxActivePaymentWrites = Math.max(maxActivePaymentWrites, activePaymentWrites);
    await new Promise((resolve) => setTimeout(resolve, 120));
    activePaymentWrites -= 1;
    if (payload.sale_id === 3) {
      await route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"simulated failure"}' });
      return;
    }
    await route.fallback();
  });

  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");
  for (const no of ["0501", "0502", "0503"]) {
    const checkbox = page.getByRole("checkbox", { name: new RegExp(`SH-20261006-${no} untuk`) });
    await checkbox.locator("..").click();
  }
  await page.getByRole("button", { name: "Tandai Lunas" }).click();
  await expect(page.getByRole("dialog")).toContainText("Tandai lunas 3 struk?");
  await page.getByRole("button", { name: "Ya, tandai lunas" }).click();

  await expect(page.getByRole("status").filter({ hasText: "1 transaksi berhasil, 1 gagal." })).toBeVisible({ timeout: 20_000 });
  expect(paymentWrites, "struk lunas harus dilewati dan dua pembayaran dicoba sesuai urutan").toEqual([1, 3]);
  expect(maxActivePaymentWrites, "pembayaran berjalan bersamaan dan dapat menimpa saldo deposit customer").toBe(1);
  await expect(page.getByRole("group", { name: "Aksi struk terpilih" })).toHaveCount(0);
});

test("bulk Tandai Lunas mempertahankan pilihan bila semua struk sudah lunas", async ({ page }) => {
  await pakaiSupabasePalsu(page, {
    sales: [
      { ...SALE_FIXTURE, id: 1, receipt_no: "SH-20261006-0551", paid_amount: 35_000 },
      { ...SALE_FIXTURE, id: 2, receipt_no: "SH-20261006-0552", paid_amount: 35_000 },
    ],
  });
  let paymentWrites = 0;
  await page.route("**/rest/v1/sale_payments**", async (route) => {
    if (route.request().method() === "POST") paymentWrites += 1;
    await route.fallback();
  });

  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");
  for (const no of ["0551", "0552"]) {
    await page.getByRole("checkbox", { name: new RegExp(`SH-20261006-${no} untuk`) }).locator("..").click();
  }
  await page.getByRole("button", { name: "Tandai Lunas" }).click();
  await page.getByRole("button", { name: "Ya, tandai lunas" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Semua pilihan sudah lunas." })).toBeVisible();
  expect(paymentWrites, "struk yang sudah lunas tidak perlu menulis pembayaran baru").toBe(0);
  await expect(page.getByRole("group", { name: "Aksi struk terpilih" })).toBeVisible();
  await expect(page.getByText("2 struk dipilih dari baris yang tampil.")).toBeVisible();
});

test("bulk Hapus meminta konfirmasi dan pembatalan tidak menulis", async ({ page }) => {
  const sales = [
    { ...SALE_FIXTURE, id: 1, receipt_no: "SH-20261006-0601", customer_name: "Hapus Satu" },
    { ...SALE_FIXTURE, id: 2, receipt_no: "SH-20261006-0602", customer_name: "Hapus Dua" },
  ];
  await pakaiSupabasePalsu(page, { sales });
  let deleteWrites = 0;
  await page.route("**/rest/v1/sales**", async (route) => {
    if (route.request().method() === "DELETE") deleteWrites += 1;
    await route.fallback();
  });

  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");
  for (const no of ["0601", "0602"]) {
    const checkbox = page.getByRole("checkbox", { name: new RegExp(`SH-20261006-${no} untuk`) });
    await checkbox.locator("..").click();
  }
  await page.getByRole("group", { name: "Aksi struk terpilih" }).getByRole("button", { name: "Hapus", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Hapus 2 struk?");
  expect(deleteWrites, "menekan Hapus langsung menulis sebelum konfirmasi").toBe(0);
  await page.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(deleteWrites, "membatalkan konfirmasi tetap mengirim penghapusan").toBe(0);
  await expect(page.getByRole("group", { name: "Aksi struk terpilih" })).toBeVisible();
});

test("checkbox tidak membuka drawer; klik baris tetap membukanya", async ({ page }) => {
  await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const checkbox = page.getByRole("checkbox", {
    name: `Pilih struk ${SALE_FIXTURE.receipt_no} untuk ${SALE_FIXTURE.customer_name}`,
  });
  await checkbox.locator("..").click();
  await expect(checkbox).toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cetak ulang 1 struk" })).toBeVisible();

  await page.locator("tbody tr").filter({ hasText: SALE_FIXTURE.receipt_no }).click({ position: { x: 120, y: 20 } });
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("pilih semua hanya memilih baris hasil pencarian", async ({ page }) => {
  const sales = [
    { ...SALE_FIXTURE, id: 1, receipt_no: "SH-20261006-0401", customer_name: "Filtered Satu" },
    { ...SALE_FIXTURE, id: 2, receipt_no: "SH-20261006-0402", customer_name: "Filtered Dua" },
    { ...SALE_FIXTURE, id: 3, receipt_no: "SH-20261006-0403", customer_name: "Tidak Cocok" },
  ];
  await pakaiSupabasePalsu(page, {
    sales,
    sale_items: sales.map((item) => ({ ...SALE_BARIS, id: item.id, sale_id: item.id })),
  });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  await page.getByRole("textbox", { name: /cari no struk/i }).fill("Filtered");
  const selectSemua = page.getByRole("checkbox", { name: /Pilih semua 2 struk Aktif yang tampil/ });
  await selectSemua.locator("..").click();
  await expect(selectSemua).toBeChecked();
  await expect(page.getByRole("button", { name: "Cetak ulang 2 struk" })).toBeVisible();
  await expect(page.getByText("2 struk dipilih dari baris yang tampil.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /SH-20261006-0403 untuk Tidak Cocok/ })).toHaveCount(0);
});

test("struk Terhapus tidak memiliki checkbox pemilihan", async ({ page }) => {
  await pakaiSupabasePalsu(page, {
    sales: [{ ...SALE_FIXTURE, deleted_at: "2026-10-07T00:00:00.000Z" }],
  });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");
  await page.getByRole("tab", { name: /Terhapus/ }).click();

  await expect(page.getByRole("checkbox", { name: /Pilih struk/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /Pilih semua/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Aksi struk terpilih" })).toHaveCount(0);
});
