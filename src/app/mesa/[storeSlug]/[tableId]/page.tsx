"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import DeviceLock from "@/components/DeviceLock";
import KioskGuard from "@/components/KioskGuard";
import Screensaver from "@/components/Screensaver";
import { formatBRL, maskIdentifier, onlyDigits, uid } from "@/lib/format";
import {
  appendLocalOrders,
  getLocalAds,
  isDeviceLockedLocally,
  onLocalChange,
  upsertLocalTab,
} from "@/lib/local-store";
import { mockProducts } from "@/lib/mock-data";
import {
  mapAd,
  mapCustomer,
  mapDevice,
  mapOrderItem,
  mapProduct,
  mapStore,
  mapTab,
  toReais,
} from "@/lib/mappers";
import {
  backoffMs,
  enqueueOrder,
  flushQueue,
  loadQueue,
  postOrder,
} from "@/lib/offline-queue";
import { productImages } from "@/lib/product-images";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type {
  Customer,
  LocalAd,
  OrderItem,
  PaymentMethod,
  Product,
  Store,
  Tab,
  TableDevice,
} from "@/lib/types";

type Step = "identify" | "menu" | "checkout" | "done";

interface CartLine {
  product: Product;
  quantity: number;
  notes: string;
}

interface PaidSummary {
  method: PaymentMethod;
  subtotalCents: number;
  cashbackUsedCents: number;
  totalPaidCents: number;
  cashbackEarnedCents: number;
}

const IDLE_MS = 60_000;

function PixQrMock({ code }: { code: string }) {
  const cells = useMemo(() => {
    const size = 25;
    let seed = 0;
    for (let i = 0; i < code.length; i++) seed = (seed * 31 + code.charCodeAt(i)) >>> 0;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const inFinder = (x: number, y: number) =>
      (x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8);
    const finderOn = (x: number, y: number) => {
      const lx = x >= size - 8 ? x - (size - 7) : x;
      const ly = y >= size - 8 ? y - (size - 7) : y;
      if (lx < 0 || ly < 0 || lx > 6 || ly > 6) return false;
      return lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4);
    };
    return Array.from({ length: size * size }, (_, i) => {
      const x = i % size;
      const y = Math.floor(i / size);
      return inFinder(x, y) ? finderOn(x, y) : random() > 0.52;
    });
  }, [code]);

  return (
    <div
      className="mx-auto grid w-56 max-w-full grid-cols-[repeat(25,minmax(0,1fr))] rounded-2xl bg-white p-4"
      role="img"
      aria-label="QR Code PIX de demonstração"
    >
      {cells.map((on, i) => (
        <span key={i} className={`aspect-square ${on ? "bg-neutral-950" : "bg-white"}`} />
      ))}
    </div>
  );
}

