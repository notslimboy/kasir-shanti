import { describe, expect, it } from "vitest";

import {
  buildKitchenOrderTicket,
  formatQtyDapur,
  labelRentangKot,
  namaBarisKot,
  namaItemKot,
  type KotLine,
} from "./kot";

/* KOT adalah rekap per nama menu untuk satu rentang tanggal — bukan daftar
   struk. Kalau logika ini berubah, dapur akan menerima 30 baris "Nasi Goreng
   2x" alih-alih satu baris "Nasi Goreng 40x". */

const HARI = new Date(2026, 8, 30);

describe("namaItemKot", () => {
  /* Nama ini dipakai struk pelanggan (struk.ts: namaItemStruk), BUKAN KOT.
     Pelanggan yang membayar setengah porsi harus melihat "Separuh" di
     struknya, jadi varian separuh tetap disebut di sini. Baris KOT memakai
     namaBarisKot, yang menggabungkannya ke item induk. */
  const l = (variant: string): KotLine => ({
    name: "Nasi Goreng", variant, qty: 1, price: 20_000,
  });

  it("varian Normal tidak disebut — itu bawaan", () => {
    expect(namaItemKot(l("Normal"))).toBe("Nasi Goreng");
    expect(namaItemKot(l("normal"))).toBe("Nasi Goreng");
    expect(namaItemKot(l(" NORMAL "))).toBe("Nasi Goreng");
    expect(namaItemKot(l(""))).toBe("Nasi Goreng");
  });

  it("varian lain ikut disebut, dapur harus tahu", () => {
    expect(namaItemKot(l("Separuh"))).toBe("Nasi Goreng (Separuh)");
    expect(namaItemKot(l("Paket 5"))).toBe("Nasi Goreng (Paket 5)");
  });
});

describe("namaBarisKot", () => {
  const l = (variant: string): KotLine => ({
    name: "Sayur Sop", variant, qty: 1, price: 20_000,
  });

  it("separuh digabung ke item induk, tidak jadi baris sendiri", () => {
    expect(namaBarisKot(l("Separuh"))).toBe("Sayur Sop");
    expect(namaBarisKot(l("separuh"))).toBe("Sayur Sop");
    expect(namaBarisKot(l("1/2"))).toBe("Sayur Sop");
    expect(namaBarisKot(l("Setengah"))).toBe("Sayur Sop");
  });

  it("varian lain tetap disebut — itu menu yang berbeda", () => {
    expect(namaBarisKot(l("Normal"))).toBe("Sayur Sop");
    expect(namaBarisKot(l("Jumbo"))).toBe("Sayur Sop (Jumbo)");
    expect(namaBarisKot(l("Paket 5"))).toBe("Sayur Sop (Paket 5)");
  });
});

describe("formatQtyDapur", () => {
  it("bulat ditulis polos", () => {
    expect(formatQtyDapur(40)).toBe("40");
    expect(formatQtyDapur(3)).toBe("3");
    expect(formatQtyDapur(0)).toBe("0");
    expect(formatQtyDapur(Number.NaN)).toBe("0");
  });

  it("setengah ditulis pecahan campuran, bukan desimal", () => {
    // Dapur menulis "5 1/2" di kertas, bukan "5,5".
    expect(formatQtyDapur(0.5)).toBe("1/2");
    expect(formatQtyDapur(1.5)).toBe("1 1/2");
    expect(formatQtyDapur(5.5)).toBe("5 1/2");
  });

  it("pecahan selain setengah tetap format Indonesia", () => {
    expect(formatQtyDapur(2.25)).toBe("2,25");
    expect(formatQtyDapur(0.75)).toBe("0,75");
  });
});

describe("labelRentangKot", () => {
  it("satu hari ditulis tanggal penuh", () => {
    expect(labelRentangKot(HARI, HARI)).toBe("30 September 2026");
  });

  it("rentang ditulis singkat, sama seperti app lama", () => {
    const dari = new Date(2026, 8, 1);
    const sampai = new Date(2026, 8, 30);
    expect(labelRentangKot(dari, sampai)).toBe("1 Sep - 30 Sep");
  });
});

