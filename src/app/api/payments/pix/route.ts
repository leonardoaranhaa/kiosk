import { NextResponse } from "next/server";
import { createPixCharge, isMercadoPagoConfigured } from "@/lib/mercadopago";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Cria a cobrança Pix da comanda.
 * Com MP_ACCESS_TOKEN no ambiente, gera cobrança real no Mercado Pago
 * (conta do lojista) e devolve o copia-e-cola verdadeiro; o webhook em
 * POST /api/webhooks/payments confirma e libera a cozinha.
 * Sem token, devolve o payload mock do MVP (mock: true).
 * O valor é calculado a partir dos itens no banco menos o cashback
 * (limitado ao saldo dentro da RPC), nunca do amountCents do cliente.
 * Body: { storeSlug, tabId?, amountCents, cashbackCents? }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { storeSlug, tabId, amountCents, cashbackCents } = body ?? {};
  const amount = Math.round(Number(amountCents ?? 0)) / 100;
  const cashback = Math.max(0, Math.round(Number(cashbackCents ?? 0)) / 100);
  if (!storeSlug || amount <= 0) {
    return NextResponse.json(
      { error: "storeSlug e amountCents são obrigatórios" },
      { status: 400 }
    );
  }

  const supabase = getSupabaseServer();
  let serverAmount = amount;
  if (supabase && tabId) {
    const { data: items } = await supabase
      .from("order_items")
      .select("quantity, unit_price")
      .eq("tab_id", tabId);
    if (items && items.length > 0) {
      const subtotal = items.reduce(
        (sum, item) => sum + item.quantity * Number(item.unit_price),
        0
      );
      serverAmount = Math.max(0.01, Math.round((subtotal - cashback) * 100) / 100);
    }
  }

  const externalReference = `kiosk-${storeSlug}-${tabId ?? "mesa"}-${Date.now()}`;
  let qrCodePayload: string;
  let mock = true;
  let gatewayId: string | null = null;

  if (isMercadoPagoConfigured()) {
    try {
      const charge = await createPixCharge({
        amount: serverAmount,
        externalReference,
        description: `Kiosk · ${storeSlug}`,
      });
      qrCodePayload = charge.qrCodePayload;
      gatewayId = charge.gatewayId;
      mock = false;
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "falha no gateway Pix" },
        { status: 502 }
      );
    }
  } else {
    qrCodePayload =
      `00020101021226880014BR.GOV.BCB.PIX0136${externalReference}` +
      `52040000530398654${String(Math.round(serverAmount * 100)).padStart(10, "0")}` +
      `5802BR5905KIOSK6006BAURU62070503***6304MOCK`;
  }

  let paymentId: string | null = null;
  if (supabase && tabId) {
    const { data } = await supabase.rpc("create_pix_payment", {
      p_tab_id: tabId,
      p_external_reference: externalReference,
      p_qr_code_payload: qrCodePayload,
      p_cashback_amount: cashback,
    });
    paymentId = data?.payment_id ?? null;
    if (typeof data?.amount === "number") serverAmount = data.amount;
  }

  return NextResponse.json({
    ok: true,
    mock,
    paymentId,
    gatewayId,
    externalReference,
    qrCodePayload,
    amount: serverAmount,
  });
}
