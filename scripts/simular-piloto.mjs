// Simulação do piloto hipotético na loja demo (sem trailer real).
// Gera N comandas com clientes/itens/pagamentos de teste, mede as métricas
// do plano piloto e limpa tudo ao final.
// Uso: node scripts/simular-piloto.mjs [qtdComandas=24]
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    })
);
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const totalTabs = Math.max(1, Number(process.argv[2]) || 24);
const rand = (min, max) => min + Math.random() * (max - min);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const { data: store, error: storeError } = await supabase
  .from("stores")
  .select("*")
  .eq("slug", "trailer-do-ze")
  .single();
if (storeError) throw new Error(storeError.message);
const { data: products } = await supabase
  .from("products")
  .select("*")
  .eq("store_id", store.id)
  .eq("is_available", true);
const { data: devices } = await supabase
  .from("tables_devices")
  .select("*")
  .eq("store_id", store.id)
  .order("table_number");

console.log(`Simulando ${totalTabs} comandas em ${store.name} (${devices.length} mesas)...`);
const createdTabIds = [];
const createdCustomerIds = [];
let revenue = 0;
let itemsCount = 0;
let cashbackGenerated = 0;

for (let i = 0; i < totalTabs; i++) {
  const whatsapp = `1498888${String(1000 + i)}`;
  await supabase.from("customers").delete().eq("store_id", store.id).eq("whatsapp", whatsapp);
  const { data: customer } = await supabase
    .from("customers")
    .insert({ store_id: store.id, whatsapp, cashback_balance: 0, total_orders: 1 })
    .select()
    .single();
  createdCustomerIds.push(customer.id);

  const device = pick(devices);
  const { data: tab } = await supabase
    .from("tabs")
    .insert({ store_id: store.id, table_id: device.id, customer_id: customer.id, status: "OPEN" })
    .select()
    .single();
  createdTabIds.push(tab.id);

  const lines = Math.round(rand(1, 4));
  let subtotal = 0;
  for (let j = 0; j < lines; j++) {
    const product = pick(products);
    const quantity = Math.random() < 0.3 ? 2 : 1;
    subtotal += Number(product.price) * quantity;
    itemsCount += quantity;
    await supabase.from("order_items").insert({
      store_id: store.id,
      tab_id: tab.id,
      product_id: product.id,
      product_name: product.name,
      unit_price: product.price,
      quantity,
      kitchen_status: "DELIVERED",
    });
  }
  const cashback = Math.round(subtotal * (Number(store.cashback_percentage) / 100) * 100) / 100;
  cashbackGenerated += cashback;
  revenue += subtotal;
  await supabase.from("payments").insert({
    store_id: store.id,
    tab_id: tab.id,
    method: Math.random() < 0.8 ? "PIX" : "NFC_CARD",
    amount: subtotal,
    status: "APPROVED",
  });
  await supabase
    .from("tabs")
    .update({
      status: "PAID",
      subtotal,
      cashback_used: 0,
      total: subtotal,
      closed_at: new Date().toISOString(),
    })
    .eq("id", tab.id);
  await supabase
    .from("customers")
    .update({ cashback_balance: cashback })
    .eq("id", customer.id);
}

const avgTicket = revenue / totalTabs;
console.log("\n=== Métricas da simulação (1 dia hipotético) ===");
console.log(`Comandas fechadas: ${totalTabs}`);
console.log(`Faturamento: R$ ${revenue.toFixed(2)}`);
console.log(`Ticket médio: R$ ${avgTicket.toFixed(2)}`);
console.log(`Itens por comanda: ${(itemsCount / totalTabs).toFixed(1)}`);
console.log(`Clientes capturados (WhatsApp): ${createdCustomerIds.length}`);
console.log(`Cashback gerado (5%): R$ ${cashbackGenerated.toFixed(2)}`);
console.log(
  `Projeção mensal (26 dias): R$ ${(revenue * 26).toFixed(2)} de vendas na loja demo`
);

// limpeza completa dos dados de simulação
for (const id of createdTabIds) await supabase.from("tabs").delete().eq("id", id);
for (const id of createdCustomerIds) await supabase.from("customers").delete().eq("id", id);
console.log("\nDados de simulação removidos. Banco voltou ao estado do seed.");
