import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Webhook do gateway de pagamento: confirma o Pix e fecha a comanda.
 * Body: { paymentId? , externalReference?, status: "APPROVED" | "FAILED" }
 * Se PAYMENTS_WEBHOOK_SECRET estiver definido, exige o header
 * x-webhook-secret igual. Em produção, validar também a assinatura
 * própria do gateway (Mercado Pago / Asaas / Efí).
 */
export async function POST(request: Request) {
  const secret = process.env.PAYMENTS_WEBHOOK_SECRET;
  if (secret && request.headers.get("x-webhook-secret") !== secret) {
    return NextResponse.json({ error: "assinatura inválida" }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const { paymentId, externalReference, status } = body ?? {};
  if ((!paymentId && !externalReference) || !["APPROVED", "FAILED"].includes(status)) {
    return NextResponse.json(
      { error: "informe paymentId ou externalReference e status APPROVED/FAILED" },
      { status: 400 }
    );
  }
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ ok: true, demo: true });

  // Idempotente: webhook duplicado encontra o pagamento já confirmado e não
  // fecha nada de novo. A RPC também libera a cozinha no modo pré-pago.
  const reference = externalReference ?? paymentId;
  const { data, error } = await supabase.rpc("confirm_external_payment", {
    p_external_reference: reference,
    p_status: status,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, updated: data?.updated ?? 0 });
}
