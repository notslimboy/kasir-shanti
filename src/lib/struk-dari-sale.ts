import { kurirDariTag } from "@/lib/kurir";
import type { Sale } from "@/lib/sale";
import type { DataStruk, ItemStruk } from "@/lib/struk";

export type OpsiDataStrukDariSale = Partial<
  Pick<DataStruk, "customerName" | "sendNote" | "subtotal" | "shipping" | "total" | "items">
> & {
  tag?: string;
};

/** Build receipt data from one Sale; overrides preserve the drawer's editable preview. */
export function dataStrukDariSale(sale: Sale, opsi: OpsiDataStrukDariSale = {}): DataStruk {
  const items: ItemStruk[] = opsi.items ?? (sale.lines ?? []).map((line) => ({
    name: line.name,
    variant: line.variant,
    qty: Number(line.qty) || 0,
    price: line.price,
    lineTotal: line.price * (Number(line.qty) || 0),
    note: line.note,
  }));
  const subtotal = opsi.subtotal ?? items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const shipping = opsi.shipping ?? sale.ongkir ?? 0;

  return {
    receiptNo: sale.receiptNo,
    payment: sale.payment,
    customerName: opsi.customerName ?? sale.customer,
    chatDate: sale.completedAt,
    queueNo: sale.queueNo ?? null,
    kurir: kurirDariTag(opsi.tag || sale.tag),
    sendNote: opsi.sendNote ?? sale.sendNote ?? "",
    subtotal,
    shipping,
    total: opsi.total ?? Math.max(0, subtotal + shipping),
    usedDeposit: sale.usedDeposit ?? 0,
    items,
  };
}
