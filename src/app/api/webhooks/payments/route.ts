import { NextResponse } from "next/server";
import {
  fetchGatewayPayment,
  isMercadoPagoConfigured,
  isValidWebhookSignature,
} from "@/lib/mercadopago";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Webhook de pagamento: confirma o Pix e fecha a comanda.
 * Aceita dois formatos:
 * 1) Mercado Pago: { type: "payment", data: { id } } — valida a assinatura
 *    (MP_WEBHOOK_SECRET), busca o pagamento na API e só confirma se o
 *    status real for approved. Nunca confia no corpo da notificação.
 * 2) Genérico (teste/outro gateway): { externalReference, status } com
 *    header x-webhook-secret igual a PAYMENTS_WEBHOOK_SECRET, se definido.
 * A confirmação é idempotente (RPC confirm_external_payment).
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ ok: true, demo: true });

  const isMercadoPago =
    body?.type === "payment" || body?.action?.startsWith?.("payment.");
  if (isMercadoPago) {
    const gatewayId = String(body?.data?.id ?? "");
    if (!gatewayId) return NextResponse.json({ error: "data.id ausente" }, { status: 400 });
    if (!isValidWebhookSignature(request, gatewayId)) {
      return NextResponse.json({ error: "assinatura inválida" }, { status: 401 });
    }
    if (!isMercadoPagoConfigured()) {
      return NextResponse.json({ error: "gateway não configurado" }, { status: 503 });
    }
    const payment = await fetchGatewayPayment(gatewayId).catch(() => null);
    if (!payment?.externalReference) {
      return NextResponse.json({ ok: true, ignored: true });
    }
    const status =
      payment.status === "approved"
        ? "APPROVED"
        : ["rejected", "cancelled", "refunded", "charged_back"].includes(payment.status)
          ? "FAILED"
          : null;
    if (!status) return NextResponse.json({ ok: true, pending: payment.status });
    const { data, error } = await supabase.rpc("confirm_external_payment", {
      p_external_reference: payment.externalReference,
      p_status: status,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, updated: data?.updated ?? 0 });
  }

  const secret = process.env.PAYMENTS_WEBHOOK_SECRET;
  if (secret && request.headers.get("x-webhook-secret") !== secret) {
    return NextResponse.json({ error: "assinatura inválida" }, { status: 401 });
  }
  const { paymentId, externalReference, status } = body ?? {};
  if ((!paymentId && !externalReference) || !["APPROVED", "FAILED"].includes(status)) {
    return NextResponse.json(
      { error: "informe externalReference e status APPROVED/FAILED" },
      { status: 400 }
    );
  }
  const { data, error } = await supabase.rpc("confirm_external_payment", {
    p_external_reference: externalReference ?? paymentId,
    p_status: status,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, updated: data?.updated ?? 0 });
}
