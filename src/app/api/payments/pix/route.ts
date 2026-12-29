import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Cria a cobrança Pix da comanda.
 * TODO produção: trocar o payload mock pela chamada ao gateway
 * (Mercado Pago / Asaas / Efí). O valor gravado é calculado no banco
 * (RPC create_pix_payment soma os itens) — o amountCents do cliente é
 * só referência de exibição. O webhook confirma em
 * POST /api/webhooks/payments.
 * Body: { storeSlug, tabId?, amountCents }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { storeSlug, tabId, amountCents } = body ?? {};
  const amount = Math.round(Number(amountCents ?? 0)) / 100;
  if (!storeSlug || amount <= 0) {
    return NextResponse.json(
      { error: "storeSlug e amountCents são obrigatórios" },
      { status: 400 }
    );
  }

  const externalReference = `comandafast-${storeSlug}-${Date.now()}`;
  const qrCodePayload =
    `00020101021226880014BR.GOV.BCB.PIX0136${externalReference}` +
    `52040000530398654${String(Math.round(amount * 100)).padStart(10, "0")}` +
    `5802BR5913COMANDAFAST6006BAURU62070503***6304MOCK`;

  const supabase = getSupabaseServer();
  let paymentId: string | null = null;
  let serverAmount = amount;
  if (supabase && tabId) {
    const { data } = await supabase.rpc("create_pix_payment", {
      p_tab_id: tabId,
      p_external_reference: externalReference,
      p_qr_code_payload: qrCodePayload,
    });
    paymentId = data?.payment_id ?? null;
    if (typeof data?.amount === "number") serverAmount = data.amount;
  }

  return NextResponse.json({
    ok: true,
    mock: true,
    paymentId,
    externalReference,
    qrCodePayload,
    amount: serverAmount,
  });
}
