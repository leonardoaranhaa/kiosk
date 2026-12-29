import type { LocalAd, OrderItem, Product, Tab, TableDevice } from "./types";

export const DEMO_STORE = "trailer-do-ze";

export const mockProducts: Product[] = [
  { id: "p1", store_id: DEMO_STORE, category: "Lanches", name: "X-Burger da Praça", description: "Blend 160g, queijo prato, alface, tomate e maionese da casa", price_cents: 2490, image_url: "/produtos/x-burger.jpg", emoji: "🍔", is_active: true, sort_order: 1 },
  { id: "p2", store_id: DEMO_STORE, category: "Lanches", name: "X-Bacon Duplo", description: "Dois blends, bacon crocante, cheddar e cebola caramelizada", price_cents: 3290, image_url: "/produtos/x-bacon.jpg", emoji: "🥓", is_active: true, sort_order: 2 },
  { id: "p3", store_id: DEMO_STORE, category: "Lanches", name: "Frango Crocante", description: "Filé empanado, queijo, alface e molho de alho", price_cents: 2690, image_url: "/produtos/frango-crocante.jpg", emoji: "🍗", is_active: true, sort_order: 3 },
  { id: "p4", store_id: DEMO_STORE, category: "Porções", name: "Batata Frita G", description: "Porção grande com cheddar e bacon", price_cents: 2190, image_url: "/produtos/batata-frita.jpg", emoji: "🍟", is_active: true, sort_order: 4 },
  { id: "p5", store_id: DEMO_STORE, category: "Porções", name: "Calabresa Acebolada", description: "Calabresa fatiada, cebola e farofa", price_cents: 2890, image_url: "/produtos/calabresa.jpg", emoji: "🍖", is_active: true, sort_order: 5 },
  { id: "p6", store_id: DEMO_STORE, category: "Bebidas", name: "Refrigerante Lata", description: "Coca, Guaraná ou Sprite — 350ml gelado", price_cents: 700, image_url: "/produtos/refrigerante.jpg", emoji: "🥤", is_active: true, sort_order: 6 },
  { id: "p7", store_id: DEMO_STORE, category: "Bebidas", name: "Suco Natural 500ml", description: "Laranja, maracujá ou abacaxi com hortelã", price_cents: 1200, image_url: "/produtos/suco.jpg", emoji: "🧃", is_active: true, sort_order: 7 },
  { id: "p8", store_id: DEMO_STORE, category: "Sobremesas", name: "Churros com Doce de Leite", description: "Recheado na hora, açúcar e canela", price_cents: 1400, image_url: "/produtos/churros.jpg", emoji: "🍩", is_active: true, sort_order: 8 },
  { id: "p9", store_id: DEMO_STORE, category: "Sobremesas", name: "Açaí 500ml", description: "Com banana, granola e leite ninho", price_cents: 1990, image_url: "/produtos/acai.jpg", emoji: "🍨", is_active: true, sort_order: 9 },
];

export const mockAds: LocalAd[] = [
  {
    id: "ad1",
    store_id: DEMO_STORE,
    title: "Combo da Praça: X-Burger + Fritas + Refri",
    subtitle: "Hoje por apenas R$ 39,90 — peça aqui na mesa",
    cta: "Toque para pedir",
    emoji: "🍔",
    gradient: "from-amber-500 via-orange-600 to-red-700",
    media_url: "",
    display_seconds: 8,
    expires_at: null,
    is_active: true,
    sort_order: 1,
  },
  {
    id: "ad2",
    store_id: DEMO_STORE,
    title: "Cashback de 5% em toda comanda",
    subtitle: "Identifique-se com seu WhatsApp e acumule saldo",
    cta: "Toque para começar",
    emoji: "💸",
    gradient: "from-emerald-500 via-teal-600 to-cyan-700",
    media_url: "",
    display_seconds: 8,
    expires_at: null,
    is_active: true,
    sort_order: 2,
  },
  {
    id: "ad3",
    store_id: DEMO_STORE,
    title: "Anuncie aqui: seu negócio na mesa do cliente",
    subtitle: "Espaço publicitário local — fale com o dono do trailer",
    cta: "Toque para pedir",
    emoji: "📣",
    gradient: "from-violet-600 via-purple-700 to-indigo-800",
    media_url: "",
    display_seconds: 8,
    expires_at: null,
    is_active: true,
    sort_order: 3,
  },
];

