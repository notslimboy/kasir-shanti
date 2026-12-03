import { expect, test } from "@playwright/test";

import {
  ALIAS_TAG_DI_ALIAS,
  CUSTOMER_TAG_DI_ALIAS,
  SALE_FIXTURE,
  SALE_NAMA_PANJANG,
  SALE_TANPA_TAG,
  SALE_TAG_DI_ALIAS,
  pakaiSupabasePalsu,
} from "./fixture-supabase";

/* Tanda yang dipakai penjualan.tsx untuk struk tanpa area. Disalin di sini
   karena tes tidak boleh mengimpor konstanta dari halaman: kalau tandanya
   berubah, tes harus ikut gagal, bukan diam-diam menyalin nilai baru. */
const TANPA_TAG_TAMPIL = "—";
const NAMA_CUSTOMER_DUA_BARIS = [
  "Sutorejo Tengah VI Gg 11 - Anak Bu Edi",
  "Pantai Mentari Blok SF / 9",
  "Mulyosari Utara XI / 58",
];

const NAMA_REGION_TABEL = "Tabel Detail Struk, geser horizontal untuk melihat kolom lainnya";

async function pastikanPerilakuTabelResponsif(page: import("@playwright/test").Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/penjualan");
  await page.waitForLoadState("networkidle");

  const region = page.getByRole("region", { name: NAMA_REGION_TABEL });
  await expect(region, `tabel tidak tampil pada lebar ${width}px`).toBeVisible();

  const ukuranDokumen = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    ukuranDokumen.scrollWidth,
    `dokumen meluber horizontal pada lebar ${width}px`,
  ).toBeLessThanOrEqual(ukuranDokumen.clientWidth + 1);

  const ukuranRegion = await region.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(
    ukuranRegion.scrollWidth,
    `wrapper tidak menggulir horizontal pada lebar ${width}px`,
  ).toBeGreaterThan(ukuranRegion.clientWidth);

  const baris = page
    .locator("tbody tr:not(:has(td[colspan]))")
    .filter({ hasText: SALE_NAMA_PANJANG })
    .first();
  await expect(baris, "struk fixture tidak muncul di tabel").toBeVisible();
  const customer = baris.locator("td").first();
  const customerHeader = page.getByRole("columnheader", { name: "Customer" });
  const lebarKolom = await page.locator("table colgroup col").first().evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).width),
  );
  const [headerBox, initialCellBox] = await Promise.all([
    customerHeader.boundingBox(),
    customer.boundingBox(),
  ]);
  expect(lebarKolom, `colgroup Customer bukan 240px pada ${width}px`).toBe(240);
  expect(headerBox?.width, `header Customer bukan 240px pada ${width}px`).toBe(240);
  expect(initialCellBox?.width, `sel Customer bukan 240px pada ${width}px`).toBe(240);
  const namaCustomer = customer.locator("span").first();
  await expect(namaCustomer, "nama Customer tidak tampak di sel pinned").toBeVisible();
  const ukuranNama = await namaCustomer.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(ukuranNama.clientWidth, `nama Customer terpotong sampai tidak terbaca pada ${width}px`).toBeGreaterThan(0);
  expect(await namaCustomer.textContent()).toContain(SALE_NAMA_PANJANG);
  const tinggiBaris = await page
    .locator("tbody tr:not(:has(td[colspan]))")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const text = row.querySelector("td span")!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const lines = new Set(
          [...range.getClientRects()]
            .filter((rect) => rect.width > 0)
            .map((rect) => Math.round(rect.top)),
        ).size;
        return { lines, height: Math.round(row.getBoundingClientRect().height) };
      }),
    );
  const alignmentCheckbox = await page
    .locator("tbody tr:not(:has(td[colspan]))")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const text = row.querySelector("td span.line-clamp-2")!;
        const checkbox = row.querySelector('td label > span[aria-hidden="true"]')!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const firstLine = [...range.getClientRects()].find((rect) => rect.width > 0)!;
        const checkboxBox = checkbox.getBoundingClientRect();
        return {
          name: text.textContent?.trim(),
          lines: new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size,
          offset: Math.round((checkboxBox.top - firstLine.top) * 100) / 100,
          rowHeight: Math.round(row.getBoundingClientRect().height),
        };
      }),
    );
  console.log(`checkbox alignment ${width}px`, alignmentCheckbox);
  expect(
    Math.max(...alignmentCheckbox.map((row) => row.offset)) -
      Math.min(...alignmentCheckbox.map((row) => row.offset)),
    `checkbox tidak sejajar dengan baris teks pertama pada ${width}px`,
  ).toBeLessThanOrEqual(1);
  const headerAlignment = await page.getByRole("columnheader", { name: "Customer" }).evaluate((header) => {
    const checkbox = header.querySelector('label > span[aria-hidden="true"]')!;
    const label = header.querySelector("button span")!;
    const range = document.createRange();
    range.selectNodeContents(label);
    const firstLine = [...range.getClientRects()].find((rect) => rect.width > 0)!;
    return Math.round((checkbox.getBoundingClientRect().top - firstLine.top) * 100) / 100;
  });
  console.log(`header checkbox offset ${width}px`, headerAlignment);
  expect(
    Math.abs(headerAlignment - alignmentCheckbox.find((row) => row.lines === 1)!.offset),
    `checkbox header tidak sejajar dengan baris teks pertama pada ${width}px`,
  ).toBeLessThanOrEqual(1);
  const posisiHorizontal = await page.getByRole("columnheader", { name: "Customer" }).evaluate((header) => {
    const headerCheckbox = header.querySelector('label > span[aria-hidden="true"]')!;
    const headerLabel = header.querySelector("button span")!;
    const bodyRows = [...document.querySelectorAll("tbody tr:not(:has(td[colspan]))")].slice(0, 2);
    return {
      headerCheckboxX: headerCheckbox.getBoundingClientRect().x,
      rowCheckboxX: bodyRows.map((row) => row.querySelector('td label > span[aria-hidden="true"]')!.getBoundingClientRect().x),
      headerLabelX: headerLabel.getBoundingClientRect().x,
      bodyLabelX: bodyRows.map((row) => row.querySelector("td span.line-clamp-2")!.getBoundingClientRect().x),
    };
  });
  console.log(`horizontal alignment ${width}px`, posisiHorizontal);
  for (const [index, rowCheckboxX] of posisiHorizontal.rowCheckboxX.entries()) {
    expect(
      Math.abs(posisiHorizontal.headerCheckboxX - rowCheckboxX),
      `checkbox header dan baris ${index + 1} tidak sejajar horizontal pada ${width}px`,
    ).toBeLessThanOrEqual(1);
  }
  for (const [index, bodyLabelX] of posisiHorizontal.bodyLabelX.entries()) {
    expect(
      Math.abs(posisiHorizontal.headerLabelX - bodyLabelX),
      `label Customer header dan nama baris ${index + 1} tidak sejajar horizontal pada ${width}px`,
    ).toBeLessThanOrEqual(1);
  }
  for (const nama of NAMA_CUSTOMER_DUA_BARIS) {
    const cellText = page
      .locator("tbody tr:not(:has(td[colspan]))")
      .filter({ hasText: nama })
      .first()
      .locator("td")
      .first()
      .locator("span.line-clamp-2");
    await expect(cellText, `${nama} tidak tampil di pinned Customer ${width}px`).toHaveText(nama);
    const tampilan = await cellText.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const garis = [...range.getClientRects()]
        .filter((rect) => rect.width > 0)
        .map((rect) => Math.round(rect.top));
      return {
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        lines: new Set(garis).size,
        rowHeight: Math.round(el.closest("tr")!.getBoundingClientRect().height),
      };
    });
    expect(tampilan.clientWidth, `${nama} tidak punya ruang teks pada ${width}px`).toBeGreaterThan(0);
    expect(tampilan.scrollWidth, `${nama} terpotong horizontal pada ${width}px`).toBeLessThanOrEqual(
      tampilan.clientWidth + 1,
    );
    expect(tampilan.scrollHeight, `${nama} terpotong vertikal pada ${width}px`).toBeLessThanOrEqual(
      tampilan.clientHeight + 1,
    );
    expect(tampilan.lines, `${nama} tidak terbaca dalam maksimal dua baris pada ${width}px`).toBeLessThanOrEqual(2);
    expect(tampilan.lines, `${nama} tidak dirender pada ${width}px`).toBeGreaterThan(0);
    if (tampilan.lines === 1) {
      expect(tampilan.rowHeight, `baris satu baris melebihi 44px pada ${width}px`).toBeLessThanOrEqual(44);
    }
  }
  const tinggiBarisSatuLine = tinggiBaris.filter((row) => row.lines === 1).map((row) => row.height);
  const tinggiBarisDuaLine = tinggiBaris.filter((row) => row.lines === 2).map((row) => row.height);
  expect(tinggiBarisSatuLine.length, `tidak ada baris satu baris yang diukur pada ${width}px`).toBeGreaterThan(0);
  expect(tinggiBarisDuaLine.length, `tidak ada baris dua baris yang diukur pada ${width}px`).toBeGreaterThan(0);
  expect(new Set(tinggiBarisSatuLine).size, `baris satu baris tidak konsisten pada ${width}px`).toBeLessThanOrEqual(1);
  expect(new Set(tinggiBarisDuaLine).size, `baris dua baris tidak konsisten pada ${width}px`).toBeLessThanOrEqual(1);
  expect(tinggiBarisDuaLine[0], `baris dua baris tidak bertambah tinggi pada ${width}px`).toBeGreaterThan(
    tinggiBarisSatuLine[0],
  );
  await expect(
    page.getByTestId("detail-struk-scroll-fade"),
    `fade scroll sisi kanan tidak terlihat pada ${width}px`,
  ).toBeVisible();
  await region.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const firstRow = document.querySelector("tbody tr:not(:has(td[colspan]))");
    if (firstRow) window.scrollBy(0, firstRow.getBoundingClientRect().top - 100);
  });
  const headerSticky = page.locator("thead th").first();
  const rowSticky = page.locator("tbody tr:not(:has(td[colspan]))").first();
  const beforeScroll = await Promise.all([headerSticky.boundingBox(), rowSticky.boundingBox()]);
  expect(beforeScroll[0], `header tidak punya kotak sebelum scroll pada ${width}px`).not.toBeNull();
  expect(beforeScroll[1], `baris tidak punya kotak sebelum scroll pada ${width}px`).not.toBeNull();
  const scrollMetrics = await region.evaluate((el) => ({
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }));
  expect(scrollMetrics.scrollHeight, `tabel tidak bisa scroll vertikal pada ${width}px`).toBeGreaterThan(
    scrollMetrics.clientHeight,
  );
  await page.screenshot({ path: `test-results/customer-column-full-${width}.png` });
  await region.screenshot({ path: `test-results/customer-column-table-${width}.png` });
  await region.evaluate((el) => { el.scrollTop = 150; });
  await expect.poll(() => region.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const afterScroll = await Promise.all([headerSticky.boundingBox(), rowSticky.boundingBox()]);
  expect(afterScroll[0], `header hilang setelah scroll pada ${width}px`).not.toBeNull();
  expect(afterScroll[1], `baris hilang setelah scroll pada ${width}px`).not.toBeNull();
  expect(Math.abs(afterScroll[0]!.y - beforeScroll[0]!.y), `header y berubah pada ${width}px`).toBeLessThanOrEqual(1);
  expect(Math.abs(afterScroll[1]!.y - beforeScroll[1]!.y), `body row tidak ikut scroll pada ${width}px`).toBeGreaterThan(50);
  await page.screenshot({ path: `test-results/customer-column-${width}.png` });
  await region.screenshot({ path: `test-results/locked-header-${width}.png` });
  await region.evaluate((el) => { el.scrollTop = 0; });
  const sebelum = await customer.boundingBox();
  expect(sebelum, "sel Customer tidak punya kotak sebelum digeser").not.toBeNull();

  await region.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect
    .poll(() => region.evaluate((el) => el.scrollLeft), {
      message: `wrapper tidak benar-benar bergeser pada lebar ${width}px`,
    })
    .toBeGreaterThan(0);
  const sesudah = await customer.boundingBox();
  expect(sesudah, "sel Customer tidak punya kotak setelah digeser").not.toBeNull();
  expect(
    Math.abs(sesudah!.x - sebelum!.x),
    `posisi Customer berubah setelah wrapper digeser pada lebar ${width}px`,
  ).toBeLessThanOrEqual(1);

  /* Pakai input sentuh Chromium sungguhan: swipe ke kiri harus menggulir
     wrapper tanpa membuka drawer. Lalu satu tap biasa harus membukanya. */
  await region.evaluate((el) => {
    el.scrollLeft = 0;
  });
  await baris.scrollIntoViewIfNeeded();
  const regionBox = await region.boundingBox();
  const barisBox = await baris.boundingBox();
  expect(regionBox, "wrapper tidak punya kotak untuk swipe").not.toBeNull();
  expect(barisBox, "baris tidak punya kotak untuk swipe").not.toBeNull();
  const x = Math.min(regionBox!.x + regionBox!.width - 20, regionBox!.x + 260);
  const y = barisBox!.y + barisBox!.height / 2;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x, y }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ id: 1, x: x - 100, y }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  await expect
    .poll(() => region.evaluate((el) => el.scrollLeft), {
      message: `swipe tidak menggulir wrapper pada lebar ${width}px`,
    })
    .toBeGreaterThan(0);
  await expect(page.getByRole("dialog"), "swipe membuka drawer secara tidak sengaja").toHaveCount(0);

  /* The drag guard must let a checkbox tap through even after a swipe: it is
     a real row action, not a tap on the row surface. */
  const pilihStruk = baris.getByRole("checkbox");
  const kotakPilih = await pilihStruk.locator("..").boundingBox();
  expect(kotakPilih, "checkbox tidak punya kotak untuk tap sentuh").not.toBeNull();
  await page.touchscreen.tap(
    kotakPilih!.x + kotakPilih!.width / 2,
    kotakPilih!.y + kotakPilih!.height / 2,
  );
  await expect(page.getByRole("dialog"), "tap checkbox membuka drawer di layar sentuh").toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cetak ulang 1 struk" })).toBeVisible();

  const customerBox = await customer.boundingBox();
  expect(customerBox, "sel Customer tidak punya kotak untuk tap").not.toBeNull();
  await page.touchscreen.tap(
    customerBox!.x + customerBox!.width / 2,
    customerBox!.y + customerBox!.height / 2,
  );
  await expect(page.getByRole("dialog"), "tap pada baris tidak membuka drawer").toBeVisible();
  const headerNama = page.getByRole("heading", { name: SALE_NAMA_PANJANG });
  await expect(headerNama, "nama customer tidak menjadi judul drawer").toBeVisible();
  const teksNamaHeader = headerNama.locator("span");
  const ukuranNamaHeader = await teksNamaHeader.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(ukuranNamaHeader.clientWidth, "judul customer drawer keluar dari area header").toBeGreaterThan(0);
  if (ukuranNamaHeader.scrollWidth > ukuranNamaHeader.clientWidth + 1) {
    await teksNamaHeader.hover();
    await expect(page.getByRole("tooltip"), "tooltip header tidak menampilkan nama lengkap").toHaveText(
      SALE_NAMA_PANJANG,
    );
  } else {
    await expect(page.getByRole("tooltip")).toHaveCount(0);
  }
  const receiptMeta = page.getByText(/SH-20261006-0043\s*·\s*\d+mm/);
  await expect(receiptMeta, "nomor struk dan lebar kertas tidak tersedia sebagai metadata").toBeVisible();
  const [bobotNama, bobotMetadata] = await Promise.all([
    headerNama.evaluate((el) => Number.parseInt(getComputedStyle(el).fontWeight, 10)),
    receiptMeta.evaluate((el) => Number.parseInt(getComputedStyle(el).fontWeight, 10)),
  ]);
  expect(bobotNama, "nama customer harus lebih tebal daripada metadata struk").toBeGreaterThan(bobotMetadata);
}

