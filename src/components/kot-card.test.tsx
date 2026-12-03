// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { KotCard } from "./kot-card";
import type { KotTicket } from "@/lib/kot";

/* Printed CATATAN ITEM: customer comes first, then request. */

afterEach(cleanup);

const tiket = (notedItems: KotTicket["notedItems"]): KotTicket => ({
  dateLabel: "30 September 2026",
  itemTotals: [{ name: "Es Campur", quantity: 2, total: 30_000 }],
  itemCount: 2,
  notedItems,
});

/** Pratinjau ada di dalam Modal yang baru dirender saat dibuka. */
async function bukaPratinjau(ticket: KotTicket) {
  const user = userEvent.setup();
  render(<KotCard ticket={ticket} />);
  await user.click(screen.getByRole("button", { name: /Lihat & cetak KOT/ }));
}

/** Baris catatan adalah satu-satunya div yang diawali "1x " / "2x " di
 *  pratinjau; baris menu memakai format qty di kolom kanan. */
function barisCatatan(): string[] {
  return screen
    .getAllByTestId("kot-note-line")
    .map((el) => el.textContent ?? "")
    .filter((t) => t.includes(": "));
}

describe("KotCard — CATATAN ITEM", () => {
  it("prints each customer before its own request", async () => {
    await bukaPratinjau(
      tiket([
        { name: "Es Campur", note: "tanpa susu; tanpa apokat", customer: "Anis BTH", quantity: 1 },
        {
          name: "Es Campur",
          note: "tanpa susu; tanpa apokat",
          customer: "Bumi Galaxy Permai M3 / 17",
          quantity: 1,
        },
      ]),
    );

    expect(barisCatatan()).toEqual([
      "1x Es Campur: tanpa susu; tanpa apokat",
      "1x Es Campur: tanpa susu; tanpa apokat",
    ]);
    expect(screen.getAllByTestId("kot-customer-line").map((el) => el.textContent)).toEqual([
      "CUSTOMER: Anis BTH",
      "CUSTOMER: Bumi Galaxy Permai M3 / 17",
    ]);
  });

  it("omits customer label cleanly when customer is empty", async () => {
    await bukaPratinjau(
      tiket([{ name: "Es Campur", note: "tanpa susu", customer: "", quantity: 2 }]),
    );

    const baris = barisCatatan();
    expect(baris).toEqual(["2x Es Campur: tanpa susu"]);
    expect(screen.queryByTestId("kot-customer-line")).not.toBeInTheDocument();
    expect(baris[0].trimEnd()).toBe(baris[0]);
  });

  it("keeps long customer names intact and anchored by CUSTOMER", async () => {
    await bukaPratinjau(
      tiket([
        {
          name: "Es Campur",
          note: "tanpa susu",
          customer: "Bumi Galaxy Permai M3 / 17",
          quantity: 1,
        },
      ]),
    );

    const el = screen.getByTestId("kot-customer-line");
    expect(el).toHaveClass("break-words");
    expect(el).not.toHaveClass("truncate");
    expect(el.textContent).toBe("CUSTOMER: Bumi Galaxy Permai M3 / 17");
  });
});
