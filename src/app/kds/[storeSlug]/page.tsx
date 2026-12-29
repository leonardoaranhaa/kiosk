"use client";

import AuthGuard from "@/components/AuthGuard";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { elapsedLabel } from "@/lib/format";
import { getLocalOrders, onLocalChange, saveLocalOrders } from "@/lib/local-store";
import { mapOrderItem, mapStore, UI_TO_KITCHEN } from "@/lib/mappers";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { OrderItem, OrderStatus, Store } from "@/lib/types";

const NEXT_STATUS: Partial<Record<OrderStatus, { next: OrderStatus; label: string }>> = {
  pending: { next: "preparing", label: "▶ PREPARAR" },
  preparing: { next: "ready", label: "🔔 PRONTO" },
  ready: { next: "delivered", label: "✅ ENTREGUE" },
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: "Aguardando pagamento",
  pending: "Novo pedido",
  preparing: "Preparando",
  ready: "Pronto para entregar",
  delivered: "Entregue",
  cancelled: "Cancelado",
};

const STATUS_STYLE: Record<OrderStatus, string> = {
  awaiting_payment: "border-white/10 bg-panel opacity-40",
  pending: "border-red-400/50 bg-red-500/10",
  preparing: "border-amber-400/50 bg-amber-500/10",
  ready: "border-emerald-400/60 bg-emerald-500/15",
  delivered: "border-white/10 bg-panel opacity-50",
  cancelled: "border-white/10 bg-panel opacity-40",
};

