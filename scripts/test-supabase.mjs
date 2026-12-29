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

const clientRequestId = `test-${Date.now()}`;
const { data: orderResult, error: itemError } = await supabase.rpc("create_order", {
  p_tab_id: tab.id,
  p_client_request_id: clientRequestId,
  p_items: [{ product_id: product.id, quantity: 1, notes: "teste de conexão" }],
});
check(
  `item criado via RPC com preço do servidor (${product.name}, ${orderResult?.kitchen_status})`,
  itemError
);

// idempotência: reenviar o mesmo pedido não duplica
const { data: dupResult } = await supabase.rpc("create_order", {
  p_tab_id: tab.id,
  p_client_request_id: clientRequestId,
  p_items: [{ product_id: product.id, quantity: 1 }],
});
console.log(
  dupResult?.duplicated ? "ok - reenvio idempotente não duplicou o pedido" : "aviso - duplicou!"
);

const paymentKey = `test-pay-${Date.now()}`;
const { data: payResult, error: paymentError } = await supabase.rpc("complete_payment", {
  p_tab_id: tab.id,
  p_method: "PIX",
  p_idempotency_key: paymentKey,
  p_use_cashback: true,
  p_qr_code_payload: null,
});
check(
  `pagamento atômico via RPC (total R$ ${payResult?.total}, cashback gerado R$ ${payResult?.cashback_earned})`,
  paymentError
);

const { data: dupPay } = await supabase.rpc("complete_payment", {
  p_tab_id: tab.id,
  p_method: "PIX",
  p_idempotency_key: paymentKey,
  p_use_cashback: true,
  p_qr_code_payload: null,
});
console.log(dupPay?.duplicated ? "ok - clique duplo não duplicou a cobrança" : "aviso - duplicou cobrança!");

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
console.log("limpeza tentada (RLS pode bloquear delete do anon; dados de teste ficam marcados pelo WhatsApp 14999999999)");
console.log("\nCONEXÃO SUPABASE OK");
