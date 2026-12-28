import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Cria a cobrança Pix da comanda.
 * TODO produção: trocar o payload mock pela chamada ao gateway
 * (Mercado Pago / Asaas / Efí) e guardar o id da cobrança em
 * payments.external_reference. O webhook confirma em
 * POST /api/webhooks/payments.
 * Body: { storeSlug, tabId?, amountCents }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { storeSlug, tabId, amountCents } = body ?? {};
  const amount = Math.round(Number(amountCents ?? 0)) / 100;
  if (!storeSlug || amount <= 0) {
    return NextResponse.json({ error: "storeSlug e amountCents são obrigatórios" }, { status: 400 });
  }

  const externalReference = `comandafast-${storeSlug}-${Date.now()}`;
  const qrCodePayload =
    `00020101021226880014BR.GOV.BCB.PIX0136${externalReference}` +
    `52040000530398654${String(Math.round(amount * 100)).padStart(10, "0")}` +
    `5802BR5913COMANDAFAST6006BAURU62070503***6304MOCK`;

  const supabase = getSupabaseServer();
  let paymentId: string | null = null;
  if (supabase && tabId) {
    const { data: tab } = await supabase
      .from("tabs")
      .select("store_id")
      .eq("id", tabId)
      .maybeSingle();
    if (tab) {
      const { data } = await supabase
        .from("payments")
        .insert({
          store_id: tab.store_id,
          tab_id: tabId,
          method: "PIX",
          amount,
          status: "PENDING",
          external_reference: externalReference,
          qr_code_payload: qrCodePayload,
        })
        .select("id")
        .single();
      paymentId = data?.id ?? null;
    }
  }

  return NextResponse.json({
    ok: true,
    mock: true,
    paymentId,
    externalReference,
    qrCodePayload,
    amount,
  });
}