function KdsPageInner({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = use(params);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [store, setStore] = useState<Store | null>(null);
  const tableByTab = useRef<Map<string, string>>(new Map());
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(false);
  const [showDelivered, setShowDelivered] = useState(false);
  const [connection, setConnection] = useState<"connecting" | "connected" | "reconnecting">(
    supabase ? "connecting" : "connected"
  );
  const knownIds = useRef<Set<string>>(new Set());
  const soundOnRef = useRef(false);

  const beep = useCallback(() => {
    if (!soundOnRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      [880, 1174].forEach((frequency, index) => {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.frequency.value = frequency;
        oscillator.type = "sine";
        gain.gain.setValueAtTime(0.18, ctx.currentTime + index * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + index * 0.18 + 0.16);
        oscillator.connect(gain).connect(ctx.destination);
        oscillator.start(ctx.currentTime + index * 0.18);
        oscillator.stop(ctx.currentTime + index * 0.18 + 0.17);
      });
    } catch {
      // Sem áudio disponível: o card visual continua alertando.
    }
  }, []);

  const applyOrders = useCallback(
    (next: OrderItem[], announceNew: boolean) => {
      const fresh = next.filter(
        (item) => item.status === "pending" && !knownIds.current.has(item.id)
      );
      if (announceNew && fresh.length > 0 && knownIds.current.size > 0) beep();
      knownIds.current = new Set(next.map((item) => item.id));
      setOrders(next);
    },
    [beep]
  );

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadFromSupabase(): Promise<Store | null> {
      if (!supabase) return null;
      const { data: storeRow } = await supabase
        .from("stores")
        .select("*")
        .eq("slug", storeSlug)
        .maybeSingle();
      if (!storeRow) return null;
      const loadedStore = mapStore(storeRow);
      if (!cancelled) setStore(loadedStore);
      const [ordersRes, tabsRes, devicesRes] = await Promise.all([
        supabase
          .from("order_items")
          .select("*")
          .eq("store_id", loadedStore.id)
          .order("created_at", { ascending: true })
          .limit(200),
        supabase.from("tabs").select("id, table_id").eq("store_id", loadedStore.id).limit(300),
        supabase.from("tables_devices").select("id, table_number").eq("store_id", loadedStore.id),
      ]);
      const deviceNumber = new Map(
        (devicesRes.data ?? []).map((d: { id: string; table_number: string }) => [d.id, d.table_number])
      );
      tableByTab.current = new Map(
        (tabsRes.data ?? []).map((t: { id: string; table_id: string | null }) => [
          t.id,
          (t.table_id && deviceNumber.get(t.table_id)) || "?",
        ])
      );
      if (!cancelled && ordersRes.data) {
        applyOrders(
          ordersRes.data.map((row: any) =>
            mapOrderItem(row, tableByTab.current.get((row as { tab_id: string }).tab_id) ?? "?")
          ),
          false
        );
      }
      return loadedStore;
    }

    if (supabase) {
      let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
      loadFromSupabase().then((loadedStore) => {
        if (cancelled || !loadedStore || !supabase) return;
        channel = supabase
          .channel(`kds-${loadedStore.id}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "order_items",
              filter: `store_id=eq.${loadedStore.id}`,
            },
            async (payload) => {
              if (payload.eventType === "INSERT") {
                const row = payload.new as { id: string; tab_id: string };
                let tableNumber = tableByTab.current.get(row.tab_id);
                if (!tableNumber && supabase) {
                  const { data: tabRow } = await supabase
                    .from("tabs")
                    .select("table_id")
                    .eq("id", row.tab_id)
                    .maybeSingle();
                  if (tabRow?.table_id) {
                    const { data: deviceRow } = await supabase
                      .from("tables_devices")
                      .select("table_number")
                      .eq("id", tabRow.table_id)
                      .maybeSingle();
                    tableNumber = deviceRow?.table_number ?? "?";
                    tableByTab.current.set(row.tab_id, tableNumber ?? "?");
                  }
                }
                const item = mapOrderItem(payload.new, tableNumber ?? "?");
                if (item.status === "pending" && !knownIds.current.has(item.id)) beep();
                knownIds.current.add(item.id);
                setOrders((current) =>
                  current.some((existing) => existing.id === item.id)
                    ? current
                    : [...current, item]
                );
              } else if (payload.eventType === "UPDATE") {
                const row = payload.new as { id: string; tab_id: string };
                const item = mapOrderItem(
                  payload.new,
                  tableByTab.current.get(row.tab_id) ?? "?"
                );
                setOrders((current) => {
                  const before = current.find((existing) => existing.id === item.id);
                  if (before?.status === "awaiting_payment" && item.status === "pending") beep();
                  return current.map((existing) => (existing.id === item.id ? item : existing));
                });
              } else if (payload.eventType === "DELETE") {
                const row = payload.old as { id: string };
                setOrders((current) => current.filter((existing) => existing.id !== row.id));
              }
            }
          )
          .subscribe((status) => {
            if (status === "SUBSCRIBED") {
              setConnection("connected");
              loadFromSupabase(); // ressincroniza o que chegou durante a queda
            } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
              setConnection("reconnecting");
            }
          });
      });
      return () => {
        cancelled = true;
        if (channel) supabase?.removeChannel(channel);
      };
    }

    applyOrders(getLocalOrders(storeSlug), false);
    const off = onLocalChange(() => applyOrders(getLocalOrders(storeSlug), true));
    const poll = setInterval(() => applyOrders(getLocalOrders(storeSlug), true), 3000);
    return () => {
      cancelled = true;
      off();
      clearInterval(poll);
    };
  }, [storeSlug, applyOrders, beep]);

  async function advance(item: OrderItem) {
    const action = NEXT_STATUS[item.status];
    if (!action) return;
    const updated: OrderItem = {
      ...item,
      status: action.next,
      updated_at: new Date().toISOString(),
    };
    setOrders((current) => current.map((existing) => (existing.id === item.id ? updated : existing)));

    if (supabase) {
      await supabase.rpc("advance_kitchen_status", {
        p_item_id: item.id,
        p_status: UI_TO_KITCHEN[action.next],
      });
    } else {
      saveLocalOrders(
        storeSlug,
        getLocalOrders(storeSlug).map((existing) =>
          existing.id === item.id ? updated : existing
        )
      );
    }
  }

  const visible = useMemo(() => {
    const rank: Record<OrderStatus, number> = {
      awaiting_payment: 5,
      pending: 0,
      preparing: 1,
      ready: 2,
      delivered: 3,
      cancelled: 4,
    };
    return orders
      .filter(
        (item) =>
          item.status !== "awaiting_payment" && (showDelivered || item.status !== "delivered")
      )
      .sort((a, b) => {
        const byStatus = rank[a.status] - rank[b.status];
        if (byStatus !== 0) return byStatus;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });
  }, [orders, showDelivered]);

  const counts = useMemo(
    () => ({
      pending: orders.filter((o) => o.status === "pending").length,
      preparing: orders.filter((o) => o.status === "preparing").length,
      ready: orders.filter((o) => o.status === "ready").length,
      awaiting: orders.filter((o) => o.status === "awaiting_payment").length,
    }),
    [orders]
  );

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    if (next) setTimeout(beep, 50);
  }

  return (
    <main className="min-h-dvh bg-ink px-4 py-5 text-white sm:px-6">
      <header className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-3xl">
            👨‍🍳
          </span>
          <div>
            <h1 className="text-3xl font-black leading-none">Cozinha</h1>
            <p className="mt-1 font-bold text-slate-400">{store?.name ?? storeSlug}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <span
            className={`rounded-full px-4 py-2 font-black ${
              connection === "connected"
                ? "bg-emerald-500/15 text-emerald-300"
                : "animate-pulse bg-red-500/20 text-red-300"
            }`}
          >
            {connection === "connected"
              ? "🟢 CONECTADO"
              : connection === "connecting"
                ? "🟡 CONECTANDO..."
                : "🔴 RECONECTANDO — confira o Wi-Fi"}
          </span>
          {counts.awaiting > 0 && (
            <span className="rounded-full bg-white/10 px-4 py-2 font-black text-slate-300">
              💳 {counts.awaiting} aguardando pagamento
            </span>
          )}
          <span className="rounded-full bg-red-500/15 px-4 py-2 font-black text-red-300">
            🔴 {counts.pending} novo(s)
          </span>
          <span className="rounded-full bg-amber-500/15 px-4 py-2 font-black text-amber-300">
            🟡 {counts.preparing} preparando
          </span>
          <span className="rounded-full bg-emerald-500/15 px-4 py-2 font-black text-emerald-300">
            🟢 {counts.ready} pronto(s)
          </span>
          {!isSupabaseConfigured && (
            <span className="rounded-full bg-white/10 px-4 py-2 font-black text-slate-300">
              Demo local
            </span>
          )}
          <button
            type="button"
            onClick={toggleSound}
            className={`min-h-12 rounded-full px-5 font-black active:scale-95 ${
              soundOn ? "bg-mint text-neutral-950" : "border border-white/20 text-slate-200"
            }`}
          >
            {soundOn ? "🔊 Som ligado" : "🔇 Ligar som"}
          </button>
          <button
            type="button"
            onClick={() => setShowDelivered((value) => !value)}
            className="min-h-12 rounded-full border border-white/20 px-5 font-black text-slate-200 active:scale-95"
          >
            {showDelivered ? "Ocultar entregues" : "Ver entregues"}
          </button>
        </div>
      </header>

      {visible.length === 0 ? (
        <section className="mx-auto mt-16 max-w-xl rounded-3xl border border-white/10 bg-panel p-10 text-center">
          <div className="text-7xl" aria-hidden>
            😌
          </div>
          <h2 className="mt-4 text-3xl font-black">Nenhum pedido na fila</h2>
          <p className="mt-2 text-lg text-slate-300">
            Quando um cliente pedir pela mesa, o item aparece aqui na hora
            {isSupabaseConfigured ? " via Supabase Realtime." : " (modo demo: mesmo navegador)."}
          </p>
        </section>
      ) : (
        <section className="mx-auto mt-6 grid max-w-7xl gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => {
            const waitingMinutes = Math.floor((now - new Date(item.created_at).getTime()) / 60000);
            const urgent = item.status !== "delivered" && waitingMinutes > 20;
            const warning =
              item.status !== "delivered" && waitingMinutes >= 10 && waitingMinutes <= 20;
            const action = NEXT_STATUS[item.status];
            return (
              <article
                key={item.id}
                className={`flex flex-col rounded-3xl border-2 p-5 ${STATUS_STYLE[item.status]} ${
                  urgent
                    ? "shadow-[0_0_0_2px_rgba(239,68,68,.6)]"
                    : warning
                      ? "shadow-[0_0_0_2px_rgba(245,158,11,.55)]"
                      : ""
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="rounded-2xl bg-brand px-4 py-2 text-2xl font-black text-neutral-950">
                    Mesa {item.table_number}
                  </span>
                  <span
                    className={`rounded-full px-3 py-1.5 text-sm font-black ${
                      urgent
                        ? "bg-red-500 text-white"
                        : warning
                          ? "bg-amber-500 text-neutral-950"
                          : "bg-emerald-500/25 text-emerald-200"
                    }`}
                  >
                    ⏱ {elapsedLabel(item.created_at, now)}
                  </span>
                </div>
                <h2 className="mt-4 text-3xl font-black leading-tight">
                  {item.quantity}× {item.product_name}
                </h2>
                {item.notes && (
                  <p className="mt-3 rounded-2xl bg-black/30 px-4 py-3 text-lg font-bold text-amber-200">
                    📝 {item.notes}
                  </p>
                )}
                <p className="mt-3 font-bold text-slate-300">{STATUS_LABEL[item.status]}</p>
                {action && (
                  <button
                    type="button"
                    onClick={() => advance(item)}
                    className="mt-5 min-h-16 rounded-2xl bg-brand text-2xl font-black text-neutral-950 transition active:scale-[0.98]"
                  >
                    {action.label}
                  </button>
                )}
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}

export default function KdsPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  return (
    <AuthGuardWrapper params={params} area="Cozinha (KDS)">
      <KdsPageInner params={params} />
    </AuthGuardWrapper>
  );
}

function AuthGuardWrapper({
  params,
  area,
  children,
}: {
  params: Promise<{ storeSlug: string }>;
  area: string;
  children: React.ReactNode;
}) {
  const { storeSlug } = use(params);
  return (
    <AuthGuard storeSlug={storeSlug} area={area}>
      {children}
    </AuthGuard>
  );
}
