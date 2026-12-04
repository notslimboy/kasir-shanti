# WhatsApp Order Parser Instructions (AI)

This document is the primary rule set for turning Shanti Catering WhatsApp
orders into cashier CSV. The customer list is not stored here: `customers.csv`
is the structured local snapshot used directly during parsing. Supabase is the
upstream source for customer data maintenance.

> AI handoff: read this document, `_forAI/PARSER_RUNTIME_COMPACT.md`, and
> `_forAI/ORDER_PARSING_GUARDRAILS.md`. For recognizer evaluation use
> `recognizer-kit/fixtures/evaluation-cases.md`.

## Language Rule

- Instructions, reasoning, and review reports are written in English.
- **CSV output stays Indonesian.** Menu names, `note`, `sendNote`, customer
  names, and address wording are copied verbatim from the menu, `customers.csv`,
  and the chat. Never translate a menu item, a kitchen note, or an address.
- Literal output tokens are never translated or reworded: the CSV header,
  `[PERLU REVIEW]`, match-status codes such as `UNIQUE_STRICT_MATCH_AI_CONFIRM`,
  payment values (`Transfer`, `QRIS`, `Tunai`, `Debit`), canonical customer
  names, and output filenames.

## Minimum Prompt

The user only needs to give the full range and the menu:

```text
Pakai instruksi_ai_parser.md.
Cek Chat1.txt dan Chat2.txt dari 25 Jul jam 19:00 sampai 26 Jul jam 12:00.

Menu hari ini:
- Menu A - 35000
- Menu B - 5000 - stok 15

Buat CSV baru dan sort ascending.
```

The agent must not ask the user to run commands. The agent runs the whole
preflight, audit, and QA itself.

## Mandatory Flow

Token-saving principle: **Python filters and structures; the AI audits and
cleans.** The agent must never load `Chat1.txt` or `Chat2.txt` in full into the
model context. Only the local script reads those two raw files.

1. Lock the scope: the user's latest instruction, output mode, target file,
   inclusive start and end timestamps, menu, stock, and screenshot sources when
   requested.
2. Use the existing `customers.csv` directly. Routine parsing must not run a
   Supabase sync or wait for the network. `update_customers_csv.py` runs only as
   separate scheduled maintenance or when the user explicitly asks for a
   customer data refresh.
3. Run `scripts/prepare_order_parse_context.py` to merge, deduplicate, and cut
   `Chat1.txt` + `Chat2.txt` by time.
4. Audit `customer-terdeteksi.csv`, `hasil-parser.csv`, and `review.md`, then
   use the already-trimmed `chat-range.txt` to verify evidence. Read the
   relevant parts first; never go back to the two raw chat exports. Candidate
   files are not final orders.
5. The AI cleans orders, additions, revisions, cancellations, notes, delivery,
   payment, customer, shipping, and limited stock.
6. Run the full QA gate, then emit or write the final CSV.
7. Show the KOT recap (see `## KOT Recap`) after the CSV. The recap is part of
   the deliverable, not an optional courtesy.

## Triple Check (mandatory, three separate passes)

One read-through is not enough. Two real orders have already been dropped by an
agent that believed it had checked: `Bu Ars` / `Murni Arsitektur` (1–2 Dec) and
`Santi BAPKM` (2–3 Dec). Both were in `chat-range.txt`. Neither was in the CSV.
The owner now requires three distinct passes, and each one must actually be run —
"already looked" is not a pass.

**Pass 1 — sender level (mechanical).**

```bash
python3 scripts/cek_cakupan_order.py --bundle <bundle> --csv <final csv>
```

Every sender in `customer-terdeteksi.csv` must have rows in the CSV. Anything
absent must be explained in `<bundle>/keputusan-cakupan.csv`. Do not continue
while it exits non-zero.

**Pass 2 — structure and values (mechanical).** Read the final CSV back:
exactly 9 columns and the required header, groups ascending and consecutive,
one group per customer (no customer with two struks), no duplicate rows, every
`customer` present in `customers.csv`, every `ongkir` equal to that customer's
`default_shipping`, every item an exact menu name, every quantity a positive
number, and no group outside the requested range.

**Pass 3 — item level.** Every menu word a sender writes in `chat-range.txt` must
appear in that customer's rows. Sender-level coverage cannot see this: a customer
can be present with the wrong items. Compare per sender, not per file.

Only when all three pass may the CSV be finalized. State in the report that all
three were run, and what each one returned.

The work bundle lives in `orderan/hasil-parser/<date range>/` and must never
modify a final order CSV. Its main files:

- `chat-range.txt`: all chat evidence inside the range.
- `hasil-parser.csv`: item, qty, note, customer, and shipping candidates.
- `customer-terdeteksi.csv`: one row per sender that has item candidates.
- `review.md`, `menu.csv`, and `run.json`.
- `catatan-susulan.csv` or `stok-terbatas.csv` only when relevant.

## Sources and Scope

- **`Chat1.txt` and `Chat2.txt` are the ORDER GROUP chats, not the store's whole
  inbox.** Many senders appear in one file and the store posts to them as
  `Shanti Catering`; that is what a group export looks like. Customers who order
  by private message are **not** in these files at all — their orders reach the
  parser only through screenshots the user supplies. A sender being absent from
  `Chat1.txt`/`Chat2.txt` is therefore normal and is never, by itself, evidence
  that an order is missing. See `_forAI/ORDER_PARSING_GUARDRAILS.md` §2.
- `Chat1.txt` and `Chat2.txt` must be inspected as one chronology. If either is
  missing, empty, or unreadable, do not finalize.
- Only messages between the inclusive start and end timestamps may enter.
- `Hari Ini`, `Kemarin`, a group title, or a filename is not an order timestamp.
- Sender `Shanti Catering`/`Santi Catering` is the store account. Never treat it
  as a customer or an order; its messages are evidence for menu, stock,
  corrections, and sold-out only.
- Clean export tags such as `gambar tidak disertakan`, but never discard other
  order items in the same message.
- Admin separator messages containing only lines/underscores/equals signs are
  ignored entirely.
- Screenshots/direct text are a source only when the user asks to include them.
  Never pull in another chat that happens to be visible.
- Never invent timestamps. Orders without a valid time are placed after the
  timestamped orders and flagged for review.

## Customer, Address, and Shipping

For parsing, `customers.csv` is the active reference for names, aliases, tags,
and shipping. Supabase is upstream and refreshes that snapshot through separate
maintenance (`update_customers_csv.py`). If `customers.csv` is not enough, a
selective read-only Supabase query is allowed; there is no local SQLite
snapshot in this repo anymore. If sources conflict, never pick silently — use
`[PERLU REVIEW]` or ask the user.

- An address is a unique identity. Match only when the sender name/alias matches
  exactly or a complete address phrase matches `customers.csv` exactly.
- All meaningful location tokens, especially block, alley, street, and house
  number, must agree. Fuzzy matching from one number or one similar word is
  forbidden.
- Forbidden examples: `Pantai Mentari SF 9` must not become `ITS U 9`; `H 18`
  must not become `Villa Royal C4/18`; `Tohir 23` must not become `BPD B/23`;
  `Sutorejo 2/6` must not become `Kalijudan 2/6`.
- **Digits identify the unit and are never negotiable.** `ITS U 180` and
  `ITS U 80` are two different units and two different people. Spelling,
  spacing, punctuation, and case may be normalized; a number may not be
  shortened, extended, or matched loosely. `U 180` may resolve to `ITS U 180`
  because the letters and all numbers agree. `U 180` must never resolve to
  `ITS U 80` — and never to `ITS U 1800`. When the numbers disagree, the
  answer is `[PERLU REVIEW]`, never the closest match.
- `customer-terdeteksi.csv` is safe only at status
  `UNIQUE_STRICT_MATCH_AI_CONFIRM`. Status `UNMATCHED_AI_REVIEW` or
  `AMBIGUOUS_EXACT_AI_REVIEW` must be reviewed, never forced.
- A safe customer is written with the canonical name from `customers.csv`;
  shipping and tag come from that same row. Empty shipping is only for review.
- Never merge two different senders even when their addresses look similar.
- If a registered customer asks for delivery to another address, `customer`
  stays the official profile and the alternative destination goes into
  `sendNote` on every item of that order.

### ITS and Special Cases

- A clear ITS block address is normalized to `ITS <BLOCK> <NUMBER>`;
  separators `/`, `-`, spaces, and the word `Blok` count as equivalent only when
  the letters and all numbers are identical.
- Never invent an ITS block format for a person/department name without a clear
  block+number. Use the official alias or review.
- Official aliases: `Alfita/Alftita` -> `ITS T 71`; `Catur SPKB` -> `ITS W 20`;
  `Gatot` -> `ITS T 29`; `J5 Endah` -> `ITS J 5`; `N11 Tanti` -> `ITS N 11`;
  `Yulfi` -> `ITS T 99`; `X 26 Bu Iis` -> `ITS X 26`.
- `ITS D 19`/`SDMO Teknik`: customer `ITS D 19`; destination `SDMO` goes into
  `sendNote` when mentioned.
