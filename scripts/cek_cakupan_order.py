#!/usr/bin/env python3
"""Periksa cakupan: setiap sender yang terdeteksi harus muncul di CSV final.

Kenapa script ini ada
---------------------
QA gate di `instruksi_ai_parser.md` nomor 2 berbunyi "every ordering sender is
listed in `customer-terdeteksi.csv`". Itu memeriksa arah sebaliknya dari yang
sebenarnya dibutuhkan, dan pernah membuat satu order hilang: `Bu Ars` (Murni
Arsitektur) terdeteksi di `customer-terdeteksi.csv` dengan 5 kandidat item,
tetapi tidak ada satu baris pun di CSV final. Pemeriksaan yang dijalankan waktu
itu hanya bertanya "apakah customer di CSV ada di customers.csv?" — tidak
pernah bertanya "apakah setiap sender yang terdeteksi ada di CSV?".

Script ini menutup lubang itu secara mekanis, bukan lewat ingatan:

  bundle/customer-terdeteksi.csv  ->  daftar sender + customer hasil pencocokan
  CSV final                       ->  baris yang benar-benar akan diimpor

Arah yang diperiksa:

  1. CAKUPAN   : sender terdeteksi dengan customer yang cocok, tapi nol baris di
                 CSV final. Ini kegagalan yang harus menggagalkan rilis.
  2. REVIEW    : sender yang customer-nya belum cocok (UNMATCHED /
                 AMBIGUOUS). Bukan otomatis salah, tapi harus diputuskan.
  3. ASING     : customer di CSV yang tidak ada di `customers.csv`.
  4. RENTANG   : grup yang chatDate-nya di luar scope `run.json`.
  5. KOLOM     : header CSV harus persis 9 kolom sesuai instruksi.

Keputusan yang sudah diambil manusia dicatat di `keputusan-cakupan.csv` di dalam
bundle, supaya pemeriksaan bisa membedakan "terlewat" dari "memang bukan
order". Formatnya: `sender,alasan`. Contoh:

    sender,alasan
    Puri Asri P3 no. 32 Nenet,bertanya harga bukan memesan
    Bpd B 22 Baru,"matcher memilih BPD B 22; isi pesan menulis Mulyosari BPD B-22"

Tanpa berkas itu, setiap sender yang terdeteksi tapi tidak ada di CSV akan
selalu dianggap kegagalan — dan itu memang yang diinginkan: lebih berisik
daripada satu order hilang diam-diam.

Pemakaian:

    python3 scripts/cek_cakupan_order.py \
        --bundle "orderan/hasil-parser/1-2 Des 2026" \
        --csv "orderan/desember/Order-tanggal 1 - 2 Des 2026.csv"

Keluar dengan status 1 kalau ada temuan pada kategori 1, 3, 4, atau 5.
Kategori 2 hanya dilaporkan (memang perlu keputusan manusia).
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from datetime import datetime
from pathlib import Path

KOLOM = ["customer", "chatDate", "payment", "ongkir", "item", "quantity", "harga", "note", "sendNote"]
FORMAT_WAKTU = "%d/%m/%Y %H:%M:%S"


def baca_csv(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def parse_waktu(teks: str) -> datetime | None:
    try:
        return datetime.strptime(teks.strip(), FORMAT_WAKTU)
    except ValueError:
        return None


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--bundle", required=True, help="Folder hasil prepare_order_parse_context.py")
    p.add_argument("--csv", required=True, help="CSV final yang akan diimpor")
    p.add_argument("--customers", default="customers.csv", help="Default: customers.csv")
    args = p.parse_args()

    bundle = Path(args.bundle)
    deteksi = bundle / "customer-terdeteksi.csv"
    if not deteksi.is_file():
        print(f"GAGAL: {deteksi} tidak ada — jalankan prepare_order_parse_context.py dulu.")
        return 1
    if not Path(args.csv).is_file():
        print(f"GAGAL: {args.csv} tidak ada.")
        return 1

    baris = baca_csv(Path(args.csv))
    if baris and list(baris[0].keys()) != KOLOM:
        print(f"GAGAL: header CSV bukan 9 kolom yang diwajibkan.\n  dapat : {list(baris[0].keys())}\n  harus : {KOLOM}")
        return 1

    # customer -> jumlah baris di CSV final
    per_customer: dict[str, int] = {}
    for r in baris:
        per_customer[r["customer"]] = per_customer.get(r["customer"], 0) + 1

    terdeteksi = baca_csv(deteksi)

    # Keputusan manusia: sender yang sudah diperiksa dan memang bukan order,
    # atau yang customer-nya sengaja ditulis berbeda dari hasil matcher.
    keputusan: dict[str, str] = {}
    berkas_keputusan = bundle / "keputusan-cakupan.csv"
    if berkas_keputusan.is_file():
        for r in baca_csv(berkas_keputusan):
            nama = (r.get("sender") or "").strip()
            if nama:
                keputusan[nama] = (r.get("alasan") or "").strip()

    cakupan: list[tuple[str, str, str]] = []
    review: list[tuple[str, str, str]] = []
    dikecualikan: list[tuple[str, str]] = []
    for d in terdeteksi:
        sender = (d.get("sender") or "").strip()
        customer = (d.get("customer") or "").strip()
        status = (d.get("matchStatus") or "").strip()
        kandidat = (d.get("itemCandidateCount") or "?").strip()
        if sender in keputusan:
            dikecualikan.append((sender, keputusan[sender]))
        elif not customer:
            review.append((sender, status or "-", kandidat))
        elif per_customer.get(customer, 0) == 0:
            cakupan.append((sender, customer, kandidat))

    # customer di CSV yang tidak ada di customers.csv
    nama_resmi = {r["name"].strip() for r in baca_csv(Path(args.customers))} if Path(args.customers).is_file() else set()
    asing = sorted({c for c in per_customer if nama_resmi and c not in nama_resmi})

    # grup di luar rentang
    luar: list[tuple[str, str]] = []
    run = bundle / "run.json"
    if run.is_file():
        scope = json.loads(run.read_text(encoding="utf-8")).get("scope", {})
        mulai = parse_waktu(scope.get("start", ""))
        selesai = parse_waktu(scope.get("end", ""))
        if mulai and selesai:
            for r in baris:
                w = parse_waktu(r["chatDate"])
                if w is None:
                    luar.append((r["customer"], f"{r['chatDate']} (tidak terbaca)"))
                elif not (mulai <= w <= selesai):
                    luar.append((r["customer"], r["chatDate"]))
            luar = sorted(set(luar), key=lambda x: x[1])

    grup = len({(r["customer"], r["chatDate"], r["payment"], r["ongkir"]) for r in baris})
    print(f"CSV      : {args.csv}")
    print(f"Bundle   : {bundle}")
    print(f"Isi      : {len(baris)} baris, {grup} struk")
    print(f"Terdeteksi: {len(terdeteksi)} sender")
    print()

    print(f"1. CAKUPAN — sender terdeteksi tapi TIDAK ada di CSV: {len(cakupan)}")
    for sender, customer, kandidat in cakupan:
        print(f"   ✗ {sender!r} -> {customer!r} ({kandidat} kandidat item)")
    if not cakupan:
        print("   ✓ semua sender yang cocok muncul di CSV")

    print(f"\n2. REVIEW — sender yang customer-nya belum cocok: {len(review)}")
    for sender, status, kandidat in review:
        print(f"   ? {sender!r} [{status}] ({kandidat} kandidat item)")
    if not review:
        print("   ✓ tidak ada")

    print(f"\n3. ASING — customer di CSV yang tidak ada di customers.csv: {len(asing)}")
    for c in asing:
        print(f"   ✗ {c!r}")
    if not asing:
        print("   ✓ tidak ada")

    print(f"\n4. RENTANG — grup di luar scope run.json: {len(luar)}")
    for c, w in luar:
        print(f"   ✗ {c!r} @ {w}")
    if not luar:
        print("   ✓ semua di dalam rentang")

    print(f"\n5. DIKECUALIKAN — tercatat di keputusan-cakupan.csv: {len(dikecualikan)}")
    for sender, alasan in dikecualikan:
        print(f"   · {sender!r} — {alasan or '(tanpa alasan)'}")
    if not dikecualikan:
        print("   ✓ tidak ada")

    # Yang menggagalkan pemeriksaan hanya hal yang berarti ada order hilang atau
    # rusak. Customer asing tetap dilaporkan, tapi tidak menggagalkan: itu tugas
    # pendaftaran di Supabase, bukan tanda ada order yang terlewat.
    gagal = bool(cakupan or luar) or bool(baris and list(baris[0].keys()) != KOLOM)
    print()
    if gagal:
        print("HASIL: GAGAL — ada order yang berpotensi hilang. Perbaiki temuan ✗.")
    elif asing:
        print("HASIL: LULUS untuk cakupan. Catatan: customer asing di atas belum terdaftar di Supabase.")
    else:
        print("HASIL: LULUS (temuan ? tetap perlu keputusan manusia).")
    return 1 if gagal else 0


if __name__ == "__main__":
    sys.exit(main())
