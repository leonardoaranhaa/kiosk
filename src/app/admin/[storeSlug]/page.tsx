"use client";

import AuthGuard from "@/components/AuthGuard";

import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { elapsedLabel, formatBRL, uid } from "@/lib/format";
import {
  getLocalAds,
  getLocalDevices,
  getLocalOrders,
  getLocalTabs,
  onLocalChange,
  saveLocalAds,
  saveLocalDevices,
} from "@/lib/local-store";
import { mapAd, mapDevice, mapOrderItem, mapProduct, mapStore, mapTab } from "@/lib/mappers";
import { mockProducts } from "@/lib/mock-data";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { LocalAd, OrderItem, Product, Store, Tab, TableDevice } from "@/lib/types";

const GRADIENTS = [
  { label: "Laranja", value: "from-amber-500 via-orange-600 to-red-700" },
  { label: "Verde", value: "from-emerald-500 via-teal-600 to-cyan-700" },
  { label: "Roxo", value: "from-violet-600 via-purple-700 to-indigo-800" },
  { label: "Azul", value: "from-sky-500 via-blue-600 to-indigo-700" },
  { label: "Rosa", value: "from-pink-500 via-rose-600 to-red-700" },
];

function AdminPageInner({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = use(params);
  const [store, setStore] = useState<Store | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [ads, setAds] = useState<LocalAd[]>([]);
  const [devices, setDevices] = useState<TableDevice[]>([]);
  const [customersCount, setCustomersCount] = useState(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [productForm, setProductForm] = useState({ name: "", price: "", category_id: "", image_url: "" });
  const [newCategory, setNewCategory] = useState("");
  const [auditLogs, setAuditLogs] = useState<
    { id: string; actor: string; action: string; created_at: string }[]
  >([]);
  const [now, setNow] = useState(() => Date.now());
  const [toast, setToast] = useState("");
  const [form, setForm] = useState({
    title: "",
    media_url: "",
    display_seconds: 8,
    emoji: "📣",
    gradient: GRADIENTS[0].value,
  });

  const load = useCallback(async () => {
    if (supabase) {
      const { data: storeRow } = await supabase
        .from("stores")
        .select("*")
        .eq("slug", storeSlug)
        .maybeSingle();
      if (!storeRow) {
        setTabs([]);
        setOrders([]);
        setAds([]);
        setDevices([]);
        return;
      }
      const loadedStore = mapStore(storeRow);
      setStore(loadedStore);
      const [tabsRes, ordersRes, adsRes, devicesRes, customersRes, categoriesRes, productsRes] =
        await Promise.all([
        supabase
          .from("tabs")
          .select("*")
          .eq("store_id", loadedStore.id)
          .order("opened_at", { ascending: false })
          .limit(200),
        supabase
          .from("order_items")
          .select("*")
          .eq("store_id", loadedStore.id)
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("local_ads")
          .select("*")
          .eq("store_id", loadedStore.id)
          .order("created_at"),
        supabase
          .from("tables_devices")
          .select("*")
          .eq("store_id", loadedStore.id)
          .order("table_number"),
        supabase
          .from("customers")
          .select("*", { count: "exact", head: true })
          .eq("store_id", loadedStore.id),
        supabase
          .from("categories")
          .select("*")
          .eq("store_id", loadedStore.id)
          .order("sort_order"),
        supabase.from("products").select("*").eq("store_id", loadedStore.id).order("name"),
        ]);
      const mappedDevices = (devicesRes.data ?? []).map((row: any) => mapDevice(row));
      const deviceNumber = new Map(mappedDevices.map((d) => [d.id, d.table_number]));
      const mappedTabs = (tabsRes.data ?? []).map((row: any) =>
        mapTab(row, deviceNumber.get((row as { table_id: string }).table_id) ?? "?")
      );
      const tableByTab = new Map(mappedTabs.map((t) => [t.id, t.table_number]));
      setTabs(mappedTabs);
      setOrders(
        (ordersRes.data ?? []).map((row: any) =>
          mapOrderItem(row, tableByTab.get((row as { tab_id: string }).tab_id) ?? "?")
        )
      );
      setAds((adsRes.data ?? []).map((row: any, i: number) => mapAd(row, i)));
      setDevices(mappedDevices);
      setCustomersCount(customersRes.count ?? 0);
      const { data: auditData } = await supabase
        .from("audit_logs")
        .select("id, actor, action, created_at")
        .eq("store_id", loadedStore.id)
        .order("created_at", { ascending: false })
        .limit(8);
      setAuditLogs(auditData ?? []);
      const loadedCategories = (categoriesRes.data ?? []).map((row: any) => ({
        id: row.id,
        name: row.name,
      }));
      setCategories(loadedCategories);
      const categoryName = new Map(loadedCategories.map((c) => [c.id, c.name]));
      setProducts(
        (productsRes.data ?? []).map((row: any, i: number) =>
          mapProduct(row, categoryName.get(row.category_id) ?? "Cardápio", i)
        )
      );
      return;
    }
    setTabs(getLocalTabs(storeSlug));
    setOrders(getLocalOrders(storeSlug));
    setAds(getLocalAds(storeSlug));
    setDevices(getLocalDevices(storeSlug));
    setProducts(mockProducts);
    setCategories(
      [...new Set(mockProducts.map((product) => product.category))].map((name) => ({
        id: name,
        name,
      }))
    );
  }, [storeSlug]);

  useEffect(() => {
    load();
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    if (supabase) {
      return () => clearInterval(tick);
    }
    const off = onLocalChange(load);
    const poll = setInterval(load, 5000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      off();
    };
  }, [load, storeSlug]);

  useEffect(() => {
    if (!supabase || !store) return;
    const channel = supabase
      .channel(`admin-${store.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tabs", filter: `store_id=eq.${store.id}` },
        () => load()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "order_items", filter: `store_id=eq.${store.id}` },
        () => load()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tables_devices",
          filter: `store_id=eq.${store.id}`,
        },
        () => load()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payments", filter: `store_id=eq.${store.id}` },
        () => load()
      )
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [store, load]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const metrics = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const closedToday = tabs.filter(
      (tab) =>
        tab.status === "PAID" &&
        tab.closed_at &&
        new Date(tab.closed_at).getTime() >= startOfDay.getTime()
    );
    const revenue = closedToday.reduce((sum, tab) => sum + tab.total_cents, 0);
    return {
      revenue,
      closedCount: closedToday.length,
      averageTicket: closedToday.length ? Math.round(revenue / closedToday.length) : 0,
      openTabs: tabs.filter((tab) => tab.status === "OPEN" || tab.status === "AWAITING_PAYMENT"),
      pendingOrders: orders.filter((order) => order.status === "pending").length,
      preparingOrders: orders.filter((order) => order.status === "preparing").length,
    };
  }, [tabs, orders]);

  function tabTotal(tab: Tab): number {
    const fromOrders = orders
      .filter((order) => order.tab_id === tab.id && order.status !== "cancelled")
      .reduce((sum, order) => sum + order.quantity * order.unit_price_cents, 0);
    return fromOrders > 0 ? fromOrders : tab.total_cents;
  }

  async function toggleDeviceLock(device: TableDevice) {
    const nextLocked = !device.is_locked;
    const updated = { ...device, is_locked: nextLocked };
    setDevices((current) => current.map((item) => (item.id === device.id ? updated : item)));
    if (supabase) {
      await supabase
        .from("tables_devices")
        .update({ is_locked: nextLocked })
        .eq("id", device.id);
    } else {
      saveLocalDevices(
        storeSlug,
        getLocalDevices(storeSlug).map((item) => (item.id === device.id ? updated : item))
      );
    }
    setToast(
      nextLocked
        ? `🔒 Display da Mesa ${device.table_number} bloqueado remotamente.`
        : `🔓 Display da Mesa ${device.table_number} desbloqueado.`
    );
  }

  async function createDevices() {
    if (!supabase || !store) return;
    const rows = Array.from({ length: 8 }, (_, i) => ({
      store_id: store.id,
      table_number: String(i + 1),
      device_type: "DISPLAY_TOUCH",
      is_locked: false,
    }));
    await supabase.from("tables_devices").insert(rows);
    load();
  }

  async function createAd() {
    if (!form.title.trim()) {
      setToast("Dê um título ao anúncio antes de salvar.");
      return;
    }
    const ad: LocalAd = {
      id: uid("ad"),
      store_id: store?.id ?? storeSlug,
      title: form.title.trim(),
      subtitle: "",
      cta: "Toque para pedir",
      emoji: form.emoji.trim() || "📣",
      gradient: form.gradient,
      media_url: form.media_url.trim(),
      display_seconds: Math.max(3, Number(form.display_seconds) || 8),
      is_active: true,
      expires_at: null,
      sort_order: ads.length + 1,
    };
    if (supabase && store) {
      const { data } = await supabase
        .from("local_ads")
        .insert({
          store_id: store.id,
          advertiser_name: ad.title,
          media_url: ad.media_url,
          display_seconds: ad.display_seconds,
          is_active: true,
        })
        .select()
        .single();
      if (data) setAds((current) => [...current, mapAd(data, current.length)]);
    } else {
      const next = [...getLocalAds(storeSlug), ad];
      saveLocalAds(storeSlug, next);
      setAds(next);
    }
    setForm({ title: "", media_url: "", display_seconds: 8, emoji: "📣", gradient: GRADIENTS[0].value });
    setToast("📣 Anúncio publicado no screensaver das mesas.");
  }

  async function toggleAd(ad: LocalAd) {
    const updated = { ...ad, is_active: !ad.is_active };
    setAds((current) => current.map((item) => (item.id === ad.id ? updated : item)));
    if (supabase) {
      await supabase.from("local_ads").update({ is_active: updated.is_active }).eq("id", ad.id);
    } else {
      saveLocalAds(
        storeSlug,
        getLocalAds(storeSlug).map((item) => (item.id === ad.id ? updated : item))
      );
    }
  }

  async function deleteAd(ad: LocalAd) {
    setAds((current) => current.filter((item) => item.id !== ad.id));
    if (supabase) {
      await supabase.from("local_ads").delete().eq("id", ad.id);
    } else {
      saveLocalAds(
        storeSlug,
        getLocalAds(storeSlug).filter((item) => item.id !== ad.id)
      );
    }
    setToast("Anúncio removido.");
  }

  async function toggleProduct(product: Product) {
    const updated = { ...product, is_active: !product.is_active };
    setProducts((current) => current.map((item) => (item.id === product.id ? updated : item)));
    if (supabase) {
      await supabase
        .from("products")
        .update({ is_available: updated.is_active })
        .eq("id", product.id);
    }
    setToast(
      updated.is_active
        ? `✅ ${product.name} voltou ao cardápio.`
        : `⏸️ ${product.name} saiu do cardápio (esgotado).`
    );
  }

  async function createProduct() {
    const price = Number(productForm.price.replace(",", "."));
    if (!productForm.name.trim() || !Number.isFinite(price) || price <= 0) {
      setToast("Informe nome e preço válido do produto.");
      return;
    }
    if (supabase && store) {
      const { data, error } = await supabase
        .from("products")
        .insert({
          store_id: store.id,
          category_id: productForm.category_id || categories[0]?.id || null,
          name: productForm.name.trim(),
          image_url: productForm.image_url.trim() || null,
          price,
          is_available: true,
        })
        .select()
        .single();
      if (error || !data) {
        setToast("Não consegui salvar o produto. Tente de novo.");
        return;
      }
      const categoryName =
        categories.find((category) => category.id === data.category_id)?.name ?? "Cardápio";
      setProducts((current) => [...current, mapProduct(data, categoryName, current.length)]);
    } else {
      setProducts((current) => [
        ...current,
        {
          id: uid("product"),
          store_id: storeSlug,
          category:
            categories.find((category) => category.id === productForm.category_id)?.name ??
            "Cardápio",
          category_id: productForm.category_id || null,
          name: productForm.name.trim(),
          description: "",
          price_cents: Math.round(price * 100),
          emoji: "🍽️",
          image_url: productForm.image_url.trim() || null,
          is_active: true,
          sort_order: current.length,
        },
      ]);
    }
    setProductForm({ name: "", price: "", category_id: "", image_url: "" });
    setToast("🍽️ Produto adicionado ao cardápio.");
  }

  async function createCategory() {
    if (!newCategory.trim()) return;
    if (supabase && store) {
      const { data, error } = await supabase
        .from("categories")
        .insert({ store_id: store.id, name: newCategory.trim(), sort_order: categories.length + 1 })
        .select()
        .single();
      if (error || !data) {
        setToast("Não consegui criar a categoria.");
        return;
      }
      setCategories((current) => [...current, { id: data.id, name: data.name }]);
    } else {
      setCategories((current) => [...current, { id: newCategory.trim(), name: newCategory.trim() }]);
    }
    setNewCategory("");
    setToast("🗂️ Categoria criada.");
  }

  async function togglePaymentMode() {
    if (!store) return;
    const next = store.payment_mode === "PREPAID" ? "POSTPAID" : "PREPAID";
    setStore({ ...store, payment_mode: next });
    if (supabase) {
      await supabase.from("stores").update({ payment_mode: next }).eq("id", store.id);
      await supabase.from("audit_logs").insert({
        store_id: store.id,
        actor: "admin",
        action: "payment_mode_changed",
        entity: "stores",
        entity_id: store.id,
        details: { payment_mode: next },
      });
    }
    setToast(
      next === "PREPAID"
        ? "💳 Modo pré-pago ligado: pedido só vai pra cozinha depois de pagar."
        : "🧾 Modo pós-pago ligado: comanda aberta, paga no final."
    );
  }

  return (
    <main className="min-h-dvh bg-ink px-4 py-5 text-white sm:px-6">
      <header className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-3xl">
            📊
          </span>
          <div>
            <h1 className="text-3xl font-black leading-none">Painel do dono</h1>
            <p className="mt-1 font-bold text-slate-400">{store?.name ?? storeSlug}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {!isSupabaseConfigured && (
            <span className="rounded-full bg-amber-500/15 px-4 py-2 font-black text-amber-300">
              Demo local
            </span>
          )}
          <Link
            href={`/mesa/${storeSlug}/1`}
            className="flex min-h-12 items-center rounded-full border border-white/20 px-5 font-black"
          >
            🪑 Mesa 1
          </Link>
          <Link
            href={`/kds/${storeSlug}`}
            className="flex min-h-12 items-center rounded-full bg-brand px-5 font-black text-neutral-950"
          >
            👨‍🍳 Cozinha
          </Link>
        </div>
      </header>

      <section className="mx-auto mt-6 grid max-w-7xl gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: "Faturamento de hoje", value: formatBRL(metrics.revenue), emoji: "💰" },
          { label: "Comandas fechadas hoje", value: String(metrics.closedCount), emoji: "🧾" },
          { label: "Ticket médio", value: formatBRL(metrics.averageTicket), emoji: "🎟️" },
          { label: "Clientes cadastrados", value: String(customersCount), emoji: "👥" },
          {
            label: "Pedidos na cozinha",
            value: `${metrics.pendingOrders + metrics.preparingOrders}`,
            emoji: "👨‍🍳",
          },
        ].map((metric) => (
          <article key={metric.label} className="rounded-3xl border border-white/10 bg-panel p-6">
            <div className="text-4xl" aria-hidden>
              {metric.emoji}
            </div>
            <p className="mt-3 text-4xl font-black">{metric.value}</p>
            <p className="mt-1 font-bold text-slate-400">{metric.label}</p>
          </article>
        ))}
      </section>

      <section className="mx-auto mt-6 grid max-w-7xl gap-6 xl:grid-cols-2">
        <article className="rounded-3xl border border-white/10 bg-panel p-6">
          <h2 className="text-2xl font-black">🪑 Mesas abertas ({metrics.openTabs.length})</h2>
          {metrics.openTabs.length === 0 ? (
            <p className="mt-4 rounded-2xl bg-white/5 p-5 text-slate-300">
              Nenhuma comanda aberta agora.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {metrics.openTabs.map((tab) => (
                <li
                  key={tab.id}
                  className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 px-5 py-4"
                >
                  <span className="rounded-xl bg-brand px-3 py-1.5 text-lg font-black text-neutral-950">
                    Mesa {tab.table_number}
                  </span>
                  <span className="font-bold text-slate-300">
                    aberta {elapsedLabel(tab.opened_at, now)}
                  </span>
                  <strong className="ml-auto text-xl">{formatBRL(tabTotal(tab))}</strong>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="rounded-3xl border border-red-400/20 bg-panel p-6">
          <h2 className="text-2xl font-black">🔒 Displays e bloqueio antifurto</h2>
          <p className="mt-2 text-slate-300">
            Se um display sair do Wi-Fi da loja ou for furtado, bloqueie aqui: a tela da mesa fica
            vermelha em tela cheia na hora.
          </p>
          {devices.length === 0 ? (
            <div className="mt-4 rounded-2xl bg-white/5 p-5">
              <p className="text-slate-300">Nenhum display cadastrado para esta loja.</p>
              <button
                type="button"
                onClick={createDevices}
                className="mt-4 min-h-14 rounded-2xl bg-brand px-6 font-black text-neutral-950"
              >
                Cadastrar displays das mesas 1–8
              </button>
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {devices.map((device) => (
                <div
                  key={device.id}
                  className={`rounded-2xl border p-4 ${
                    device.is_locked
                      ? "border-red-400/50 bg-red-500/10"
                      : "border-white/10 bg-white/5"
                  }`}
                >
                  <p className="font-black">{device.device_name}</p>
                  <p className={`mt-1 text-sm font-bold ${device.is_locked ? "text-red-300" : "text-emerald-300"}`}>
                    {device.is_locked ? "🔴 Bloqueado" : "🟢 Liberado"}
                    {device.battery_level != null && ` · 🔋 ${device.battery_level}%`}
                    {device.last_wifi_ssid && ` · 📶 ${device.last_wifi_ssid}`}
                  </p>
                  {device.last_ping_at && (
                    <p className="mt-1 text-xs font-bold text-slate-400">
                      Último ping {elapsedLabel(device.last_ping_at, now)}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleDeviceLock(device)}
                    className={`mt-3 min-h-12 w-full rounded-xl font-black active:scale-[0.98] ${
                      device.is_locked
                        ? "bg-mint text-neutral-950"
                        : "bg-red-600 text-white"
                    }`}
                  >
                    {device.is_locked ? "Desbloquear" : "Bloquear remotamente"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="mx-auto mt-6 grid max-w-7xl gap-6 xl:grid-cols-2">
        <article className="rounded-3xl border border-white/10 bg-panel p-6">
          <h2 className="text-2xl font-black">💳 Modo de pagamento</h2>
          <p className="mt-2 text-slate-300">
            {store?.payment_mode === "PREPAID"
              ? "Pré-pago (trailer de rua): o pedido só cai na cozinha depois do Pix/NFC aprovado. Zero calote."
              : "Pós-pago (bar/espetinho): comanda aberta a noite toda, cliente paga no final."}
          </p>
          <button
            type="button"
            onClick={togglePaymentMode}
            className="mt-4 min-h-14 rounded-2xl bg-brand px-6 font-black text-neutral-950 active:scale-[0.98]"
          >
            Mudar para {store?.payment_mode === "PREPAID" ? "pós-pago" : "pré-pago"}
          </button>
        </article>
        <article className="rounded-3xl border border-white/10 bg-panel p-6">
          <h2 className="text-2xl font-black">🕵️ Auditoria recente</h2>
          {auditLogs.length === 0 ? (
            <p className="mt-3 text-slate-300">Nenhum evento registrado ainda.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm font-bold text-slate-300">
              {auditLogs.map((log) => (
                <li key={log.id} className="flex justify-between gap-3 rounded-xl bg-white/5 px-4 py-2.5">
                  <span>
                    {log.actor} · {log.action}
                  </span>
                  <span className="text-slate-500">
                    {new Date(log.created_at).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>

      <section className="mx-auto mt-6 max-w-7xl rounded-3xl border border-white/10 bg-panel p-6">
        <h2 className="text-2xl font-black">🍽️ Cardápio ({products.length} produtos)</h2>
        <p className="mt-2 text-slate-300">
          Pause um item quando esgotar: ele some da tela das mesas na hora.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => (
            <div
              key={product.id}
              className={`flex items-center gap-3 rounded-2xl bg-white/5 p-4 ${
                product.is_active ? "" : "opacity-45 saturate-0"
              }`}
            >
              <span className="text-4xl" aria-hidden>
                {product.emoji}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-black">{product.name}</p>
                <p className="text-sm font-bold text-slate-400">
                  {product.category} · {formatBRL(product.price_cents)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleProduct(product)}
                className="min-h-12 shrink-0 rounded-xl bg-white px-4 font-black text-neutral-950 active:scale-95"
              >
                {product.is_active ? "Esgotou" : "Voltar"}
              </button>
            </div>
          ))}
          {products.length === 0 && (
            <p className="rounded-2xl bg-white/5 p-5 text-slate-300">Nenhum produto cadastrado.</p>
          )}
        </div>
        <div className="mt-6 grid gap-3 border-t border-white/10 pt-5 md:grid-cols-[1fr_160px_220px_auto]">
          <input
            value={productForm.name}
            onChange={(event) => setProductForm({ ...productForm, name: event.target.value })}
            placeholder="Novo produto (ex.: X-Bacon da Casa)"
            className="min-h-14 rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none placeholder:text-slate-600 focus:border-brand"
          />
          <input
            value={productForm.price}
            onChange={(event) => setProductForm({ ...productForm, price: event.target.value })}
            placeholder="Preço (ex.: 24,90)"
            inputMode="decimal"
            className="min-h-14 rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none placeholder:text-slate-600 focus:border-brand"
          />
          <select
            value={productForm.category_id}
            onChange={(event) =>
              setProductForm({ ...productForm, category_id: event.target.value })
            }
            className="min-h-14 rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none focus:border-brand"
          >
            <option value="">Categoria…</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          <input
            value={productForm.image_url}
            onChange={(event) =>
              setProductForm({ ...productForm, image_url: event.target.value })
            }
            placeholder="URL da foto do produto (opcional)"
            className="min-h-14 rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none placeholder:text-slate-600 focus:border-brand md:col-span-3"
          />
          <button
            type="button"
            onClick={createProduct}
            className="min-h-14 rounded-2xl bg-brand px-6 font-black text-neutral-950 active:scale-[0.98]"
          >
            Adicionar
          </button>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
          <input
            value={newCategory}
            onChange={(event) => setNewCategory(event.target.value)}
            placeholder="Nova categoria (ex.: Espetinhos)"
            className="min-h-14 rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none placeholder:text-slate-600 focus:border-brand"
          />
          <button
            type="button"
            onClick={createCategory}
            className="min-h-14 rounded-2xl border border-white/20 px-6 font-black active:scale-[0.98]"
          >
            Criar categoria
          </button>
        </div>
      </section>

      <section className="mx-auto mt-6 grid max-w-7xl gap-6 pb-10 xl:grid-cols-[minmax(0,1fr)_420px]">
        <article className="rounded-3xl border border-white/10 bg-panel p-6">
          <h2 className="text-2xl font-black">📣 Anúncios locais (screensaver)</h2>
          <p className="mt-2 text-slate-300">
            Aparecem em tela cheia nas mesas após 60 segundos sem toque. É o espaço que você pode
            vender para comércios vizinhos.
          </p>
          <div className="mt-5 space-y-3">
            {ads.map((ad) => (
              <div
                key={ad.id}
                className={`flex flex-wrap items-center gap-4 rounded-2xl bg-gradient-to-br ${ad.gradient} p-5 ${
                  ad.is_active ? "" : "opacity-45 saturate-0"
                }`}
              >
                <span className="text-5xl" aria-hidden>
                  {ad.emoji}
                </span>
                <div className="min-w-52 flex-1">
                  <p className="text-xl font-black leading-tight">{ad.title}</p>
                  <p className="text-white/85">⏱ {ad.display_seconds}s em tela{ad.media_url ? " · com mídia" : " · só texto"}{ad.expires_at ? ` · expira em ${new Date(ad.expires_at).toLocaleDateString("pt-BR")}` : ""}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => toggleAd(ad)}
                    className="min-h-12 rounded-xl bg-white px-4 font-black text-neutral-950 active:scale-95"
                  >
                    {ad.is_active ? "Pausar" : "Ativar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteAd(ad)}
                    className="min-h-12 rounded-xl bg-black/40 px-4 font-black text-white active:scale-95"
                  >
                    Excluir
                  </button>
                </div>
              </div>
            ))}
            {ads.length === 0 && (
              <p className="rounded-2xl bg-white/5 p-5 text-slate-300">
                Nenhum anúncio cadastrado ainda.
              </p>
            )}
          </div>
        </article>

        <article className="h-fit rounded-3xl border border-white/10 bg-panel p-6">
          <h2 className="text-2xl font-black">Novo anúncio</h2>
          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-sm font-black uppercase tracking-wide text-slate-400">
                Título
              </span>
              <input
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="Ex.: Barbearia do Zé — corte R$ 30"
                className="min-h-14 w-full rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none placeholder:text-slate-600 focus:border-brand"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-black uppercase tracking-wide text-slate-400">
                URL da mídia (imagem/vídeo, opcional)
              </span>
              <input
                value={form.media_url}
                onChange={(event) => setForm({ ...form, media_url: event.target.value })}
                placeholder="https://.../anuncio.jpg ou .mp4"
                inputMode="url"
                className="min-h-14 w-full rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none placeholder:text-slate-600 focus:border-brand"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-black uppercase tracking-wide text-slate-400">
                Tempo em tela (segundos)
              </span>
              <input
                type="number"
                min={3}
                max={60}
                value={form.display_seconds}
                onChange={(event) =>
                  setForm({ ...form, display_seconds: Number(event.target.value) })
                }
                className="min-h-14 w-full rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none focus:border-brand"
              />
            </label>
            <div className="grid grid-cols-[96px_1fr] gap-3">
              <label className="block">
                <span className="mb-1.5 block text-sm font-black uppercase tracking-wide text-slate-400">
                  Emoji
                </span>
                <input
                  value={form.emoji}
                  onChange={(event) => setForm({ ...form, emoji: event.target.value })}
                  className="min-h-14 w-full rounded-2xl border border-white/10 bg-ink px-4 text-center text-2xl text-white outline-none focus:border-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-black uppercase tracking-wide text-slate-400">
                  Cor
                </span>
                <select
                  value={form.gradient}
                  onChange={(event) => setForm({ ...form, gradient: event.target.value })}
                  className="min-h-14 w-full rounded-2xl border border-white/10 bg-ink px-4 text-lg text-white outline-none focus:border-brand"
                >
                  {GRADIENTS.map((gradient) => (
                    <option key={gradient.value} value={gradient.value}>
                      {gradient.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div
              className={`rounded-2xl bg-gradient-to-br ${form.gradient} p-5 text-center`}
              aria-label="Prévia do anúncio"
            >
              <div className="text-5xl" aria-hidden>
                {form.emoji || "📣"}
              </div>
              <p className="mt-2 text-xl font-black">{form.title || "Título do anúncio"}</p>
              <p className="text-white/85">⏱ {form.display_seconds || 8}s em tela{form.media_url ? " · com mídia" : ""}</p>
            </div>
            <button
              type="button"
              onClick={createAd}
              className="min-h-16 w-full rounded-2xl bg-brand text-xl font-black text-neutral-950 active:scale-[0.98]"
            >
              Publicar anúncio
            </button>
          </div>
        </article>
      </section>

      {toast && (
        <div className="fixed inset-x-4 bottom-5 z-50 mx-auto max-w-xl rounded-2xl bg-mint px-6 py-4 text-center text-lg font-black text-neutral-950 shadow-2xl">
          {toast}
        </div>
      )}
    </main>
  );
}

export default function AdminPage({ params }: { params: Promise<{ storeSlug: string }> }) {
  return (
    <AuthGuardWrapper params={params} area="Painel do dono">
      <AdminPageInner params={params} />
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
