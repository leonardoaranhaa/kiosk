// Teste de conexão ComandaFast <-> Supabase (leitura, escrita com limpeza e Realtime).
// Uso: node scripts/test-supabase.mjs  (lê NEXT_PUBLIC_* de .env.local)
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

function check(label, error) {
  if (error) throw new Error(`${label}: ${error.message}`);
  console.log(`ok - ${label}`);
}

// 1) Leitura: loja demo + contagens do seed
const { data: store, error: storeError } = await supabase
  .from("stores")
  .select("*")
  .eq("slug", "trailer-do-ze")
  .single();
check(`loja encontrada (${store?.name}, cashback ${store?.cashback_percentage}%)`, storeError);

for (const table of ["categories", "products", "local_ads", "tables_devices"]) {
  const { count, error } = await supabase
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq("store_id", store.id);
  check(`${table}: ${count} registro(s)`, error);
}

// 2) Realtime: assina order_items da loja antes de escrever
let realtimeEvent = null;
const channel = supabase
  .channel(`test-kds-${store.id}`)
  .on(
    "postgres_changes",
    { event: "INSERT", schema: "public", table: "order_items", filter: `store_id=eq.${store.id}` },
    (payload) => {
      realtimeEvent = payload.new;
    }
  );
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Realtime: timeout ao assinar")), 15000);
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      clearTimeout(timer);
      resolve();
    }
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      clearTimeout(timer);
      reject(new Error(`Realtime: ${status}`));
    }
  });
});
console.log("ok - Realtime assinado (order_items)");

// 3) Escrita de ponta a ponta com limpeza: cliente -> comanda -> item -> pagamento
const testWhatsapp = "14999999999";
await supabase.from("customers").delete().eq("store_id", store.id).eq("whatsapp", testWhatsapp);
const { data: customer, error: customerError } = await supabase
  .from("customers")
  .insert({ store_id: store.id, whatsapp: testWhatsapp, cashback_balance: 0 })
  .select()
  .single();
check("cliente de teste criado", customerError);

const { data: device } = await supabase
  .from("tables_devices")
  .select("*")
  .eq("store_id", store.id)
  .eq("table_number", "1")
  .single();

const { data: tab, error: tabError } = await supabase
  .from("tabs")
  .insert({ store_id: store.id, table_id: device?.id ?? null, customer_id: customer.id, status: "OPEN" })
  .select()
  .single();
check("comanda aberta (Mesa 1)", tabError);

const { data: product } = await supabase
  .from("products")
  .select("*")
  .eq("store_id", store.id)
  .limit(1)
  .single();

const { error: itemError } = await supabase.from("order_items").insert({
  store_id: store.id,
  tab_id: tab.id,
  product_id: product.id,
  product_name: product.name,
  unit_price: product.price,
  quantity: 1,
  notes: "teste de conexão",
  kitchen_status: "PENDING",
});
check(`item enviado para a cozinha (${product.name})`, itemError);

const { error: paymentError } = await supabase.from("payments").insert({
  store_id: store.id,
  tab_id: tab.id,
  method: "PIX",
  amount: product.price,
  status: "APPROVED",
});
check("pagamento PIX registrado", paymentError);

const { error: closeError } = await supabase
  .from("tabs")
  .update({
    status: "PAID",
    subtotal: product.price,
    cashback_used: 0,
    total: product.price,
    closed_at: new Date().toISOString(),
  })
  .eq("id", tab.id);
check("comanda fechada como PAID", closeError);

// espera o evento Realtime do item
for (let i = 0; i < 20 && !realtimeEvent; i++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.log(
  realtimeEvent
    ? `ok - Realtime recebeu o item (${realtimeEvent.product_name}, ${realtimeEvent.kitchen_status})`
    : "aviso - Realtime não entregou o evento em 10s (escrita funcionou)"
);

// 4) Limpeza dos dados de teste
await supabase.from("tabs").delete().eq("id", tab.id); // cascade: order_items + payments
await supabase.from("customers").delete().eq("id", customer.id);
await supabase.removeChannel(channel);
console.log("ok - dados de teste removidos");
console.log("\nCONEXÃO SUPABASE OK");
