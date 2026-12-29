import type {
  Customer,
  LocalAd,
  OrderItem,
  OrderStatus,
  Product,
  Store,
  Tab,
  TableDevice,
} from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any -- linhas cruas do Supabase */

export const toCents = (reais: number | string | null | undefined): number =>
  Math.round(Number(reais ?? 0) * 100);

export const toReais = (cents: number): number => Math.round(cents) / 100;

const AD_GRADIENTS = [
  "from-amber-500 via-orange-600 to-red-700",
  "from-emerald-500 via-teal-600 to-cyan-700",
  "from-violet-600 via-purple-700 to-indigo-800",
  "from-sky-500 via-blue-600 to-indigo-700",
  "from-pink-500 via-rose-600 to-red-700",
];

const AD_EMOJIS = ["🍔", "💸", "📣", "⭐", "🎉"];

export function emojiForProduct(name: string, category: string): string {
  const text = `${name} ${category}`.toLowerCase();
  if (text.includes("bacon")) return "🥓";
  if (text.includes("frango")) return "🍗";
  if (text.includes("batata") || text.includes("frita")) return "🍟";
  if (text.includes("calabresa")) return "🍖";
  if (text.includes("refrigerante") || text.includes("coca")) return "🥤";
  if (text.includes("suco")) return "🧃";
  if (text.includes("churros")) return "🍩";
  if (text.includes("açaí") || text.includes("acai")) return "🍨";
  if (text.includes("pizza")) return "🍕";
  if (text.includes("lanche") || text.includes("burger")) return "🍔";
  if (text.includes("bebida")) return "🥤";
  if (text.includes("sobremesa")) return "🍰";
  return "🍽️";
}

export function mapStore(row: any): Store {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    wifi_ssid: row.wifi_ssid ?? null,
    cashback_percentage: Number(row.cashback_percentage ?? 5),
    pix_key: row.pix_key ?? null,
    payment_mode: row.payment_mode === "PREPAID" ? "PREPAID" : "POSTPAID",
    is_active: row.is_active !== false,
  };
}

export function mapProduct(row: any, categoryName: string, index = 0): Product {
  return {
    id: row.id,
    store_id: row.store_id,
    category: categoryName || "Cardápio",
    category_id: row.category_id ?? null,
    name: row.name,
    description: row.description ?? "",
    price_cents: toCents(row.price),
    emoji: emojiForProduct(row.name, categoryName),
    image_url: row.image_url ?? null,
    is_active: row.is_available !== false,
    sort_order: index,
  };
}

export function mapAd(row: any, index = 0): LocalAd {
  return {
    id: row.id,
    store_id: row.store_id,
    title: row.advertiser_name,
    subtitle: "",
    cta: "Toque para pedir",
    emoji: AD_EMOJIS[index % AD_EMOJIS.length],
    gradient: AD_GRADIENTS[index % AD_GRADIENTS.length],
    media_url: row.media_url ?? "",
    display_seconds: Number(row.display_seconds ?? 10) || 10,
    is_active: row.is_active !== false,
    expires_at: row.expires_at ?? null,
    sort_order: index,
  };
}

export function mapCustomer(row: any): Customer {
  return {
    id: row.id,
    store_id: row.store_id,
    whatsapp: row.whatsapp,
    cpf: row.cpf ?? null,
    name: row.name ?? null,
    cashback_balance_cents: toCents(row.cashback_balance),
    total_orders: Number(row.total_orders ?? 0),
  };
}

export function mapTab(row: any, tableNumber = "?"): Tab {
  return {
    id: row.id,
    store_id: row.store_id,
    table_device_id: row.table_id ?? null,
    table_number: tableNumber,
    customer_id: row.customer_id ?? null,
    status: row.status,
    subtotal_cents: toCents(row.subtotal),
    cashback_used_cents: toCents(row.cashback_used),
    total_cents: toCents(row.total),
    opened_at: row.opened_at,
    closed_at: row.closed_at ?? null,
  };
}

const KITCHEN_TO_UI: Record<string, OrderStatus> = {
  AWAITING_PAYMENT: "awaiting_payment",
  PENDING: "pending",
  PREPARING: "preparing",
  READY: "ready",
  DELIVERED: "delivered",
};

export const UI_TO_KITCHEN: Record<OrderStatus, string> = {
  awaiting_payment: "AWAITING_PAYMENT",
  pending: "PENDING",
  preparing: "PREPARING",
  ready: "READY",
  delivered: "DELIVERED",
  cancelled: "PENDING",
};

export function mapOrderItem(row: any, tableNumber = "?"): OrderItem {
  return {
    id: row.id,
    store_id: row.store_id,
    tab_id: row.tab_id,
    table_number: tableNumber,
    product_id: row.product_id ?? null,
    product_name: row.product_name,
    quantity: Number(row.quantity ?? 1),
    unit_price_cents: toCents(row.unit_price),
    notes: row.notes ?? "",
    status: KITCHEN_TO_UI[row.kitchen_status] ?? "pending",
    created_at: row.created_at,
    updated_at: row.created_at,
  };
}

export function mapDevice(row: any): TableDevice {
  return {
    id: row.id,
    store_id: row.store_id,
    table_number: row.table_number,
    device_name: `Mesa ${row.table_number} · ${row.device_type === "NFC_QR_ONLY" ? "Cavalete NFC" : "Display touch"}`,
    device_type: row.device_type,
    nfc_tag_id: row.nfc_tag_id ?? null,
    is_locked: Boolean(row.is_locked),
    last_ping_at: row.last_ping_at ?? null,
    last_wifi_ssid: row.last_wifi_ssid ?? null,
    battery_level: row.battery_level ?? null,
  };
}
