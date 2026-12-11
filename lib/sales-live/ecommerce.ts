import "server-only";
import { prisma } from "@/lib/prisma";
import { cached } from "@/lib/cache";
import { addDays, brClock, brDay, brWallTime } from "@/lib/br-time";
import { buildOrders, dayKpis, type LiveSnapshot, type SaleItem } from "@/lib/sales-live/feed";

/**
 * Aba Ecommerce do /vendas/ao-vivo: pedidos da loja online que o site manda ao CRM (order.upsert, guardados em
 * CommerceSyncRecord). Só conta venda paga (pagamento aprovado e pedido não cancelado), no dia em que o pedido foi
 * feito (Brasília). A "loja" do ranking é a forma de entrega: retirada em cada loja física ou entrega pelos Correios.
 */

type Row = { customerSourceId: string | null; payload: Record<string, unknown> };

const DELIVERY = "entrega";
const PICKUP_PREFIX = "retirada:";

const object = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const paymentLabel = (order: Record<string, unknown>) => {
  if (order.paymentMethod === "pix") return "Pix";
  if (order.paymentMethod === "boleto") return "Boleto";
  const installments = Number(order.installments || 1);
  return installments > 1 ? `Cartão de crédito ${installments}x` : "Cartão de crédito à vista";
};

const storeOf = (order: Record<string, unknown>) => {
  if (order.deliveryMethod !== "boutique") return DELIVERY;
  const label = String(object(object(order.address).pickupStore).label ?? "").trim();
  return `${PICKUP_PREFIX}${label || "Loja escolhida"}`;
};

const storeLabel = (store: string) => (store.startsWith(PICKUP_PREFIX) ? `Retirada · ${store.slice(PICKUP_PREFIX.length)}` : "Entrega pelos Correios");

async function loadEcommerceSnapshot(from: string, to: string): Promise<LiveSnapshot> {
  const start = brWallTime(from, "00:00");
  const end = brWallTime(addDays(to, 1), "00:00");
  if (!start || !end) throw new Error("Período inválido.");
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT "customerSourceId", "payload"
      FROM "CommerceSyncRecord"
     WHERE "recordType" = 'order'
       AND "payload"->>'paymentStatus' = 'paid'
       AND COALESCE("payload"->>'status', '') <> 'canceled'
       AND (CASE WHEN "payload"->>'createdAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN ("payload"->>'createdAt')::timestamptz END) >= ${start}
       AND (CASE WHEN "payload"->>'createdAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN ("payload"->>'createdAt')::timestamptz END) < ${end}
  `;

  const customerIds = [...new Set(rows.map((row) => (row.customerSourceId ?? "").replace(/^ecommerce:/, "")).filter(Boolean))];
  const contacts = customerIds.length
    ? await prisma.contact.findMany({ where: { ecommerceCustomerId: { in: customerIds } }, select: { ecommerceCustomerId: true, name: true } })
    : [];
  const nameOf = new Map(contacts.map((contact) => [contact.ecommerceCustomerId, contact.name]));

  const items: SaleItem[] = rows.flatMap((row) => {
    const order = object(row.payload);
    const id = String(order.id ?? "");
    const createdAt = new Date(String(order.createdAt ?? ""));
    if (!id || Number.isNaN(createdAt.getTime())) return [];
    const clock = brClock(createdAt);
    const base = {
      store: storeOf(order),
      order: id.slice(0, 8).toUpperCase(),
      time: `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}:${String(clock.second).padStart(2, "0")}`,
      date: brDay(createdAt),
      seller: null,
      customer: nameOf.get((row.customerSourceId ?? "").replace(/^ecommerce:/, "")) ?? null,
      payment: paymentLabel(order),
      orderTotal: Number.isFinite(Number(order.total)) ? Number(order.total) : null,
    };
    const lines = Array.isArray(order.items) ? order.items.map(object) : [];
    if (!lines.length) return [{ ...base, id: `${id}:0`, brand: null, description: null, category: "Loja online", quantity: 1, amount: Number(order.total) || 0 }];
    return lines.map((line, index) => {
      const product = object(line.product);
      const quantity = Math.max(1, Number(line.quantity) || 1);
      const options = Object.values(object(product.selectedOptions)).filter((value) => typeof value === "string" && value.trim()).join(", ");
      return {
        ...base,
        id: `${id}:${index}`,
        brand: String(product.name ?? "").trim() || null,
        description: options || null,
        category: String(product.category ?? "").trim() || null,
        quantity,
        amount: (Number(line.unitPrice) || 0) * quantity,
      };
    });
  });

  const orders = buildOrders(items, from, { storeLabel });
  const stores = [...new Map(orders.map((order) => [order.store, { store: order.store, storeLabel: order.storeLabel }])).values()].sort((a, b) => a.storeLabel.localeCompare(b.storeLabel, "pt-BR"));
  return { day: from, from, to, updatedAt: new Date().toISOString(), seq: 0, orders, returns: [], kpis: dayKpis(orders, []), stores };
}

/** Período que inclui hoje vale 10 s no Redis (a tela consulta a cada 15 s); período fechado, 5 min. */
export function ecommerceSnapshot(from: string, to: string): Promise<LiveSnapshot> {
  return cached(`vendas:periodo:ecommerce:${from}:${to}`, to >= brDay() ? 10 : 300, () => loadEcommerceSnapshot(from, to));
}