describe("buildKitchenOrderTicket: agregasi", () => {
  const struk = [
    { lines: [{ name: "Nasi Goreng", variant: "Normal", qty: 2, price: 20_000 }] },
    { lines: [{ name: "Nasi Goreng", variant: "Normal", qty: 3, price: 20_000 }] },
    { lines: [{ name: "Ayam Goreng BaPut", variant: "Normal", qty: 5, price: 30_000 }] },
  ];

  it("item sama dari struk berbeda digabung jadi satu baris", () => {
    const k = buildKitchenOrderTicket(struk, HARI, HARI);
    const nasi = k.itemTotals.find((i) => i.name === "Nasi Goreng");
    expect(nasi?.quantity).toBe(5);
    expect(nasi?.total).toBe(100_000);
    expect(k.itemTotals).toHaveLength(2);
  });

  it("varian non-separuh berbeda TIDAK digabung", () => {
    const k = buildKitchenOrderTicket(
      [
        { lines: [{ name: "Nasi Goreng", variant: "Normal", qty: 2, price: 20_000 }] },
        { lines: [{ name: "Nasi Goreng", variant: "Jumbo", qty: 3, price: 30_000 }] },
        { lines: [{ name: "Nasi Goreng", variant: "Paket 5", qty: 1, price: 95_000 }] },
      ],
      HARI, HARI,
    );
    expect(k.itemTotals.map((i) => i.name).sort()).toEqual([
      "Nasi Goreng",
      "Nasi Goreng (Jumbo)",
      "Nasi Goreng (Paket 5)",
    ]);
    expect(k.itemCount).toBe(6);
  });

  it("separuh DIGABUNG ke item induk, bukan baris sendiri", () => {
    /* Pemilik: "5 1/2 sayur sop" — lima porsi utuh tambah satu separuh.
       Bukan lima baris "Sayur Sop" dan satu baris "Sayur Sop (Separuh)". */
    const k = buildKitchenOrderTicket(
      [
        { lines: [{ name: "Sayur Sop", variant: "Normal", qty: 5, price: 20_000 }] },
        { lines: [{ name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000 }] },
      ],
      HARI, HARI,
    );
    expect(k.itemTotals).toHaveLength(1);
    expect(k.itemTotals[0].name).toBe("Sayur Sop");
    expect(k.itemTotals[0].quantity).toBe(5.5);
    expect(formatQtyDapur(k.itemTotals[0].quantity)).toBe("5 1/2");
  });

  it("separuh saja = setengah porsi, dicetak 1/2", () => {
    const k = buildKitchenOrderTicket(
      [{ lines: [{ name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000 }] }],
      HARI, HARI,
    );
    expect(k.itemTotals).toHaveLength(1);
    expect(k.itemTotals[0].name).toBe("Sayur Sop");
    expect(k.itemTotals[0].quantity).toBe(0.5);
    expect(formatQtyDapur(k.itemTotals[0].quantity)).toBe("1/2");
  });

  it("TOTAL ITEM menghitung separuh sebagai 0,5, bukan 1", () => {
    const k = buildKitchenOrderTicket(
      [
        { lines: [{ name: "Sayur Sop", variant: "Normal", qty: 5, price: 20_000 }] },
        { lines: [{ name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000 }] },
      ],
      HARI, HARI,
    );
    expect(k.itemCount).toBe(5.5);
    expect(k.itemCount).toBe(k.itemTotals.reduce((a, i) => a + i.quantity, 0));
  });

  it("uang baris separuh tetap harga separuh, tidak ikut dibagi lagi", () => {
    // `total` adalah UANG (hanya pemecah seri di pengurutan): harga separuh
    // 10.000 × qty 1 = 10.000. Porsinya yang 0,5, bukan uangnya.
    const k = buildKitchenOrderTicket(
      [{ lines: [{ name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000 }] }],
      HARI, HARI,
    );
    expect(k.itemTotals[0].total).toBe(10_000);
    expect(k.itemTotals[0].quantity).toBe(0.5);
  });

  it("baris lama qty 0,5 + Separuh tidak dibagi dua kali", () => {
    /* Jalur lama (produk yang namanya sudah "… 1/2") menyimpan qty 0,5
       langsung. Di situ qty-nya sudah angka porsi. */
    const k = buildKitchenOrderTicket(
      [{ lines: [{ name: "Oseng Tahu Tempe 1/2", variant: "Separuh", qty: 0.5, price: 10_000 }] }],
      HARI, HARI,
    );
    expect(k.itemTotals[0].quantity).toBe(0.5);
    expect(k.itemTotals[0].total).toBe(5_000);
  });

  it("diurutkan qty terbesar lebih dulu", () => {
    const k = buildKitchenOrderTicket(struk, HARI, HARI);
    expect(k.itemTotals[0].name).toBe("Ayam Goreng BaPut");
    expect(k.itemTotals[0].quantity).toBe(5);
    expect(k.itemTotals[1].quantity).toBe(5); // seri dipecah total
  });

  it("TOTAL ITEM = jumlah seluruh qty", () => {
    const k = buildKitchenOrderTicket(struk, HARI, HARI);
    expect(k.itemCount).toBe(10);
    expect(k.itemCount).toBe(k.itemTotals.reduce((a, i) => a + i.quantity, 0));
  });

  it("qty 0 dan negatif tidak ikut dihitung", () => {
    const k = buildKitchenOrderTicket(
      [{
        lines: [
          { name: "Kentang Goreng", variant: "Normal", qty: 0, price: 15_000 },
          { name: "Kentang Goreng", variant: "Normal", qty: -3, price: 15_000 },
          { name: "Kentang Goreng", variant: "Normal", qty: 4, price: 15_000 },
        ],
      }],
      HARI, HARI,
    );
    expect(k.itemTotals).toHaveLength(1);
    expect(k.itemCount).toBe(4);
  });
});