/* Tes yang hanya jalan di proyek `mobile` (Pixel 7).

   Dua aturan tampilan yang dijaga di sini berasal dari keputusan desain,
   bukan dari tebakan: `import` dan `menu` butuh lebar — tabel 9 kolom dan
   grid katalog. Di bawah `lg`, keduanya harus memaksa balik ke Dashboard
   alih-alih menampilkan layout yang tidak mungkin dipakai. */

/* Test ignore, bukan test pass — supaya Status hijau di run berikutnya
   tidak disalahartikan sebagai "mobile sudah dijaga". */

test.describe("mobile", () => {
  test("drawer terbuka lewat tombol menu", async ({ page }) => {
    await page.goto("/");

    const buka = page.getByRole("button", { name: "Buka menu" });
    await expect(buka).toBeVisible(); // hanya di mobile
    await buka.click();

    const nav = page.getByRole("navigation", { name: "Navigasi utama" });
    await expect(nav).toBeVisible();
    await expect(page.getByRole("button", { name: "Tutup menu" })).toBeVisible();
  });

  test("importPesanan memaksa balik ke dashboard", async ({ page }) => {
    await page.goto("/impor");

    // `DesktopOnly` (App.tsx:94) redirect ke "/". Kalau form CSV sempat
    // terlihat sekilas, itu justru bug yang jadi alasan komponen itu
    // memakai useState initializer, bukan useEffect.
    await page.waitForURL("**/", { timeout: 10_000 });
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByText("Keranjang kosong")).toHaveCount(0);
  });

  test("sidebar utama tidak merender di layar sempit", async ({ page }) => {
    await page.goto("/");
    // Rail desktop disembunyikan lewat CSS `hidden lg:flex`.
    await expect(page.getByRole("navigation", { name: "Navigasi utama" })).toBeHidden();
  });

  test("halaman kasir tetap bisa dibuka di mobile", async ({ page }) => {
    await page.goto("/kasir");
    await expect(page.getByPlaceholder("Cari menu atau SKU…")).toBeVisible();

    /* Di mobile keranjang jadi sheet, dibuka lewat tombol fixed di
       bawah (kasir.tsx:831).

       Tombol ini sempat TIDAK punya nama aksesibel — isinya cuma
       "0 item" + nominal, jadi screen reader membacanya sebagai
       "tombol, 0 item, Rp 0" dan kasir tidak tahu itu keranjang.
       Sekarang tombolnya membawa `aria-label` yang menyebut fungsinya.

       Selector memakai `getByRole` dengan pola nama, bukan selector
       longgar. Kalau `aria-label` dihapus lagi, test ini gagal —
       bukan lolos diam-diam. */
    await expect(page.getByRole("button", { name: /^Buka keranjang/ })).toBeVisible();
  });

  test("tombol sheet keranjang benar-benar membuka sheet", async ({ page }) => {
    await page.goto("/kasir");
    await page.getByRole("button", { name: /^Buka keranjang/ }).click();

    // Sheet terbuka = muncul heading "Keranjang · …" (kasir.tsx:859).
    await expect(page.getByText(/Keranjang ·/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Tutup keranjang" })).toBeVisible();
  });

  /* Tag area dibaca dari `customers`, bukan dari `sales`. Kalau
     pemetaannya tidak sengaja ikut ke Detail Struk, tabelnya tetap
     benar dan hanya kehilangan satu kolom — persis jenis kesalahan yang
     lolos dari pemeriksaan manual. */
  test("kolom Tag ada, dan menandai struk yang tidak punya area", async ({ page }) => {
    /* Empat struk: satu tag-nya di kolom, tiga hanya di alias, satu tidak
       punya area sama sekali. */
    await pakaiSupabasePalsu(page, {
      sales: [SALE_FIXTURE, ...SALE_TAG_DI_ALIAS, SALE_TANPA_TAG],
      customers: CUSTOMER_TAG_DI_ALIAS,
      customer_aliases: ALIAS_TAG_DI_ALIAS,
    });
    /* Tetap gunakan desktop width untuk pemeriksaan isi tabel penuh; tes
       mobile tersendiri memeriksa tabel yang sama di layar sempit. */
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/penjualan");
    await page.waitForLoadState("networkidle");

    await expect(
      page.getByRole("columnheader", { name: /Tag/ }),
      "kolom Tag tidak ada di header Detail Struk",
    ).toBeVisible();

    /* Yang diperiksa adalah bentuknya, bukan isi tag persis: nama-nama
       fixture sengaja tidak terdaftar di customers supaya tes ini tidak
       bergantung pada isi tabel itu. Yang harus berlaku: struk tanpa
       area ditandai, dan tidak ada sel yang benar-benar kosong. */
    const barisTanpaTag = page
      .locator("tbody tr")
      .filter({ hasText: SALE_TANPA_TAG.customer_name })
      .first();
    await expect(barisTanpaTag, "struk tanpa tag tidak muncul di tabel").toBeVisible();
    await expect(
      barisTanpaTag,
      "struk tanpa area tampil kosong — harus ditandai, supaya tidak terbaca seperti tabel yang gagal dimuat",
    ).toContainText(TANPA_TAG_TAMPIL);

    /* REGRESI (6 Okt 2026): ketiga struk ini tampil tanpa area padahal
       `customers.tag` kosong dan tag-nya `ITS` tersimpan sebagai alias
       `tagalamat:ITS`. Bentuknya berbeda-beda dan semuanya harus
       tertangani:

       - "Anis BTH": nama dan alias biasa tidak memuat kata area
         (`ANIS BRIN` tetap tidak dikenali sebagai area).
       - "Manajemen Bisnis Ayu": ejaan di customers kurang 'e', jadi
         cocok persis gagal; kata "ITS"-nya ada di alias
         `Gedung FKK ITS Lt 2`.
       - "Inayati": tidak ada kata area di nama maupun alias biasa.

       Kalau kolom Tag hanya membaca kolom `customers.tag`, ketiganya
       tampil kosong — dan rekap ongkir per kurir menghitung struk yang
       seharusnya ikut. */
    for (const s of SALE_TAG_DI_ALIAS) {
      const baris = page.locator("tbody tr").filter({ hasText: s.receipt_no }).first();
      await expect(baris, `struk ${s.receipt_no} tidak muncul di tabel`).toBeVisible();
      await expect(
        baris,
        `${s.customer_name} tampil tanpa area — tag-nya tersimpan di alias, bukan di kolom customers.tag`,
      ).toContainText("ITS");
    }
  });

  /* Nama di struk sering cuma dikenal sebagai alias: pelanggan "Anis BTH"
     pernah tertulis "Anish BTH". Alias itu tidak memuat kata area apa pun,
     jadi satu-satunya jalan tag-nya ketemu adalah dengan mengenali alias
     sebagai nama pelanggan yang sama. */
  test("struk yang namanya cuma alias pelanggan tetap dapat tag", async ({ page }) => {
    const struk = {
      ...SALE_FIXTURE,
      id: 4,
      receipt_no: "SH-20261006-0020",
      customer_name: "Anish BTH",
    };
    await pakaiSupabasePalsu(page, {
      sales: [struk],
      customers: CUSTOMER_TAG_DI_ALIAS,
      /* Dua alias untuk "Anis BTH": satu dari data nyata, satu tanpa kata
         area sama sekali — yang terakhir ini yang dulu tampil kosong. */
      customer_aliases: [
        ...ALIAS_TAG_DI_ALIAS,
        { customer_id: 126, alias: "Anish BTH" },
      ],
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/penjualan");
    await page.waitForLoadState("networkidle");

    const baris = page.locator("tbody tr").filter({ hasText: struk.receipt_no }).first();
    await expect(baris, "struk dengan nama alias tidak muncul di tabel").toBeVisible();
    await expect(
      baris,
      `"${struk.customer_name}" tampil tanpa area — namanya hanya dikenal sebagai alias pelanggan "Anis BTH", dan alias itu harus dicocokkan juga`,
    ).toContainText("ITS");
  });

  /* Tag ikut dicari karena area = satu kurir. Kasir lebih sering
     bertanya "semua kiriman Sutorejo" daripada menyebut nama per struk,
     dan tanpa ini dia harus membaca satu per satu baris untuk
     mengumpulkan struk satu kurir. */
  test("pencarian menemukan struk berdasarkan tag area", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await pakaiSupabasePalsu(page, {
      sales: [SALE_FIXTURE, ...SALE_TAG_DI_ALIAS, SALE_TANPA_TAG],
      customers: CUSTOMER_TAG_DI_ALIAS,
      customer_aliases: ALIAS_TAG_DI_ALIAS,
    });
    await page.goto("/penjualan");
    await page.waitForLoadState("networkidle");

    /* Dicari lewat aria-label, bukan placeholder: teks placeholder ikut
       berubah waktu kemampuan pencarian bertambah (nama menu), dan tes ini
       tidak seharusnya gagal hanya karena kalimatnya dirapikan. */
    const cari = page.getByRole("textbox", { name: /cari no struk/i });
    /* Hanya baris data. Tabel juga merender satu baris untuk keadaan
       kosong (selnya `colSpan`), jadi `tbody tr` biasa ikut terhitung
       dan assertion "nol hasil" akan selalu gagal — bukan karena
       pencariannya salah. */
    const baris = page.locator("tbody tr:not(:has(td[colspan]))");

    /* Pencarian lowercase harusnya tetap menemukan tag yang kapital:
       "its" adalah yang diketik, "ITS" yang tersimpan.

       Tiga, bukan empat: `SALE_FIXTURE` memakai customer yang tidak ada
       di `customers`, jadi areanya kosong dan tidak boleh ikut tertangkap
       hanya karena kata "its" muncul di alamat yang lain. */
    await cari.fill("its");
    await expect(baris, "mengetik 'its' tidak menemukan struk berarea ITS").toHaveCount(
      SALE_TAG_DI_ALIAS.length,
    );
    await expect(baris.first()).toContainText("ITS");

    await cari.fill("tagalamat");
    await expect(
      baris,
      "mengetik tag ikut tercocokkan — 'tagalamat' bukan teks yang dicari kasir",
    ).toHaveCount(0);

    /* Area yang tidak ada di data ini harus mengembalikan kosong, bukan
       semua baris — kalau tidak, placeholder "Tidak ada struk yang
       cocok" akan hilang padahal tidak ada yang cocok. */
    await cari.fill("supit");
    await expect(
      baris,
      "mencari area yang tidak ada tidak boleh menampilkan baris lain",
    ).toHaveCount(0);
    /* Scope ke tbody agar assertion tetap spesifik ke empty state tabel. */
    await expect(page.locator("tbody").getByText(/Tidak ada struk yang cocok/)).toBeVisible();
  });

  test("tag di layar sempit ikut tampil, dan ditandai bila tidak ada", async ({ page }) => {
    /* Tabel tunggal tetap membawa tag dan penanda tanpa area di layar sempit. */
    await page.setViewportSize({ width: 390, height: 900 });
    await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE, SALE_TANPA_TAG] });
    await page.goto("/penjualan");
    await page.waitForLoadState("networkidle");

    const barisTanpaTag = page
      .locator("tbody tr")
      .filter({ hasText: SALE_TANPA_TAG.customer_name })
      .first();
    await expect(barisTanpaTag, "struk tanpa tag tidak muncul di tabel").toBeVisible();
    await expect(barisTanpaTag, "tag tidak ikut ke tabel di layar sempit").toContainText(
      TANPA_TAG_TAMPIL,
    );
    await expect(page.getByRole("columnheader", { name: /Tag/ })).toBeVisible();
  });

  test("tabel tetap dapat digeser dan interaksi baris aman di 320px, 390px, dan 768px", async ({ page }) => {
    const sales = [SALE_NAMA_PANJANG, ...NAMA_CUSTOMER_DUA_BARIS].map((customer_name, index) => ({
      ...SALE_FIXTURE,
      id: index + 1,
      receipt_no: `SH-20261006-${String(43 + index).padStart(4, "0")}`,
      customer_name,
    }));
    sales.push(
      ...Array.from({ length: 16 }, (_, index) => ({
        ...SALE_FIXTURE,
        id: index + 10,
        receipt_no: `SH-20261006-${String(50 + index).padStart(4, "0")}`,
        customer_name: `Baris ringkas ${index + 1}`,
      })),
    );
    await pakaiSupabasePalsu(page, {
      sales,
    });

    for (const width of [320, 390, 768]) {
      await pastikanPerilakuTabelResponsif(page, width);
    }
  });

  test("header Detail Struk tetap terkunci saat body scroll di desktop", async ({ page }) => {
    const sales = Array.from({ length: 24 }, (_, index) => ({
      ...SALE_FIXTURE,
      id: index + 1,
      receipt_no: `SH-20261006-${String(80 + index).padStart(4, "0")}`,
      customer_name: `Desktop Scroll ${index + 1}`,
    }));
    await page.setViewportSize({ width: 1280, height: 900 });
    await pakaiSupabasePalsu(page, { sales });
    await page.goto("/penjualan");
    await page.waitForLoadState("networkidle");

    const region = page.getByRole("region", { name: NAMA_REGION_TABEL });
    const header = page.locator("thead th").first();
    const row = page.locator("tbody tr:not(:has(td[colspan]))").first();
    const before = await Promise.all([header.boundingBox(), row.boundingBox()]);
    expect(before[0], "header desktop tidak punya kotak").not.toBeNull();
    expect(before[1], "baris desktop tidak punya kotak").not.toBeNull();
    await region.evaluate((el) => { el.scrollTop = 180; });
    await expect.poll(() => region.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const after = await Promise.all([header.boundingBox(), row.boundingBox()]);
    expect(after[0], "header desktop hilang setelah scroll").not.toBeNull();
    expect(after[1], "baris desktop hilang setelah scroll").not.toBeNull();
    expect(Math.abs(after[0]!.y - before[0]!.y), "header desktop bergeser secara vertikal").toBeLessThanOrEqual(1);
    expect(Math.abs(after[1]!.y - before[1]!.y), "baris desktop tidak ikut scroll").toBeGreaterThan(100);
    await region.screenshot({ path: "test-results/locked-header-desktop.png" });
  });

  test("header Customer mengurutkan saat ditap di mobile dan tablet", async ({ page }) => {
    const sales = [
      { ...SALE_FIXTURE, id: 901, receipt_no: "SH-20261006-0901", customer_name: "Zeta Sort Mobile" },
      { ...SALE_FIXTURE, id: 902, receipt_no: "SH-20261006-0902", customer_name: "Alpha Sort Mobile" },
    ];
    await pakaiSupabasePalsu(page, { sales });

    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/penjualan");
      await page.waitForLoadState("networkidle");

      const region = page.getByRole("region", { name: NAMA_REGION_TABEL });
      const header = page.getByRole("columnheader", { name: "Customer" });
      const tombol = header.getByRole("button", { name: "Customer" });
      const baris = page.locator("tbody tr:not(:has(td[colspan]))");
      await expect(region).toBeVisible();
      await expect(header).toHaveAttribute("aria-sort", "none");
      await expect(baris).toHaveCount(2);

      const tapHeader = async () => {
        await tombol.scrollIntoViewIfNeeded();
        const kotak = await tombol.boundingBox();
        expect(kotak, `tombol sort Customer tidak punya kotak pada ${width}px`).not.toBeNull();
        await page.touchscreen.tap(
          kotak!.x + kotak!.width / 2,
          kotak!.y + kotak!.height / 2,
        );
      };

      await tapHeader();
      await expect(header, `tap Customer tidak mengaktifkan sort pada ${width}px`).toHaveAttribute(
        "aria-sort",
        "ascending",
      );
      const panah = tombol.locator('span[aria-hidden="true"]');
      await expect(panah).toHaveCSS("opacity", "1");
      const [headerBox, panahBox] = await Promise.all([header.boundingBox(), panah.boundingBox()]);
      expect(headerBox, "header sticky tidak punya kotak").not.toBeNull();
      expect(panahBox, "panah sort tidak punya kotak").not.toBeNull();
      expect(panahBox!.x).toBeGreaterThanOrEqual(headerBox!.x - 1);
      expect(panahBox!.x + panahBox!.width).toBeLessThanOrEqual(headerBox!.x + headerBox!.width + 1);
      await expect(baris.nth(0).locator("td").first()).toContainText("Alpha Sort Mobile");
      await expect(baris.nth(1).locator("td").first()).toContainText("Zeta Sort Mobile");

      const xSebelumScroll = headerBox!.x;
      await region.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
      });
      await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      const headerSetelahScroll = await header.boundingBox();
      expect(headerSetelahScroll, "header Customer hilang setelah scroll").not.toBeNull();
      expect(
        Math.abs(headerSetelahScroll!.x - xSebelumScroll),
        `header Customer bergeser pada ${width}px`,
      ).toBeLessThanOrEqual(1);

      await tapHeader();
      await expect(header, `tap header sticky tidak mengubah sort pada ${width}px`).toHaveAttribute(
        "aria-sort",
        "descending",
      );
      await expect(panah).toHaveCSS("opacity", "1");
      await expect(baris.nth(0).locator("td").first()).toContainText("Zeta Sort Mobile");
      await expect(baris.nth(1).locator("td").first()).toContainText("Alpha Sort Mobile");
    }
  });

  test("tooltip nama terpotong tetap membuka teks penuh di layar sempit", async ({ page }) => {
    /* Atribut `title` bawaan browser tidak bisa diuji seperti ini: ia
       tidak pernah masuk ke DOM, muncul setelah jeda, dan posisinya
       dikendalikan sistem operasi. Tooltip di aplikasi ini elemen
       sungguhan, jadi harus bisa ditemukan dan dibaca. */
    const namaEkstrem = `${SALE_NAMA_PANJANG} Tower Barat Lantai 17 Unit 1702 Jalan Mulyosari Utara Gang Empat Nomor Dua Puluh Satu`;
    await pakaiSupabasePalsu(page, {
      sales: [{ ...SALE_FIXTURE, customer_name: namaEkstrem }],
    });
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/penjualan");
      await page.waitForLoadState("networkidle");

      const region = page.getByRole("region", { name: NAMA_REGION_TABEL });
      const nama = page.locator("tbody").getByText(namaEkstrem).first();
      await expect(region, `tabel tidak tampil pada lebar ${width}px`).toBeVisible();
      await expect(nama, "nama Customer tidak tampil dalam tabel").toBeVisible();
      await expect(nama, "elemen memakai atribut title, bukan komponen tooltip").not.toHaveAttribute(
        "title",
      );

      const ukuranNama = await nama.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      expect(
        ukuranNama.scrollHeight,
        `nama fixture tidak terpotong vertikal pada lebar ${width}px; tooltip tidak sedang diuji`,
      ).toBeGreaterThan(ukuranNama.clientHeight + 1);

      await nama.hover();
      const tip = page.getByRole("tooltip");
      await expect(tip, "hover tidak memunculkan tooltip teks penuh").toBeVisible();
      await expect(tip).toHaveText(namaEkstrem);

      /* Tooltip portal harus berada di luar wrapper yang memotong tabel. */
      const diDalamWadah = await tip.evaluate((el) => {
        let n: HTMLElement | null = el.parentElement;
        while (n) {
          if (n.tagName === "TABLE" || n.classList.contains("overflow-x-auto")) return true;
          n = n.parentElement;
        }
        return false;
      });
      expect(diDalamWadah, "tooltip dirender di dalam wrapper scroll yang memotong isinya").toBe(false);
    }
  });

  /* Topbar mobile.

     Nama brand di topbar mobile dihapus: tempatnya dipakai tombol kanan
     (tema + Transaksi Baru) dan di 320px barisnya sudah kehabisan ruang.
     Yang tersisa di kiri hanya tombol menu — dan tombol itu harus bulat.
     Flex mengecilkannya jadi 22x40 (elips) selama brand masih ada di
     baris yang sama dan tombol kanan tidak boleh mengecil. */
  test("topbar mobile: tanpa nama brand, tombol menu tetap bulat", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto("/");

    await expect(
      page.locator("header").getByText("Shanti Catering"),
      "nama brand masih tampil di topbar mobile — barisnya kembali kehabisan ruang",
    ).toBeHidden();

    const menu = await page.getByRole("button", { name: "Buka menu" }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, right: r.right };
    });
    expect(
      Math.abs(menu.w - menu.h),
      `tombol menu ${menu.w}x${menu.h} — gepeng, bukan lingkaran`,
    ).toBeLessThanOrEqual(1);
    expect(menu.w, "tombol menu lebih kecil dari 40px — sasaran sentuh sempit").toBeGreaterThanOrEqual(40);
    expect(menu.right, "tombol menu melewati tepi layar").toBeLessThanOrEqual(320);
  });

  /* Pengatur rentang tren sempat turun ke baris kedua di semua lebar
     di bawah 414px: judul desktop + tiga tombol ukuran desktop tidak
     muat sebaris, dan tombolnya pindah baris — persis di layar yang
     paling sering dipakai. */
  test("tombol rentang tren sebaris dengan judulnya di 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await pakaiSupabasePalsu(page, { sales: [SALE_FIXTURE] });
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    /* `getByRole` dengan pola nama, bukan selector CSS longgar: kalau
       judulnya berubah, test ini gagal, bukan diam-diam mengukur elemen
       lain. */
    const judul = page.getByRole("heading", { name: /^Tren / });
    await expect(judul).toBeVisible();

    /* Induk judul = baris header kartu, tempat tombol rentangnya berada. */
    const baris = judul.locator("..");
    const tombol = baris.getByRole("button").first();
    await expect(tombol).toBeVisible();

    const pusat = async (l: typeof judul) => {
      const r = await l.boundingBox();
      if (!r) throw new Error("elemen tidak punya kotak");
      return r.y + r.height / 2;
    };
    expect(
      Math.abs((await pusat(judul)) - (await pusat(tombol))),
      "tombol rentang turun ke baris kedua, tidak sebaris dengan judulnya",
    ).toBeLessThan(4);

    /* Tanda tanya dekoratif (bukan tombol, tidak melakukan apa-apa) tidak
       lagi dipasang di judul ini. */
    await expect(baris.getByText("?", { exact: true })).toHaveCount(0);
  });

  /* Logo di drawer merangkap jalan pulang ke Beranda — di mobile nama
     brand sudah tidak ada di topbar, jadi tidak ada jalan lain selain
     ikon Dashboard di daftar bawah. */
  test("logo di drawer kembali ke Beranda", async ({ page }) => {
    await page.goto("/penjualan");
    await page.getByRole("button", { name: "Buka menu" }).click();

    /* Dua Sidebar ada di DOM (rail desktop + drawer) dan rail desktopnya
       disembunyikan CSS, jadi tombolnya dua. */
    await page.getByRole("button", { name: "Ke Beranda" }).last().click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("button", { name: "Tutup menu" })).toBeHidden();
    /* Jangkar halaman Beranda, BUKAN judul Penjualan.

       Sebelumnya di sini diperiksa heading "Dashboard Penjualan" — judul
       halaman yang baru saja ditinggalkan. URL berubah lebih dulu
       (history push), sedangkan isi halaman diganti React satu-dua frame
       kemudian; jadi assertion-nya kadang lulus karena masih membaca isi
       halaman lama, kadang gagal karena sudah keburu diganti. Tes yang
       menang balapan seperti itu akan muncul sebagai merah sesekali tanpa
       ada yang rusak. KPI Beranda ini khas Beranda dan selalu ada, juga
       saat datanya belum terbaca. */
    await expect(page.getByText("Piutang Belum Lunas")).toBeVisible();
  });

  /* Kartu struk di Beranda dulu memakai bentuk waktu panjang
     ("16 Oktober 2026, 09:49") berdampingan dengan dua pill di baris
     320px. Tiap pill tertekan sampai labelnya pecah dua baris, dan
     tanggalnya bergerigi. Sekarang bentuknya sebaris dengan kartu di
     halaman Struk: nama, total, nomor, lalu waktu ringkas + pill. */
  test("kartu struk Beranda tidak meluber dan pill-nya utuh di 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    /* `paid_amount: 0` = "Belum Lunas", label terpanjang: kalau ada pil
       yang pecah, pil inilah yang pecah. */
    await pakaiSupabasePalsu(page, { sales: [{ ...SALE_FIXTURE, paid_amount: 0 }] });
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const kartu = page.locator("ul.lg\\:hidden li").first();
    await expect(kartu, "kartu struk tidak muncul di Beranda").toBeVisible();

    const { kanan, tampilan } = await kartu.evaluate((el) => ({
      kanan: el.getBoundingClientRect().right,
      tampilan: [...el.querySelectorAll("span")]
        /* Daun saja: pembungkus pill juga membawa teks yang sama dan
           tingginya selalu lebih tinggi dari pill-nya. */
        .filter((a) => a.childElementCount === 0)
        .map((a) => {
          const r = a.getBoundingClientRect();
          return { teks: (a.textContent ?? "").trim(), tinggi: Math.round(r.height) };
        }),
    }));
    expect(kanan, "kartu struk Beranda meluber keluar layar").toBeLessThanOrEqual(321);

    const pillPecah = tampilan.filter((a) => a.teks === "Belum Lunas" && a.tinggi > 22);
    expect(
      pillPecah,
      "pill 'Belum Lunas' pecah dua baris — tinggi baris jadi bergerigi",
    ).toHaveLength(0);
  });
});