- `ITS D 24` is different from `BPD D 24/25`. Choose BPD only when `BPD` or the
  `24/25` range is clearly stated.
- `WPT IX/JJ-37` is Wisper, not ITS.
- `Emi Bumi Marina`: the Teknik Fisika destination uses shipping `5000`; the
  Bumi Marina destination uses `15000`. The destination goes into `sendNote`; if
  unclear, review.

## Item, Quantity, and Consolidation

- `item` must be exactly the Menu Hari Ini name, including capitalization,
  spacing, and package suffixes such as `/ 3` or `/ 20 bj`.
- A package suffix number is the content of one portion, not the quantity.
  `Ayam / 3` ordered twice means item `Ayam / 3`, quantity `2`.
- Menu items with similar spelling but different food must not be merged, e.g.
  `Mendoan` and `Mendol`. An uncertain item becomes
  `[PERLU REVIEW] <raw item>`.
- A clear item without a quantity means `1`. Quantity must be numeric.
- Half portions use the official variant: `varian` = `Separuh`, `quantity` = `1`.
  Never write `quantity 0.5`. The 9-column format has no `varian` column, so a
  half portion cannot be expressed at all — write the full item name and put
  `setengah porsi` in `note`. The app converts the note, reads the `Separuh`
  variant price from its menu, and holds the draft when the menu has no
  `Separuh` variant.

  Reason, do not "simplify" this: the `Separuh` variant has a Rp 10.000 floor
  (`halfVariantPrice`). `quantity 0.5` times the normal price skips that floor,
  so every half portion of an item under Rp 20.000 loses Rp 5.000 silently.
  `Tempe Mendol` 10.000 becomes 5.000 instead of 10.000.
- The `Jumbo` variant is used only when it exists in the menu; if not, write
  `porsi jumbo` in `note`.
- The same item with a different note must become separate rows. If a note
  applies to only part of the quantity, split the quantity into correct rows.
- An identical resend without an addition/revision is not a second order.
- Additions/revisions from the same sender are merged into one order. Sum the
  same items only when the note is the same. Use the timestamp of the last
  accepted order message as the group `chatDate`.
- Cancellations and corrections beat the earlier message.
- Implicit messages such as `ini 2` must be traced to the nearest
  reply/context. If two items are equally possible, review; do not guess.
- Follow-ups such as `tidak pedas`, `kuah banyak`, `paha` attach only to the
  nearest compatible item of the same sender, not to every item.

## Note, Send Note, Payment, and Price

- `note`: per-item kitchen instruction, e.g. `tidak pedas`, `kuah banyak`,
  `paha`, `sambal dipisah`. Never put an address here.
- `sendNote`: destination, courier, pickup, or handover instruction, e.g.
  `diambil`, `GOJEK`, `titip satpam`, or `kirim ke Teknik Fisika`. Repeat it on
  every item of the same order.
- Separate commas inside note/sendNote with semicolons, or use correct CSV
  quoting so columns do not shift.
- `payment` stays empty unless explicitly confirmed for the same order:
  `Transfer`, `QRIS`, or `Tunai`.
- `harga` stays empty for normal menu prices. Fill it only when the customer
  gave a manual/custom price that must be preserved.

## Limited Stock and Menu Additions

- Record requested qty, actual timestamp, customer, confirmation, rejection,
  cancellation, allocated qty, and remainder for every limited item.
- A newly added menu item is available from the official store-announcement
  timestamp. Requests before that time do not enter the queue.
- After the AI resolves identities, revisions, and cancellations, use
  `scripts/allocate_limited_stock.py` for deterministic FIFO.
- Partial allocation is mandatory: `allocated = min(requested, remaining)`.
- Explicit evidence such as `habis`, `tidak kebagian`, or one customer buying
  the remainder beats raw FIFO assumptions. Never output an unfulfilled item.
- Never invent a recipient for leftover stock. Report recipients, rejected
  requests, total allocated, and remaining.

## Write Modes and CSV Format

The required header, in this exact order:

```csv
customer,chatDate,payment,ongkir,item,quantity,harga,note,sendNote
```

- One item = one row. Repeat customer, chatDate, payment, shipping, and sendNote
  on every item of the same order.
- Time format: `dd/mm/yyyy HH.MM.SS` with a four-digit year.
- Sort order groups ascending by the group's last order timestamp; all rows of
  one order must stay consecutive.
- `code block/format saja`: do not create a file.
- `buat CSV baru`: create a new file in `orderan/`; do not touch a similar file.
- `tambahin/append`: keep every old row, add only verified new rows, then sort
  if requested. Record the row count before and after.
