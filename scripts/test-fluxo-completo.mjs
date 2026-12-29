/**
 * Teste de ponta a ponta do fluxo que importa:
 * cliente pede -> cozinha recebe (só após pagar, no pré-pago) ->
 * produção avança -> dono vê o lucro no fechamento.
 * Roda contra a API publicada + Supabase real.
 * Uso: node scripts/test-fluxo-completo.mjs [baseUrl]
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "fs";

const base = process.argv[2] ?? "https://comandafast.vercel.app";
const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    })
);
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

let failures = 0;
function check(label, ok, extra = "") {
  console.log(`${ok ? "✅" : "❌"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
}

const { data: store } = await sb.from("stores").select("*").eq("slug", "trailer-do-ze").single();
check("loja demo em modo pré-pago", store.payment_mode === "PREPAID");
const { data: products } = await sb
  .from("products")
  .select("*")
  .eq("store_id", store.id)
  .eq("is_available", true)
  .limit(2);
const { data: device } = await sb
  .from("tables_devices")
  .select("*")
  .eq("store_id", store.id)
  .eq("table_number", "1")
  .single();

// 1) Cliente abre a comanda com WhatsApp
const whatsapp = "1497777" + String(Date.now()).slice(-4);
const { data: customer } = await sb
  .from("customers")
  .insert({ store_id: store.id, whatsapp, cashback_balance: 0 })
  .select()
  .single();
const { data: tab } = await sb
  .from("tabs")
  .insert({ store_id: store.id, table_id: device.id, customer_id: customer.id, status: "OPEN" })
  .select()
  .single();
check("cliente abriu a comanda na Mesa 1", Boolean(tab?.id));

// 2) Cliente pede 2 itens pela API publicada (preço do servidor)
const expectedSubtotal = products.reduce((sum, p) => sum + Number(p.price), 0);
const orderResponse = await fetch(`${base}/api/orders`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    tabId: tab.id,
    clientRequestId: `fluxo-${Date.now()}`,
    items: products.map((p) => ({ productId: p.id, quantity: 1 })),
  }),
});
const order = await orderResponse.json();
check(
  "pedido registrado e aguardando pagamento (invisível pra cozinha)",
  order.kitchen_status === "AWAITING_PAYMENT",
  `subtotal esperado R$ ${expectedSubtotal.toFixed(2)}`
);

// 3) Cliente paga Pix pela API publicada
const payResponse = await fetch(`${base}/api/payments/complete`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    tabId: tab.id,
    method: "PIX",
    idempotencyKey: `fluxo-pay-${Date.now()}`,
    useCashback: true,
  }),
});
const payment = await payResponse.json();
check(
  "pagamento confirmado com total calculado no servidor",
  Math.abs(Number(payment.total) - expectedSubtotal) < 0.01,
  `total R$ ${payment.total}, cashback gerado R$ ${payment.cashback_earned}`
);

// 4) Produção recebe: itens liberados como PENDING e avança até ENTREGUE
const { data: items } = await sb
  .from("order_items")
  .select("*")
  .eq("tab_id", tab.id);
check(
  "cozinha recebeu os itens após o pagamento",
  items.length === 2 && items.every((i) => i.kitchen_status === "PENDING")
);
for (const status of ["PREPARING", "READY", "DELIVERED"]) {
  await sb.rpc("advance_kitchen_status", { p_item_id: items[0].id, p_status: status });
}
const { data: advanced } = await sb
  .from("order_items")
  .select("kitchen_status")
  .eq("id", items[0].id)
  .single();
check("produção avançou o item até ENTREGUE", advanced.kitchen_status === "DELIVERED");

// 5) Dono recebe: comanda PAID com total, cashback creditado, auditoria
const { data: closedTab } = await sb
  .from("tabs")
  .select("status,total")
  .eq("id", tab.id)
  .single();
check(
  "dono vê a comanda paga no faturamento",
  closedTab.status === "PAID" && Math.abs(Number(closedTab.total) - expectedSubtotal) < 0.01
);
const { data: customerAfter } = await sb
  .from("customers")
  .select("cashback_balance,total_orders")
  .eq("id", customer.id)
  .single();
check(
  "cashback do cliente creditado para a próxima visita",
  Number(customerAfter.cashback_balance) > 0 && customerAfter.total_orders === 1,
  `saldo R$ ${customerAfter.cashback_balance}`
);
const statusResponse = await fetch(`${base}/api/payments/status?tabId=${tab.id}`);
const statusData = await statusResponse.json();
check("polling de contingência enxerga o pagamento", statusData.status === "PAID");

console.log(
  failures === 0
    ? "\n🎉 FLUXO COMPLETO OK: cliente pediu, cozinha recebeu, dono faturou."
    : `\n⚠️ ${failures} verificação(ões) falharam.`
);
process.exit(failures === 0 ? 0 : 1);
