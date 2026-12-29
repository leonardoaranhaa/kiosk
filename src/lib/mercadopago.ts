import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Integração Mercado Pago (Pix) — só servidor.
 * Ativa quando MP_ACCESS_TOKEN está definido no ambiente (Vercel).
 * Sem token, as rotas caem no modo mock do MVP.
 * O token é da conta do lojista: o dinheiro cai direto nela.
 */

const API = "https://api.mercadopago.com";

export function isMercadoPagoConfigured(): boolean {
  return Boolean(process.env.MP_ACCESS_TOKEN);
}

export interface PixCharge {
  gatewayId: string;
  qrCodePayload: string;
  qrCodeBase64: string | null;
  ticketUrl: string | null;
}

export async function createPixCharge(input: {
  amount: number;
  externalReference: string;
  description: string;
}): Promise<PixCharge> {
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) throw new Error("MP_ACCESS_TOKEN não configurado");
  const response = await fetch(`${API}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": input.externalReference,
    },
    body: JSON.stringify({
      transaction_amount: Math.round(input.amount * 100) / 100,
      description: input.description,
      payment_method_id: "pix",
      external_reference: input.externalReference,
      notification_url: process.env.MP_NOTIFICATION_URL || undefined,
      payer: { email: process.env.MP_PAYER_EMAIL || "cliente@kiosk.app.br" },
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `Mercado Pago recusou a cobrança (${response.status}): ${data?.message ?? "erro"}`
    );
  }
  const tx = data?.point_of_interaction?.transaction_data ?? {};
  if (!tx.qr_code) throw new Error("Mercado Pago não retornou o QR Code Pix");
  return {
    gatewayId: String(data.id),
    qrCodePayload: tx.qr_code,
    qrCodeBase64: tx.qr_code_base64 ?? null,
    ticketUrl: tx.ticket_url ?? null,
  };
}

export interface GatewayPayment {
  status: string;
  externalReference: string | null;
  amount: number;
}

export async function fetchGatewayPayment(id: string): Promise<GatewayPayment> {
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) throw new Error("MP_ACCESS_TOKEN não configurado");
  const response = await fetch(`${API}/v1/payments/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Mercado Pago: pagamento ${id} não encontrado`);
  return {
    status: data.status,
    externalReference: data.external_reference ?? null,
    amount: data.transaction_amount ?? 0,
  };
}

/**
 * Valida a assinatura do webhook do Mercado Pago (x-signature: ts=...,v1=...)
 * quando MP_WEBHOOK_SECRET está definido. Manifesto oficial:
 * id:<data.id>;request-id:<x-request-id>;ts:<ts>;
 */
export function isValidWebhookSignature(request: Request, dataId: string): boolean {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return true;
  const signature = request.headers.get("x-signature") ?? "";
  const requestId = request.headers.get("x-request-id") ?? "";
  const parts = Object.fromEntries(
    signature.split(",").map((part) => {
      const [key, value] = part.split("=");
      return [key?.trim(), value?.trim()];
    })
  );
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}