export function mockDevices(storeSlug: string): TableDevice[] {
  return Array.from({ length: 8 }, (_, i) => ({
    id: `dev-${i + 1}`,
    store_id: storeSlug,
    table_number: String(i + 1),
    device_name: `Mesa ${i + 1} · Display touch`, device_type: "DISPLAY_TOUCH" as const, nfc_tag_id: null, last_ping_at: new Date().toISOString(), last_wifi_ssid: null, battery_level: null,
    is_locked: false,
  }));
}

export function mockSeedOrders(storeSlug: string): OrderItem[] {
  const now = Date.now();
  const base = {
    store_id: storeSlug,
    product_id: null,
    notes: "",
    updated_at: new Date(now).toISOString(),
  };
  return [
    { ...base, id: "seed-1", tab_id: "seed-tab-3", table_number: "3", product_name: "X-Bacon Duplo", quantity: 2, unit_price_cents: 3290, notes: "Um sem cebola", status: "preparing", created_at: new Date(now - 12 * 60000).toISOString() },
    { ...base, id: "seed-2", tab_id: "seed-tab-3", table_number: "3", product_name: "Refrigerante Lata", quantity: 2, unit_price_cents: 700, status: "pending", created_at: new Date(now - 12 * 60000).toISOString() },
    { ...base, id: "seed-3", tab_id: "seed-tab-5", table_number: "5", product_name: "Batata Frita G", quantity: 1, unit_price_cents: 2190, status: "pending", created_at: new Date(now - 4 * 60000).toISOString() },
    { ...base, id: "seed-4", tab_id: "seed-tab-2", table_number: "2", product_name: "Açaí 500ml", quantity: 1, unit_price_cents: 1990, status: "ready", created_at: new Date(now - 18 * 60000).toISOString() },
  ];
}

export function mockSeedTabs(storeSlug: string): Tab[] {
  const now = Date.now();
  return [
    { id: "seed-tab-2", store_id: storeSlug, table_number: "2", table_device_id: null, customer_id: null, status: "OPEN", subtotal_cents: 0, cashback_used_cents: 0, total_cents: 1990, opened_at: new Date(now - 25 * 60000).toISOString(), closed_at: null },
    { id: "seed-tab-3", store_id: storeSlug, table_number: "3", table_device_id: null, customer_id: null, status: "OPEN", subtotal_cents: 0, cashback_used_cents: 0, total_cents: 7980, opened_at: new Date(now - 14 * 60000).toISOString(), closed_at: null },
    { id: "seed-tab-5", store_id: storeSlug, table_number: "5", table_device_id: null, customer_id: null, status: "OPEN", subtotal_cents: 0, cashback_used_cents: 0, total_cents: 2190, opened_at: new Date(now - 6 * 60000).toISOString(), closed_at: null },
    { id: "seed-tab-closed-1", store_id: storeSlug, table_number: "1", table_device_id: null, customer_id: null, status: "PAID", subtotal_cents: 12450, cashback_used_cents: 0, total_cents: 12450, opened_at: new Date(now - 3 * 3600000).toISOString(), closed_at: new Date(now - 2 * 3600000).toISOString() },
    { id: "seed-tab-closed-2", store_id: storeSlug, table_number: "4", table_device_id: null, customer_id: null, status: "PAID", subtotal_cents: 8730, cashback_used_cents: 0, total_cents: 8730, opened_at: new Date(now - 2 * 3600000).toISOString(), closed_at: new Date(now - 90 * 60000).toISOString() },
  ];
}
