import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Polling de contingência do modal Pix: se o Realtime oscilar, a tela da
 * mesa consulta aqui a cada 5s se a comanda já foi paga.
 * GET /api/payments/status?tabId=<uuid>
 */
export async function GET(request: Request) {
  const tabId = new URL(request.url).searchParams.get("tabId");
  if (!tabId) return NextResponse.json({ error: "tabId é obrigatório" }, { status: 400 });
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ status: "OPEN", demo: true });

  const { data, error } = await supabase
    .from("tabs")
    .select("status,total,closed_at")
    .eq("id", tabId)
    .maybeSingle();
  if (error || !data) return NextResponse.json({ error: "comanda não encontrada" }, { status: 404 });
  return NextResponse.json({ status: data.status, total: data.total, closedAt: data.closed_at });
}