describe("buildKitchenOrderTicket: struk yang dihapus", () => {
  /* KOT adalah tiket masak. Kalau struk dibatalkan tapi barangnya masih
     nangkring di KOT, dapur tetap memasak bahan yang tidak ada
     pelanggannya. Itu bahan terbuang, jadi filter ini bukan tampilan —
     ini keselamatan dapur. */
  const dari = (status?: string, qty = 3) => ({
    status,
    lines: [{ name: "Nasi Goreng", variant: "Normal", qty, price: 20_000 }],
  });

  it("struk terhapus tidak masuk KOT sama sekali", () => {
    const k = buildKitchenOrderTicket([dari("terhapus", 3)], HARI, HARI);
    expect(k.itemTotals).toHaveLength(0);
    expect(k.itemCount).toBe(0);
  });

  it("catatan item dari struk terhapus juga hilang", () => {
    const k = buildKitchenOrderTicket(
      [
        {
          status: "terhapus",
          lines: [{ name: "Gulai", variant: "Normal", qty: 2, price: 25_000, note: "level 1" }],
        },
      ],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(0);
  });

  it("struk belum lunas TETAP dimasak", () => {
    // "belum" artinya pelanggan belum bayar, bukan bahwa pesanan dibatalkan.
    // Kalau ikut difilter, dapur berhenti memasak order yang sah.
    const k = buildKitchenOrderTicket([dari("belum", 4)], HARI, HARI);
    expect(k.itemTotals).toHaveLength(1);
    expect(k.itemCount).toBe(4);
  });

  it("struk lunas tetap dimasak", () => {
    const k = buildKitchenOrderTicket([dari("lunas", 2)], HARI, HARI);
    expect(k.itemCount).toBe(2);
  });

  it("struk tanpa status ikut dimasak", () => {
    // Pemanggil yang memang tidak punya kolom status (mis. rekap dari
    // sumber lain) tidak boleh ikut kehilangan pesanannya.
    const k = buildKitchenOrderTicket([dari(undefined, 5)], HARI, HARI);
    expect(k.itemCount).toBe(5);
  });

  it("hanya struk terhapus yang dilewati, sisanya tetap dihitung", () => {
    const k = buildKitchenOrderTicket(
      [dari("lunas", 2), dari("terhapus", 9), dari("belum", 3)],
      HARI, HARI,
    );
    expect(k.itemCount).toBe(5);
  });
});

describe("buildKitchenOrderTicket: catatan item", () => {
  it("catatan digabung per nama + catatan + customer", () => {
    const k = buildKitchenOrderTicket(
      [
        {
          customer: "Anis BTH",
          lines: [{ name: "Nasi Goreng", variant: "Normal", qty: 2, price: 20_000, note: "Sambal pisah" }],
        },
        {
          customer: "Anis BTH",
          lines: [{ name: "Nasi Goreng", variant: "Normal", qty: 3, price: 20_000, note: "Sambal pisah" }],
        },
      ],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(1);
    expect(k.notedItems[0]).toEqual({
      name: "Nasi Goreng",
      note: "Sambal pisah",
      customer: "Anis BTH",
      quantity: 5,
    });
  });

  it("catatan baris separuh ikut dihitung 0,5 porsi", () => {
    const k = buildKitchenOrderTicket(
      [
        {
          customer: "Anis BTH",
          lines: [{ name: "Sayur Sop", variant: "Normal", qty: 2, price: 20_000, note: "kuah banyak" }],
        },
        {
          customer: "Anis BTH",
          lines: [{ name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000, note: "kuah banyak" }],
        },
      ],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(1);
    expect(k.notedItems[0].name).toBe("Sayur Sop");
    expect(k.notedItems[0].quantity).toBe(2.5);
    expect(formatQtyDapur(k.notedItems[0].quantity)).toBe("2 1/2");
  });
  /* Kenapa dipecah per customer: dapur memegang kertas, bukan layar. Satu
     baris "2x Es Campur: tanpa susu" tanpa nama pemiliknya bisa dikirim ke
     alamat mana saja. Yang diuji di sini bukan tampilan, tapi fakta bahwa
     dua orang dengan catatan identik TIDAK pernah jadi satu entri pemilik. */
  it("dua customer dengan item + catatan sama jadi DUA entri pemilik", () => {
    const k = buildKitchenOrderTicket(
      [
        {
          customer: "Bumi Galaxy Permai M3 / 17",
          lines: [{ name: "Es Campur", variant: "Normal", qty: 1, price: 15_000, note: "tanpa susu; tanpa apokat" }],
        },
        {
          customer: "Sutorejo Tengah VI Gg 11 - Anak Bu Edi",
          lines: [{ name: "Es Campur", variant: "Normal", qty: 1, price: 15_000, note: "tanpa susu; tanpa apokat" }],
        },
      ],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(2);
    expect(k.notedItems).toEqual([
      {
        name: "Es Campur",
        note: "tanpa susu; tanpa apokat",
        customer: "Bumi Galaxy Permai M3 / 17",
        quantity: 1,
      },
      {
        name: "Es Campur",
        note: "tanpa susu; tanpa apokat",
        customer: "Sutorejo Tengah VI Gg 11 - Anak Bu Edi",
        quantity: 1,
      },
    ]);
    // Customer berbeda tidak boleh menambah jumlah porsi yang dimasak
    // sebagai satu baris: dua baris 1x tetap 2 porsi.
    expect(k.itemTotals[0].quantity).toBe(2);
  });

  it("customer sama, item + catatan sama, dua struk: tetap SATU baris", () => {
    const k = buildKitchenOrderTicket(
      [
        {
          customer: "Anis BTH",
          lines: [{ name: "Es Campur", variant: "Normal", qty: 1, price: 15_000, note: "tanpa susu" }],
        },
        {
          customer: "Anis BTH",
          lines: [{ name: "Es Campur", variant: "Normal", qty: 2, price: 15_000, note: "tanpa susu" }],
        },
      ],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(1);
    expect(k.notedItems[0].quantity).toBe(3);
    expect(k.notedItems[0].customer).toBe("Anis BTH");
  });

  it("customer kosong / tidak ada tetap satu baris, customer-nya string kosong", () => {
    const k = buildKitchenOrderTicket(
      [
        { lines: [{ name: "Es Campur", variant: "Normal", qty: 1, price: 15_000, note: "tanpa susu" }] },
        { customer: "   ", lines: [{ name: "Es Campur", variant: "Normal", qty: 2, price: 15_000, note: "tanpa susu" }] },
      ],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(1);
    // Bukan "undefined" dan bukan spasi: komponen memakai "" untuk memutuskan
    // tidak mencetak label pemilik tanpa nama.
    expect(k.notedItems[0].customer).toBe("");
    expect(k.notedItems[0].quantity).toBe(3);
  });

  it("urutan catatan: nama, lalu catatan, lalu customer", () => {
    const baris = (customer: string, name: string, note: string, qty: number) => ({
      customer,
      lines: [{ name, variant: "Normal", qty, price: 10_000, note }],
    });
    const k = buildKitchenOrderTicket(
      [
        baris("Zaki", "Soto", "tanpa lombok", 1),
        baris("Anis BTH", "Soto", "tanpa lombok", 1),
        baris("Anis BTH", "Es Campur", "tanpa susu", 1),
        baris("Anis BTH", "Es Campur", "tanpa apokat", 1),
      ],
      HARI, HARI,
    );
    expect(k.notedItems.map((n) => `${n.name}|${n.note}|${n.customer}`)).toEqual([
      "Es Campur|tanpa apokat|Anis BTH",
      "Es Campur|tanpa susu|Anis BTH",
      "Soto|tanpa lombok|Anis BTH",
      "Soto|tanpa lombok|Zaki",
    ]);
  });

  it("catatan berbeda tetap terpisah", () => {
    const k = buildKitchenOrderTicket(
      [{
        lines: [
          { name: "Nasi Goreng", variant: "Normal", qty: 2, price: 20_000, note: "Sambal pisah" },
          { name: "Nasi Goreng", variant: "Normal", qty: 1, price: 20_000, note: "Tanpa sambal" },
        ],
      }],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(2);
  });

  it("item tanpa catatan tidak masuk bagian catatan", () => {
    const k = buildKitchenOrderTicket(
      [{ lines: [{ name: "Kentang Goreng", variant: "Normal", qty: 4, price: 15_000 }] }],
      HARI, HARI,
    );
    expect(k.notedItems).toEqual([]);
    expect(k.itemTotals).toHaveLength(1);
  });

  /* "setengah porsi" itu penanda porsi, bukan perintah dapur: porsinya sudah
     terbaca di baris item ("1/2x Sayur Sop"). Mencetaknya di CATATAN ITEM
     membuat dapur membaca hal yang sama dua kali. */
  it("catatan penanda setengah porsi tidak dicetak", () => {
    const k = buildKitchenOrderTicket(
      [{
        lines: [
          { name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000, note: "setengah porsi" },
        ],
      }],
      HARI, HARI,
    );
    expect(k.notedItems).toEqual([]);
    // Barisnya sendiri tetap ada — yang dibuang cuma catatannya.
    expect(k.itemTotals).toHaveLength(1);
    expect(formatQtyDapur(k.itemTotals[0].quantity)).toBe("1/2");
  });

  it("penanda setengah dibuang, catatan dapur lain pada baris yang sama tetap dicetak", () => {
    const k = buildKitchenOrderTicket(
      [{
        customer: "Zaki",
        lines: [
          { name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000, note: "setengah porsi; kuah banyak" },
        ],
      }],
      HARI, HARI,
    );
    expect(k.notedItems).toHaveLength(1);
    expect(k.notedItems[0].note).toBe("kuah banyak");
    expect(k.notedItems[0].customer).toBe("Zaki");
  });

  it("semua penanda setengah dibuang kalau catatannya cuma penanda itu", () => {
    for (const penanda of ["setengah", "separuh", "1/2", "separuh porsi", "Setengah Porsi"]) {
      const k = buildKitchenOrderTicket(
        [{ lines: [{ name: "Sayur Sop", variant: "Separuh", qty: 1, price: 10_000, note: penanda }] }],
        HARI, HARI,
      );
      expect(k.notedItems, `penanda "${penanda}" harus terbuang`).toEqual([]);
    }
  });

  it("catatan kosong dan spasi diabaikan", () => {
    const k = buildKitchenOrderTicket(
      [{
        lines: [
          { name: "A", variant: "Normal", qty: 1, price: 1_000, note: "" },
          { name: "B", variant: "Normal", qty: 1, price: 1_000, note: "   " },
        ],
      }],
      HARI, HARI,
    );
    expect(k.notedItems).toEqual([]);
  });
});

describe("buildKitchenOrderTicket: rentang kosong", () => {
  it("tidak ada struk = KOT kosong, bukan error", () => {
    const k = buildKitchenOrderTicket([], HARI, HARI);
    expect(k.itemTotals).toEqual([]);
    expect(k.notedItems).toEqual([]);
    expect(k.itemCount).toBe(0);
    expect(k.dateLabel).toBe("30 September 2026");
  });

  it("struk tanpa baris item diabaikan", () => {
    const k = buildKitchenOrderTicket([{}, { lines: [] }], HARI, HARI);
    expect(k.itemCount).toBe(0);
  });

  it("harga tidak pernah ikut ke KOT", () => {
    // Dapur tidak butuh nominal. Kalau ada field total yang bocor ke KOT,
    // test ini yang akan menangkap.
    const k = buildKitchenOrderTicket(
      [{ lines: [{ name: "Nasi Goreng", variant: "Normal", qty: 2, price: 20_000 }] }],
      HARI, HARI,
    );
    const kunci = Object.keys(k);
    expect(kunci.sort()).toEqual(["dateLabel", "itemCount", "itemTotals", "notedItems"]);
  });
});
