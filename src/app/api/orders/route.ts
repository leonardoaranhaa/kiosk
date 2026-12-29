import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Cria pedido com preço buscado no servidor (RPC create_order).
 * O frontend manda só product_id + quantidade — nunca preço.
 * Body: { tabId, clientRequestId, items: [{ productId, quantity, notes? }] }
 * Idempotente por clientRequestId (fila offline pode reenviar sem duplicar).
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { tabId, clientRequestId, items } = body ?? {};
  if (!tabId || !clientRequestId || !Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "tabId, clientRequestId e items são obrigatórios" }, { status: 400 });
  }
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ ok: true, demo: true, items: [] });

  const { data, error } = await supabase.rpc("create_order", {
    p_tab_id: tabId,
    p_client_request_id: clientRequestId,
    p_items: items.map((item: any) => ({
      product_id: item.productId,
      quantity: item.quantity,
      notes: item.notes ?? null,
    })),
  });
  if (error) {
    return NextResponse.json({ error: "Não consegui registrar o pedido. Tente de novo." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ...data });
}
