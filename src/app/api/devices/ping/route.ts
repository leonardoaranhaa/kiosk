import { NextResponse } from "next/server";
import { getSupabaseServer } from "@/lib/supabase-server";

/**
 * Heartbeat do display da mesa (antifurto): atualiza last_ping_at,
 * battery_level e last_wifi_ssid em tables_devices.
 * Body: { storeSlug, tableNumber, batteryLevel?, wifiSsid? }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { storeSlug, tableNumber, batteryLevel, wifiSsid, lat, lng } = body ?? {};
  if (!storeSlug || !tableNumber) {
    return NextResponse.json({ error: "storeSlug e tableNumber são obrigatórios" }, { status: 400 });
  }
  const supabase = getSupabaseServer();
  if (!supabase) return NextResponse.json({ ok: true, demo: true });

  const { data: store } = await supabase
    .from("stores")
    .select("id")
    .eq("slug", storeSlug)
    .maybeSingle();
  if (!store) return NextResponse.json({ error: "loja não encontrada" }, { status: 404 });

  const patch: Record<string, unknown> = { last_ping_at: new Date().toISOString() };
  if (typeof batteryLevel === "number") {
    patch.battery_level = Math.max(0, Math.min(100, Math.round(batteryLevel)));
  }
  if (typeof wifiSsid === "string" && wifiSsid) patch.last_wifi_ssid = wifiSsid;
  if (typeof lat === "number" && typeof lng === "number") {
    patch.last_lat = lat;
    patch.last_lng = lng;
  }

  const { error } = await supabase
    .from("tables_devices")
    .update(patch)
    .eq("store_id", store.id)
    .eq("table_number", String(tableNumber));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
