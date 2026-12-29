import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Heartbeat antifurto do display via RPC limitada (device_ping):
 * atualiza último ping, bateria, Wi-Fi e localização sem dar escrita
 * livre na tabela de dispositivos.
 * Body: { storeSlug, tableNumber, batteryLevel?, wifiSsid?, lat?, lng? }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { storeSlug, tableNumber, batteryLevel, wifiSsid, lat, lng } = body ?? {};
  if (!storeSlug || !tableNumber) {
    return NextResponse.json(
      { error: "storeSlug e tableNumber são obrigatórios" },
      { status: 400 }
    );
  }
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ ok: true, demo: true });

  const { error } = await supabase.rpc("device_ping", {
    p_slug: storeSlug,
    p_table_number: String(tableNumber),
    p_battery:
      typeof batteryLevel === "number"
        ? Math.max(0, Math.min(100, Math.round(batteryLevel)))
        : null,
    p_wifi: typeof wifiSsid === "string" && wifiSsid ? wifiSsid : null,
    p_lat: typeof lat === "number" ? lat : null,
    p_lng: typeof lng === "number" ? lng : null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