- Replace/overwrite only when the user says it explicitly.
- Filenames: `Order-tanggal 4 Jul 2026.csv` or
  `Order-tanggal 3 - 4 Jul 2026.csv`.

## QA Gate Before Finalizing

Do not finalize until every check below passes:

1. Both chats were read in the correct inclusive range; no order outside the
   range, no missed order, no duplicate.
2. Every ordering sender is listed in `customer-terdeteksi.csv`; address, all
   location numbers, official customer, and shipping either match or are clearly
   flagged for review.
3. Every item matches the menu exactly, package suffixes are preserved,
   quantities are numeric, and note/sendNote are attached to the right item or
   order.
4. Additions, revisions, cancellations, resends, and group timestamps are
   correct.
5. Limited-stock allocation never exceeds stock and every decision has evidence.
6. The CSV has exactly 9 columns and can be read with the `csv` module.
7. For appends, no old row disappeared and the row-count increase equals the
   planned addition.
8. The KOT recap exists, its per-item totals equal the final CSV, and its grand
   total equals the sum of every `quantity` in the CSV.

If one conflict is still unresolved, stop writing and use `[PERLU REVIEW]` or
ask the user. A wrong address is worse than holding one order for review.

## KOT Recap (Mandatory Summary)

After the final CSV passes the QA gate, always show a KOT (kitchen order)
recap. It is what the kitchen cooks from, so it must be computed from the final
CSV rows only — never from `hasil-parser.csv`, candidates, or memory.

Format, in Indonesian:

```text
| Menu | Porsi | Order | Harga | Subtotal |
| --- | ---: | ---: | ---: | ---: |
| <item> | <sum quantity> | <number of order groups that contain it> | <menu price> | <porsi x harga> |
| **TOTAL** | <sum porsi> | | | <sum subtotal> |
```

Rules:

- One row per menu item with at least one accepted row. Sort by `Porsi`
  descending; on a tie, keep today's menu order.
- `Porsi` is the sum of `quantity`, not the number of CSV rows.
- `Order` counts distinct order groups (one customer's order is one group), so an
  item ordered twice by the same customer counts once.
- `Harga` is today's menu price. `Subtotal` is `Porsi x Harga`. A row-level
  custom `harga` must not leak into the menu price.
- Add the `TOTAL` row with total porsi and total rupiah.
- Below the table, always state:
  - total ongkir — sum of the `ongkir` of each order group once, not per row;
  - payment split when any order carries a payment value, e.g.
    `Transfer: 2 order, QRIS: 1 order`, otherwise `Payment: belum ada yang
    ditandai`;
  - number of order groups and number of item rows;
  - `Tidak ada pesanan: <menu items with zero porsi>`;
  - held items: every `[PERLU REVIEW]` row, excluded from the recap, with the
    reason it is held.
- Menu items that exist today but are sold out stay in the zero list and are not
  given a porsi.
- **Half portions must be visible in the recap, not absorbed into `Porsi`.**
  The CSV writes a half portion as `quantity 1` plus `note "setengah porsi"`,
  because the 9-column format has no variant column. That means `Porsi` counts
  it as a full portion, and a kitchen reading only that column cooks too much.

  So for every item that has at least one `setengah porsi` row:
  - the `Porsi` cell states both numbers, e.g. `5 (1 setengah porsi)`;
  - below the table, list each half portion on its own line with customer, item,
    and the note as written — `Setengah porsi: Cah Kangkung — Zuhrina Dpsp`;
  - never round a half up to a whole in `TOTAL`, and never drop the note.

  If the menu has no `Separuh` variant for that item, say so in the same block:
  the app will hold the draft instead of guessing a price.
- When the CSV changes (append or correction), recompute the whole recap and
  state the row count before and after. Never adjust a previous recap by hand.
- The recap never replaces the CSV and never modifies a row.

## DATABASE CONTEXT: OFFICIAL CUSTOMERS & ONGKIR

The canonical customer table is **not** stored in this file. It lives in
`customer-table.md` at the repo root, which is gitignored on purpose: it holds
real customer names, home addresses, and shipping fees, and this repository is
public. Never paste that table into a committed file.

- Regenerate it from Supabase together with `customers.csv`:
  `python3 update_customers_csv.py` writes both files.
- `scripts/parser_customer_reference.py` reads `customer-table.md`
  automatically. When the file is missing (fresh clone) it falls back to this
  document, so keep the heading text `## DATABASE CONTEXT: OFFICIAL CUSTOMERS & ONGKIR` unchanged.
- Supabase `customers` is the authority. Never hand-edit the table.
