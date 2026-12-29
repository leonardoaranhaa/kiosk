/**
 * View models da UI. O banco usa o schema multi-tenant (stores, numeric em
 * reais, kitchen_status em maiúsculas); a conversão fica em lib/mappers.ts.
 * Na UI, dinheiro é sempre centavos (inteiro) para não ter erro de float.
 */
export type OrderStatus =
  | "awaiting_payment"
  | "pending"
  | "preparing"
  | "ready"
  | "delivered"
  | "cancelled";
export type PaymentMode = "PREPAID" | "POSTPAID";
export type TabStatus = "OPEN" | "AWAITING_PAYMENT" | "PAID" | "CANCELLED";
export type PaymentMethod = "PIX" | "NFC_CARD" | "CASHBACK";
export type DeviceType = "DISPLAY_TOUCH" | "NFC_QR_ONLY";

export interface Store {
  id: string;
  name: string;
  slug: string;
  wifi_ssid: string | null;
  cashback_percentage: number;
  pix_key: string | null;
  payment_mode: PaymentMode;
  is_active: boolean;
}

export interface Product {
  id: string;
  store_id: string;
  category: string;
  category_id?: string | null;
  name: string;
  description: string;
  price_cents: number;
  emoji: string;
  image_url: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface LocalAd {
  id: string;
  store_id: string;
  title: string;
  subtitle: string;
  cta: string;
  emoji: string;
  gradient: string;
  media_url: string;
  display_seconds: number;
  is_active: boolean;
  expires_at: string | null;
  sort_order: number;
}

export interface Customer {
  id: string;
  store_id: string;
  whatsapp: string;
  cpf: string | null;
  name: string | null;
  cashback_balance_cents: number;
  total_orders: number;
}

export interface Tab {
  id: string;
  store_id: string;
  /** UUID do dispositivo (tables_devices.id) quando existe; null no demo. */
  table_device_id: string | null;
  table_number: string;
  customer_id: string | null;
  status: TabStatus;
  subtotal_cents: number;
  cashback_used_cents: number;
  total_cents: number;
  opened_at: string;
  closed_at: string | null;
}

export interface OrderItem {
  id: string;
  store_id: string;
  tab_id: string;
  table_number: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price_cents: number;
  notes: string;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
}

export interface TableDevice {
  id: string;
  store_id: string;
  table_number: string;
  device_name: string;
  device_type: DeviceType;
  nfc_tag_id: string | null;
  is_locked: boolean;
  last_ping_at: string | null;
  last_wifi_ssid: string | null;
  battery_level: number | null;
}