export default function MesaPage({
  params,
}: {
  params: Promise<{ storeSlug: string; tableId: string }>;
}) {
  const { storeSlug, tableId } = use(params);

  const [step, setStep] = useState<Step>("identify");
  const [products, setProducts] = useState<Product[]>([]);
  const [ads, setAds] = useState<LocalAd[]>([]);
  const [locked, setLocked] = useState(false);
  const [idle, setIdle] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [cpf, setCpf] = useState("");
  const [store, setStore] = useState<Store | null>(null);
  const [device, setDevice] = useState<TableDevice | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [category, setCategory] = useState("Todos");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [sentItems, setSentItems] = useState<OrderItem[]>([]);
  const [useCashback, setUseCashback] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("PIX");
  const [nfcState, setNfcState] = useState<"idle" | "processing" | "approved">("idle");
  const [pixCharge, setPixCharge] = useState<{
    payload: string;
    mock: boolean;
    qrImage: string | null;
  } | null>(null);
  const [paidSummary, setPaidSummary] = useState<PaidSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);
  const [online, setOnline] = useState(true);
  const paymentKeyRef = useRef<string | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const storeName = useMemo(
    () =>
      store?.name ??
      storeSlug
        .split("-")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" "),
    [store, storeSlug]
  );
  const cashbackPercentage = store?.cashback_percentage ?? 5;

  const categories = useMemo(
    () => ["Todos", ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );
  const visibleProducts = useMemo(
    () => (category === "Todos" ? products : products.filter((p) => p.category === category)),
    [products, category]
  );
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = cart.reduce((sum, line) => sum + line.quantity * line.product.price_cents, 0);
  const sentTotal = sentItems.reduce((sum, item) => sum + item.quantity * item.unit_price_cents, 0);
  const cashbackBalance = customer?.cashback_balance_cents ?? 0;
  const cashbackApplied = useCashback ? Math.min(cashbackBalance, sentTotal) : 0;
  const totalDue = Math.max(0, sentTotal - cashbackApplied);
  const pixCode =
    pixCharge?.payload ??
    `00020101021226880014BR.GOV.BCB.PIX0136kiosk-${storeSlug}-mesa-${tableId}52040000530398654${String(
      totalDue
    ).padStart(10, "0")}5802BR5905KIOSK6006BAURU62070503***6304MOCK`;

  const resetIdleTimer = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setIdle(true), IDLE_MS);
  }, []);

  // Heartbeat antifurto: avisa o servidor que este display está vivo
  // (bateria + último ping aparecem no painel do dono).
  useEffect(() => {
    let cancelled = false;
    const ping = async () => {
      let batteryLevel: number | undefined;
      try {
        const nav = navigator as Navigator & {
          getBattery?: () => Promise<{ level: number }>;
        };
        if (nav.getBattery) {
          const battery = await nav.getBattery();
          batteryLevel = Math.round(battery.level * 100);
        }
      } catch {
        // sem Battery API (ex.: iOS): manda só o ping
      }
      if (cancelled) return;
      fetch("/api/devices/ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeSlug, tableNumber: tableId, batteryLevel }),
      }).catch(() => {});
    };
    ping();
    const timer = setInterval(ping, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [storeSlug, tableId]);

  // Fila offline-first: reenvia pedidos salvos quando a rede voltar.
  useEffect(() => {
    setOnline(navigator.onLine);
    setQueuedCount(loadQueue().length);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const tryFlush = async () => {
      const { sent, remaining } = await flushQueue();
      if (cancelled) return;
      setQueuedCount(remaining.length);
      if (sent > 0) setToast("📡 Pedido enviado para a cozinha!");
      if (remaining.length > 0) {
        timer = setTimeout(tryFlush, backoffMs(remaining[0].attempts));
      }
    };
    const onOnline = () => {
      setOnline(true);
      tryFlush();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    tryFlush();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    resetIdleTimer();
    const activity = () => {
      setIdle(false);
      resetIdleTimer();
    };
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    return () => {
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [resetIdleTimer]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const forceLocked = new URLSearchParams(window.location.search).get("locked") === "1";
      if (forceLocked) setLocked(true);

      if (supabase) {
        const { data: storeRow } = await supabase
          .from("stores")
          .select("*")
          .eq("slug", storeSlug)
          .eq("is_active", true)
          .maybeSingle();
        if (cancelled) return;
        if (!storeRow) {
          setError(`Loja "${storeSlug}" não encontrada no Supabase. Confira o slug da URL.`);
          setProducts([]);
          setAds([]);
          return;
        }
        const loadedStore = mapStore(storeRow);
        setStore(loadedStore);
        const [categoriesRes, productsRes, adsRes, deviceRes] = await Promise.all([
          supabase.from("categories").select("*").eq("store_id", loadedStore.id).order("sort_order"),
          supabase
            .from("products")
            .select("*")
            .eq("store_id", loadedStore.id)
            .eq("is_available", true)
            .order("created_at"),
          supabase
            .from("local_ads")
            .select("*")
            .eq("store_id", loadedStore.id)
            .eq("is_active", true)
            .order("created_at"),
          supabase
            .from("tables_devices")
            .select("*")
            .eq("store_id", loadedStore.id)
            .eq("table_number", tableId)
            .maybeSingle(),
        ]);
        if (cancelled) return;
        const categoryNames = new Map(
          (categoriesRes.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name])
        );
        setProducts(
          (productsRes.data ?? []).map((row: any, i: number) =>
            mapProduct(row, categoryNames.get((row as { category_id: string }).category_id) ?? "Cardápio", i)
          )
        );
        const nowIso = new Date().toISOString();
        setAds(
          (adsRes.data ?? [])
            .map((row: any, i: number) => mapAd(row, i))
            .filter((ad: LocalAd) => !ad.expires_at || ad.expires_at > nowIso)
        );
        if (deviceRes.data) {
          const loadedDevice = mapDevice(deviceRes.data);
          setDevice(loadedDevice);
          if (!forceLocked) setLocked(loadedDevice.is_locked);
        }
        return;
      }

      if (cancelled) return;
      setProducts(mockProducts.map((p) => ({ ...p, store_id: storeSlug })));
      setAds(getLocalAds(storeSlug));
      if (!forceLocked) setLocked(isDeviceLockedLocally(storeSlug, tableId));
    }

    load();

    if (supabase) {
      return () => {
        cancelled = true;
      };
    }

    const off = onLocalChange(() => {
      setAds(getLocalAds(storeSlug));
      setLocked(isDeviceLockedLocally(storeSlug, tableId));
    });
    const poll = setInterval(() => setLocked(isDeviceLockedLocally(storeSlug, tableId)), 5000);
    return () => {
      cancelled = true;
      off();
      clearInterval(poll);
    };
  }, [storeSlug, tableId]);

  useEffect(() => {
    if (!supabase || !store) return;
    const channel = supabase
      .channel(`device-lock-${store.id}-${tableId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tables_devices",
          filter: `store_id=eq.${store.id}`,
        },
        (payload) => {
          const row = payload.new as { table_number?: string; is_locked?: boolean };
          if (row.table_number === tableId) setLocked(Boolean(row.is_locked));
        }
      )
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [store, tableId]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  async function openTab() {
    const digits = onlyDigits(identifier);
    const cpfDigits = onlyDigits(cpf);
    if (digits.length < 10) {
      setError("Digite seu WhatsApp com DDD para abrir a comanda.");
      return;
    }
    if (cpfDigits.length > 0 && cpfDigits.length !== 11) {
      setError("O CPF é opcional, mas se preencher precisa ter 11 dígitos.");
      return;
    }
    if (supabase && !store) {
      setError("A loja ainda não carregou. Aguarde um instante e tente de novo.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let nextCustomer: Customer;
      let nextTab: Tab;

      if (supabase && store) {
        const existing = await supabase
          .from("customers")
          .select("*")
          .eq("store_id", store.id)
          .eq("whatsapp", digits)
          .maybeSingle();
        if (existing.data) {
          nextCustomer = mapCustomer(existing.data);
          await supabase
            .from("customers")
            .update({
              last_visit_at: new Date().toISOString(),
              ...(cpfDigits ? { cpf: cpfDigits } : {}),
            })
            .eq("id", nextCustomer.id);
        } else {
          const inserted = await supabase
            .from("customers")
            .insert({
              store_id: store.id,
              whatsapp: digits,
              cpf: cpfDigits || null,
              cashback_balance: 0,
            })
            .select()
            .single();
          if (inserted.error) throw inserted.error;
          nextCustomer = mapCustomer(inserted.data);
        }
        const tabInsert = await supabase
          .from("tabs")
          .insert({
            store_id: store.id,
            table_id: device?.id ?? null,
            customer_id: nextCustomer.id,
            status: "OPEN",
          })
          .select()
          .single();
        if (tabInsert.error) throw tabInsert.error;
        nextTab = mapTab(tabInsert.data, tableId);
      } else {
        nextCustomer = {
          id: `customer-${digits}`,
          store_id: storeSlug,
          whatsapp: digits,
          cpf: cpfDigits || null,
          name: null,
          cashback_balance_cents: 750,
          total_orders: 0,
        };
        nextTab = {
          id: uid("tab"),
          store_id: storeSlug,
          table_device_id: null,
          table_number: tableId,
          customer_id: nextCustomer.id,
          status: "OPEN",
          subtotal_cents: 0,
          cashback_used_cents: 0,
          total_cents: 0,
          opened_at: new Date().toISOString(),
          closed_at: null,
        };
        upsertLocalTab(storeSlug, nextTab);
      }

      setCustomer(nextCustomer);
      setTab(nextTab);
      setStep("menu");
      setToast(
        nextCustomer.cashback_balance_cents > 0
          ? `Comanda aberta! Você tem ${formatBRL(nextCustomer.cashback_balance_cents)} de cashback.`
          : "Comanda aberta! Bom apetite."
      );
    } catch {
      setError("Não consegui abrir a comanda agora. Confira a conexão e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  function changeQuantity(product: Product, delta: number) {
    setCart((current) => {
      const line = current.find((item) => item.product.id === product.id);
      if (!line) {
        return delta > 0 ? [...current, { product, quantity: 1, notes: "" }] : current;
      }
      const quantity = line.quantity + delta;
      if (quantity <= 0) return current.filter((item) => item.product.id !== product.id);
      return current.map((item) =>
        item.product.id === product.id ? { ...item, quantity } : item
      );
    });
  }

  function setNotes(productId: string, notes: string) {
    setCart((current) =>
      current.map((line) => (line.product.id === productId ? { ...line, notes } : line))
    );
  }

  async function sendCartToKitchen(): Promise<OrderItem[]> {
    if (!tab || cart.length === 0) return [];
    const now = new Date().toISOString();
    const items: OrderItem[] = cart.map((line) => ({
      id: uid("item"),
      tab_id: tab.id,
      store_id: tab.store_id,
      table_number: tableId,
      product_id: supabase ? line.product.id : null,
      product_name: line.product.name,
      quantity: line.quantity,
      unit_price_cents: line.product.price_cents,
      notes: line.notes.trim(),
      status: "pending",
      created_at: now,
      updated_at: now,
    }));

    if (supabase) {
      const clientRequestId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : uid("req");
      const order = {
        clientRequestId,
        tabId: tab.id,
        items: cart.map((line) => ({
          productId: line.product.id,
          quantity: line.quantity,
          notes: line.notes.trim() || undefined,
        })),
      };
      const prepaid = store?.payment_mode === "PREPAID";
      try {
        const result = await postOrder({ ...order, createdAt: Date.now(), attempts: 0 });
        const saved = (result.items ?? []).map((row: any) => mapOrderItem(row, tableId));
        const finalItems =
          saved.length > 0
            ? saved
            : items.map((item) => ({
                ...item,
                status: prepaid ? ("awaiting_payment" as const) : item.status,
              }));
        setSentItems((current) => [...current, ...finalItems]);
        setCart([]);
        return finalItems;
      } catch {
        // Sem rede: salva na fila local e reenvia sozinho quando voltar.
        const queue = enqueueOrder(order);
        setQueuedCount(queue.length);
        const optimistic = items.map((item) => ({
          ...item,
          status: prepaid ? ("awaiting_payment" as const) : item.status,
        }));
        setSentItems((current) => [...current, ...optimistic]);
        setCart([]);
        setToast("📡 Sem rede agora: pedido salvo e será enviado automaticamente.");
        return optimistic;
      }
    }

    appendLocalOrders(storeSlug, items);
    setSentItems((current) => [...current, ...items]);
    setCart([]);
    return items;
  }

  async function handleSendOrder() {
    setBusy(true);
    setError("");
    try {
      await sendCartToKitchen();
      if (store?.payment_mode === "PREPAID") {
        setToast("Pedido registrado! Pague para liberar na cozinha. 💳");
        setStep("checkout");
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        setToast("Pedido enviado para a cozinha! 👨‍🍳");
      }
    } catch {
      setError("Não consegui enviar o pedido. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckout() {
    setBusy(true);
    setError("");
    try {
      if (cart.length > 0) await sendCartToKitchen();
      setStep("checkout");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("Não consegui enviar os itens antes de fechar a conta.");
    } finally {
      setBusy(false);
    }
  }

  async function completePayment(method: PaymentMethod) {
    if (!tab || !customer || busy) return;
    setBusy(true);
    setError("");
    // Chave de idempotência estável por comanda: clique duplo não duplica.
    if (!paymentKeyRef.current) {
      paymentKeyRef.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : uid("pay");
    }
    let server = {
      subtotalCents: sentTotal,
      cashbackUsedCents: cashbackApplied,
      totalPaidCents: totalDue,
      cashbackEarnedCents: Math.floor((totalDue * cashbackPercentage) / 100),
    };
    try {
      if (supabase) {
        const response = await fetch("/api/payments/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tabId: tab.id,
            method,
            idempotencyKey: paymentKeyRef.current,
            useCashback,
            qrCodePayload: method === "PIX" ? pixCode : null,
          }),
        });
        if (!response.ok) throw new Error("pagamento recusado");
        const data = await response.json();
        if (typeof data.total === "number") {
          server = {
            subtotalCents: Math.round(data.subtotal * 100),
            cashbackUsedCents: Math.round(data.cashback_used * 100),
            totalPaidCents: Math.round(data.total * 100),
            cashbackEarnedCents: Math.round(data.cashback_earned * 100),
          };
        }
      } else {
        upsertLocalTab(storeSlug, {
          ...tab,
          status: "PAID",
          subtotal_cents: sentTotal,
          cashback_used_cents: cashbackApplied,
          total_cents: totalDue,
          closed_at: new Date().toISOString(),
        });
      }
    } catch {
      setError(
        "Não consegui confirmar o pagamento. Confira a conexão e toque em pagar de novo — não será cobrado em dobro."
      );
      setBusy(false);
      return;
    }
    setSentItems((current) =>
      current.map((item) =>
        item.status === "awaiting_payment" ? { ...item, status: "pending" as const } : item
      )
    );
    setCustomer({
      ...customer,
      cashback_balance_cents:
        cashbackBalance - server.cashbackUsedCents + server.cashbackEarnedCents,
      total_orders: customer.total_orders + 1,
    });
    setPaidSummary({ method, ...server });
    setStep("done");
    setBusy(false);
    window.scrollTo({ top: 0 });
  }

  // Polling de contingência no checkout: se o pagamento confirmar por fora
  // (webhook), a tela fecha mesmo com o WebSocket oscilando.
  useEffect(() => {
    if (step !== "checkout" || !supabase || !tab) return;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/payments/status?tabId=${tab.id}`);
        const data = await response.json();
        if (data.status === "PAID") {
          setToast("✅ Pagamento confirmado!");
          setPaidSummary({
            method: paymentMethod,
            subtotalCents: sentTotal,
            cashbackUsedCents: cashbackApplied,
            totalPaidCents: totalDue,
            cashbackEarnedCents: Math.floor((totalDue * cashbackPercentage) / 100),
          });
          setStep("done");
        }
      } catch {
        // rede oscilando: tenta de novo em 5s
      }
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, tab?.id]);

  // Gera a cobrança Pix no servidor ao abrir o checkout: com gateway
  // configurado vem o copia-e-cola real; sem gateway, payload mock.
  useEffect(() => {
    if (step !== "checkout" || paymentMethod !== "PIX" || !tab || totalDue <= 0) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/payments/pix", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storeSlug,
            tabId: tab.id,
            amountCents: totalDue,
            cashbackCents: cashbackApplied,
          }),
        });
        const data = await response.json();
        if (cancelled || !data.qrCodePayload) return;
        let qrImage: string | null = null;
        try {
          const QRCode = (await import("qrcode")).default;
          qrImage = await QRCode.toDataURL(data.qrCodePayload, {
            width: 320,
            margin: 1,
          });
        } catch {
          qrImage = null;
        }
        if (!cancelled)
          setPixCharge({ payload: data.qrCodePayload, mock: Boolean(data.mock), qrImage });
      } catch {
        // sem rede: mantém o payload local e o botão de confirmação demo
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, paymentMethod, tab?.id]);

  // Tela final se libera sozinha: próximo cliente sem depender de toque.
  useEffect(() => {
    if (step !== "done") return;
    const timer = setTimeout(() => resetForNextCustomer(), 30_000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function simulateNfc() {
    setNfcState("processing");
    setTimeout(() => {
      setNfcState("approved");
      setTimeout(() => completePayment("NFC_CARD"), 700);
    }, 1500);
  }

  function resetForNextCustomer() {
    setStep("identify");
    setIdentifier("");
    setCpf("");
    setCustomer(null);
    setTab(null);
    setCart([]);
    setSentItems([]);
    setPaidSummary(null);
    setNfcState("idle");
    setUseCashback(true);
    setCategory("Todos");
    paymentKeyRef.current = null;
  }

  if (locked) return <DeviceLock storeSlug={storeSlug} tableId={tableId} />;

  return (
    <main className="min-h-dvh bg-ink text-white">
      {idle && <Screensaver ads={ads} onDismiss={() => setIdle(false)} />}
      <KioskGuard
        onTamper={(event) => {
          if (supabase && store) {
            supabase
              .from("audit_logs")
              .insert({
                store_id: store.id,
                actor: `mesa-${tableId}`,
                action: event,
                entity: "tables_devices",
                details: { table_number: tableId },
              })
              .then(() => {});
          }
        }}
      />
      {(!online || queuedCount > 0) && (
        <div className="sticky top-0 z-50 bg-amber-500 px-4 py-3 text-center font-black text-neutral-950">
          📡 {online ? "Reenviando pedido salvo..." : "Sem internet no momento."}
          {queuedCount > 0 &&
            ` ${queuedCount} pedido(s) aguardando rede para enviar à cozinha — não feche esta tela.`}
        </div>
      )}

      <header className="sticky top-0 z-40 border-b border-white/10 bg-ink/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand text-2xl">
              🍔
            </span>
            <div>
              <p className="text-lg font-black leading-tight">{storeName}</p>
              <p className="text-sm font-bold text-brand">Mesa {tableId}</p>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!isSupabaseConfigured && (
              <span className="rounded-full bg-amber-500/15 px-3 py-1.5 text-xs font-black uppercase tracking-wide text-amber-300">
                Demo
              </span>
            )}
            {customer && (
              <span className="rounded-full bg-emerald-500/15 px-4 py-2 text-sm font-black text-emerald-300">
                💸 Cashback {formatBRL(cashbackBalance)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setIdle(true)}
              className="min-h-11 rounded-full border border-white/15 px-4 text-sm font-bold text-slate-200 active:scale-95"
            >
              📣 Anúncios
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
          <p className="rounded-2xl border border-red-400/30 bg-red-500/15 px-5 py-4 font-bold text-red-200">
            {error}
          </p>
        </div>
      )}

      {step === "identify" && (
        <section className="mx-auto flex max-w-2xl flex-col px-5 py-10 sm:py-16">
          <div className="text-center">
            <div className="text-7xl" aria-hidden>
              👋
            </div>
            <h1 className="mt-5 text-4xl font-black leading-tight sm:text-5xl">
              Bem-vindo à Mesa {tableId}!
            </h1>
            <p className="mt-3 text-lg text-slate-300">
              Informe seu WhatsApp para abrir a comanda, ver seu cashback e pedir sem esperar o
              garçom. O CPF é opcional.
            </p>
          </div>

          <label className="mt-9 block">
            <span className="mb-2 block text-sm font-black uppercase tracking-wide text-slate-400">
              📱 Seu WhatsApp com DDD
            </span>
            <input
              value={identifier}
              onChange={(event) => setIdentifier(maskIdentifier(event.target.value))}
              inputMode="numeric"
              autoComplete="tel"
              placeholder="(14) 98110-4964"
              className="min-h-20 w-full rounded-3xl border-2 border-white/15 bg-panel px-6 text-center text-3xl font-black tracking-wide text-white outline-none placeholder:text-slate-600 focus:border-brand"
            />
          </label>

          <label className="mt-4 block">
            <span className="mb-2 block text-sm font-black uppercase tracking-wide text-slate-400">
              🪪 CPF (opcional, para nota/cashback)
            </span>
            <input
              value={cpf}
              onChange={(event) => setCpf(maskIdentifier(event.target.value))}
              inputMode="numeric"
              placeholder="123.456.789-00"
              className="min-h-16 w-full rounded-3xl border-2 border-white/10 bg-panel px-6 text-center text-2xl font-black tracking-wide text-white outline-none placeholder:text-slate-600 focus:border-brand"
            />
          </label>

          <button
            type="button"
            disabled={busy}
            onClick={openTab}
            className="mt-6 min-h-20 rounded-3xl bg-brand text-2xl font-black text-neutral-950 shadow-glow transition active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? "Abrindo comanda..." : "Abrir minha comanda →"}
          </button>
          <p className="mt-4 text-center text-sm text-slate-500">
            Você ganha {cashbackPercentage}% de cashback em toda comanda paga.
            {!isSupabaseConfigured && " No modo demo, seu saldo inicial é R$ 7,50."}
          </p>
        </section>
      )}

      {step === "menu" && (
        <section className="mx-auto grid max-w-7xl gap-6 px-4 pb-32 pt-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_390px] lg:pb-10">
          <div>
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setCategory(item)}
                  className={`min-h-14 shrink-0 rounded-full px-6 text-lg font-black transition ${
                    category === item
                      ? "bg-brand text-neutral-950"
                      : "border border-white/15 bg-panel text-slate-200"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>

            {visibleProducts.length === 0 ? (
              <p className="mt-10 rounded-3xl bg-panel p-8 text-center text-lg text-slate-300">
                Nenhum produto ativo nesta loja ainda.
              </p>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {visibleProducts.map((product) => {
                  const line = cart.find((item) => item.product.id === product.id);
                  return (
                    <article
                      key={product.id}
                      className="flex flex-col overflow-hidden rounded-3xl border border-white/10 bg-panel"
                    >
                      <div className="relative">
                        {product.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={productImages[product.image_url] ?? product.image_url}
                            alt={product.name}
                            loading="lazy"
                            className="h-48 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-48 w-full items-center justify-center bg-ink text-8xl" aria-hidden>
                            {product.emoji}
                          </div>
                        )}
                        <span className="absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs font-black uppercase tracking-wide text-white">
                          {product.category}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col p-5">
                      <h2 className="mt-4 text-2xl font-black leading-tight">{product.name}</h2>
                      <p className="mt-2 flex-1 text-slate-300">{product.description}</p>
                      <p className="mt-4 text-3xl font-black text-brand">
                        {formatBRL(product.price_cents)}
                      </p>
                      {line ? (
                        <div className="mt-4 grid grid-cols-[64px_1fr_64px] items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Diminuir ${product.name}`}
                            onClick={() => changeQuantity(product, -1)}
                            className="min-h-16 rounded-2xl bg-white/10 text-3xl font-black active:scale-95"
                          >
                            −
                          </button>
                          <span className="text-center text-2xl font-black">{line.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Aumentar ${product.name}`}
                            onClick={() => changeQuantity(product, 1)}
                            className="min-h-16 rounded-2xl bg-brand text-3xl font-black text-neutral-950 active:scale-95"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => changeQuantity(product, 1)}
                          className="mt-4 min-h-16 rounded-2xl bg-brand text-xl font-black text-neutral-950 transition active:scale-[0.98]"
                        >
                          Adicionar +
                        </button>
                      )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside
            id="carrinho"
            className="h-fit rounded-3xl border border-white/10 bg-panel p-5 lg:sticky lg:top-24"
          >
            <h2 className="text-2xl font-black">🧾 Sua comanda</h2>

            {sentItems.length > 0 && (
              <div className="mt-4 rounded-2xl bg-emerald-500/10 p-4">
                <p className="font-black text-emerald-300">Já enviado para a cozinha</p>
                <ul className="mt-2 space-y-1 text-slate-200">
                  {sentItems.map((item) => (
                    <li key={item.id} className="flex justify-between gap-3">
                      <span>
                        {item.quantity}× {item.product_name}
                      </span>
                      <strong>{formatBRL(item.quantity * item.unit_price_cents)}</strong>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex justify-between border-t border-emerald-300/20 pt-3 font-black">
                  <span>Subtotal enviado</span>
                  <span>{formatBRL(sentTotal)}</span>
                </p>
              </div>
            )}

            {cart.length === 0 ? (
              <p className="mt-4 rounded-2xl bg-white/5 p-5 text-slate-300">
                Toque em <strong className="text-white">Adicionar</strong> nos itens que quiser.
                Você pode pedir várias rodadas antes de fechar a conta.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {cart.map((line) => (
                  <div key={line.product.id} className="rounded-2xl bg-white/5 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-black">
                        {line.quantity}× {line.product.name}
                      </p>
                      <p className="font-black text-brand">
                        {formatBRL(line.quantity * line.product.price_cents)}
                      </p>
                    </div>
                    <input
                      value={line.notes}
                      onChange={(event) => setNotes(line.product.id, event.target.value)}
                      placeholder="Observação: sem cebola, ponto da carne..."
                      className="mt-3 min-h-12 w-full rounded-xl border border-white/10 bg-ink px-4 text-base text-white outline-none placeholder:text-slate-500 focus:border-brand"
                    />
                  </div>
                ))}
                <p className="flex justify-between text-lg font-black">
                  <span>Nesta rodada</span>
                  <span>{formatBRL(cartTotal)}</span>
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={busy || cart.length === 0}
              onClick={handleSendOrder}
              className="mt-5 min-h-16 w-full rounded-2xl bg-mint text-xl font-black text-neutral-950 transition active:scale-[0.98] disabled:opacity-40"
            >
              {busy ? "Enviando..." : "Enviar para a cozinha 👨‍🍳"}
            </button>
            <button
              type="button"
              disabled={busy || (cart.length === 0 && sentItems.length === 0)}
              onClick={handleCheckout}
              className="mt-3 min-h-16 w-full rounded-2xl border-2 border-brand text-xl font-black text-brand transition active:scale-[0.98] disabled:opacity-40"
            >
              Fechar a conta · {formatBRL(sentTotal + cartTotal)}
            </button>
          </aside>

          {cartCount > 0 && (
            <a
              href="#carrinho"
              className="fixed inset-x-4 bottom-4 z-40 flex min-h-16 items-center justify-between rounded-2xl bg-brand px-6 text-lg font-black text-neutral-950 shadow-2xl lg:hidden"
            >
              <span>🛒 {cartCount} item(ns)</span>
              <span>{formatBRL(cartTotal)} · Ver comanda</span>
            </a>
          )}
        </section>
      )}

      {step === "checkout" && (
        <section className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-white/10 bg-panel p-6">
            <button
              type="button"
              onClick={() => setStep("menu")}
              className="min-h-12 rounded-full border border-white/15 px-5 font-bold text-slate-200"
            >
              ← Voltar ao cardápio
            </button>
            <h1 className="mt-5 text-4xl font-black">Fechamento da Mesa {tableId}</h1>
            <ul className="mt-6 space-y-3">
              {sentItems.map((item) => (
                <li key={item.id} className="flex justify-between gap-4 text-lg">
                  <span>
                    {item.quantity}× {item.product_name}
                    {item.notes && <small className="block text-slate-400">{item.notes}</small>}
                  </span>
                  <strong>{formatBRL(item.quantity * item.unit_price_cents)}</strong>
                </li>
              ))}
            </ul>
            <div className="mt-6 space-y-3 border-t border-white/10 pt-5 text-lg">
              <p className="flex justify-between">
                <span>Subtotal</span>
                <strong>{formatBRL(sentTotal)}</strong>
              </p>
              <label className="flex min-h-16 cursor-pointer items-center justify-between gap-4 rounded-2xl bg-emerald-500/10 px-4 py-3">
                <span>
                  <strong className="block text-emerald-300">Usar meu cashback</strong>
                  <small className="text-slate-300">
                    Saldo disponível: {formatBRL(cashbackBalance)}
                  </small>
                </span>
                <input
                  type="checkbox"
                  checked={useCashback}
                  onChange={(event) => setUseCashback(event.target.checked)}
                  className="h-8 w-8 accent-emerald-400"
                />
              </label>
              {cashbackApplied > 0 && (
                <p className="flex justify-between font-bold text-emerald-300">
                  <span>Cashback abatido</span>
                  <span>− {formatBRL(cashbackApplied)}</span>
                </p>
              )}
              <p className="flex justify-between text-3xl font-black">
                <span>Total</span>
                <span className="text-brand">{formatBRL(totalDue)}</span>
              </p>
              <p className="text-sm text-slate-400">
                Pagando agora, você ganha mais {formatBRL(Math.floor((totalDue * cashbackPercentage) / 100))} de
                cashback ({cashbackPercentage}%).
              </p>
            </div>
          </div>

          <div className="rounded-3xl border border-white/10 bg-panel p-6">
            <h2 className="text-3xl font-black">Como quer pagar?</h2>
            <div className="mt-5 grid grid-cols-2 gap-2 rounded-3xl bg-ink p-2">
              <button
                type="button"
                onClick={() => setPaymentMethod("PIX")}
                className={`min-h-16 rounded-2xl text-xl font-black ${
                  paymentMethod === "PIX" ? "bg-brand text-neutral-950" : "text-slate-300"
                }`}
              >
                ⚡ PIX
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("NFC_CARD")}
                className={`min-h-16 rounded-2xl text-xl font-black ${
                  paymentMethod === "NFC_CARD" ? "bg-brand text-neutral-950" : "text-slate-300"
                }`}
              >
                💳 Cartão NFC
              </button>
            </div>

            {paymentMethod === "PIX" ? (
              <div className="mt-7 text-center">
                {pixCharge?.qrImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={pixCharge.qrImage}
                    alt="QR Code Pix"
                    className="mx-auto h-64 w-64 rounded-3xl bg-white p-3"
                  />
                ) : (
                  <PixQrMock code={pixCode} />
                )}
                <p className="mt-4 text-lg font-bold">
                  Escaneie com o app do banco · {formatBRL(totalDue)}
                </p>
                <p className="mx-auto mt-2 max-w-md break-all rounded-xl bg-ink px-4 py-3 text-xs text-slate-400">
                  {pixCode}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(pixCode).catch(() => undefined);
                    setToast("Código PIX copiado.");
                  }}
                  className="mt-4 min-h-14 rounded-2xl border border-white/15 px-6 font-black"
                >
                  Copiar código PIX
                </button>
                {pixCharge && !pixCharge.mock ? (
                  <p className="mt-5 animate-pulse text-lg font-bold text-emerald-300">
                    ⏳ Aguardando confirmação do Pix… a tela fecha sozinha.
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => completePayment("PIX")}
                      className="mt-3 min-h-16 w-full rounded-2xl bg-mint text-xl font-black text-neutral-950 active:scale-[0.98]"
                    >
                      Já paguei ✓
                    </button>
                    <p className="mt-3 text-sm text-slate-500">
                      Pix em modo demonstração — com o gateway conectado, o QR é real e a
                      confirmação é automática.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="mt-7 text-center">
                <div
                  className={`mx-auto flex h-44 w-44 items-center justify-center rounded-full border-4 text-7xl ${
                    nfcState === "approved"
                      ? "border-emerald-400 bg-emerald-500/15"
                      : "border-brand bg-brand/10"
                  }`}
                  aria-hidden
                >
                  {nfcState === "approved" ? "✅" : "📶"}
                </div>
                <p className="mt-5 text-2xl font-black">
                  {nfcState === "idle" && "Aproxime o cartão ou celular"}
                  {nfcState === "processing" && "Processando no SDK NFC..."}
                  {nfcState === "approved" && "Pagamento aprovado!"}
                </p>
                <p className="mt-2 text-slate-400">
                  Valor: <strong className="text-white">{formatBRL(totalDue)}</strong> · chamada
                  simulada do SDK da maquininha
                </p>
                <button
                  type="button"
                  disabled={nfcState !== "idle"}
                  onClick={simulateNfc}
                  className="mt-6 min-h-16 w-full rounded-2xl bg-mint text-xl font-black text-neutral-950 active:scale-[0.98] disabled:opacity-50"
                >
                  {nfcState === "idle" ? "Simular aproximação NFC" : "Aguarde..."}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {step === "done" && paidSummary && (
        <section className="mx-auto max-w-2xl px-5 py-14 text-center">
          <div className="text-8xl" aria-hidden>
            ✅
          </div>
          <h1 className="mt-5 text-5xl font-black">Conta paga!</h1>
          <p className="mt-3 text-xl text-slate-300">
            Obrigado pela preferência. Volte sempre à {storeName}.
          </p>
          <div className="mt-8 space-y-3 rounded-3xl border border-white/10 bg-panel p-6 text-left text-lg">
            <p className="flex justify-between">
              <span>Subtotal</span>
              <strong>{formatBRL(paidSummary.subtotalCents)}</strong>
            </p>
            {paidSummary.cashbackUsedCents > 0 && (
              <p className="flex justify-between text-emerald-300">
                <span>Cashback usado</span>
                <strong>− {formatBRL(paidSummary.cashbackUsedCents)}</strong>
              </p>
            )}
            <p className="flex justify-between text-2xl font-black">
              <span>Pago via {paidSummary.method === "PIX" ? "PIX" : "cartão NFC"}</span>
              <span className="text-brand">{formatBRL(paidSummary.totalPaidCents)}</span>
            </p>
            <p className="rounded-2xl bg-emerald-500/10 px-4 py-3 font-bold text-emerald-300">
              💸 Você ganhou {formatBRL(paidSummary.cashbackEarnedCents)} de cashback. Novo saldo:{" "}
              {formatBRL(cashbackBalance)}.
            </p>
          </div>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(
              `🧾 Recibo ${storeName} — Mesa ${tableId}\n` +
                `Subtotal: ${formatBRL(paidSummary.subtotalCents)}\n` +
                (paidSummary.cashbackUsedCents > 0
                  ? `Cashback usado: −${formatBRL(paidSummary.cashbackUsedCents)}\n`
                  : "") +
                `Pago via ${paidSummary.method === "PIX" ? "PIX" : "cartão"}: ${formatBRL(paidSummary.totalPaidCents)}\n` +
                `💸 Cashback ganho: ${formatBRL(paidSummary.cashbackEarnedCents)} (saldo ${formatBRL(cashbackBalance)})\n` +
                `Obrigado pela preferência! Volte sempre.`
            )}`}
            target="_blank"
            rel="noreferrer"
            className="mt-8 flex min-h-16 w-full items-center justify-center rounded-2xl bg-emerald-500 text-xl font-black text-neutral-950 active:scale-[0.98]"
          >
            📲 Receber recibo no WhatsApp
          </a>
          <button
            type="button"
            onClick={resetForNextCustomer}
            className="mt-3 min-h-16 w-full rounded-2xl bg-brand text-xl font-black text-neutral-950 active:scale-[0.98]"
          >
            Liberar mesa para o próximo cliente
          </button>
          <p className="mt-3 text-sm text-slate-500">
            A mesa se libera sozinha em 30 segundos.
          </p>
        </section>
      )}

      {toast && (
        <div className="fixed inset-x-4 bottom-5 z-50 mx-auto max-w-xl rounded-2xl bg-mint px-6 py-4 text-center text-lg font-black text-neutral-950 shadow-2xl">
          {toast}
        </div>
      )}
    </main>
  );
}
