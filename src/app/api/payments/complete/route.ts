import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Fecha o pagamento de forma atômica e idempotente (RPC complete_payment):
 * total calculado no banco, cashback abatido/creditado, cozinha liberada
 * no modo pré-pago. Clique duplo com a mesma idempotencyKey não duplica.
 * Body: { tabId, method, idempotencyKey, useCashback?, qrCodePayload? }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { tabId, method, idempotencyKey, useCashback, qrCodePayload } = body ?? {};
  if (!tabId || !method || !idempotencyKey) {
    return NextResponse.json(
      { error: "tabId, method e idempotencyKey são obrigatórios" },
      { status: 400 }
    );
  }
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ ok: true, demo: true });

  const { data, error } = await supabase.rpc("complete_payment", {
    p_tab_id: tabId,
    p_method: method,
    p_idempotency_key: idempotencyKey,
    p_use_cashback: useCashback !== false,
    p_qr_code_payload: qrCodePayload ?? null,
  });
  if (error) {
    return NextResponse.json(
      { error: "Não consegui confirmar o pagamento. Confira a conexão e tente de novo." },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true, ...data });
}
