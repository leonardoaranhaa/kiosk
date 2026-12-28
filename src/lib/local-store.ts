import { mockAds, mockDevices, mockSeedOrders, mockSeedTabs } from "./mock-data";
import type { LocalAd, OrderItem, Tab, TableDevice } from "./types";

/**
 * Persistência do modo demo (sem Supabase).
 * Mesa, KDS e Admin abertos no mesmo navegador compartilham os dados
 * via localStorage + evento "storage", simulando o Realtime.
 */

function read<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent("comandafast:local-change", { detail: { key } }));
  } catch {
    // armazenamento cheio/indisponível: demo segue em memória
  }
}

const ordersKey = (store: string) => `comandafast:orders:${store}`;
const tabsKey = (store: string) => `comandafast:tabs:${store}`;
const adsKey = (store: string) => `comandafast:ads:${store}`;
const devicesKey = (store: string) => `comandafast:devices:${store}`;

export function getLocalOrders(store: string): OrderItem[] {
  const existing = read<OrderItem[]>(ordersKey(store));
  if (existing) return existing;
  const seed = mockSeedOrders(store);
  write(ordersKey(store), seed);
  return seed;
}

export function saveLocalOrders(store: string, orders: OrderItem[]): void {
  write(ordersKey(store), orders);
}

export function appendLocalOrders(store: string, items: OrderItem[]): void {
  saveLocalOrders(store, [...getLocalOrders(store), ...items]);
}

export function getLocalTabs(store: string): Tab[] {
  const existing = read<Tab[]>(tabsKey(store));
  if (existing) return existing;
  const seed = mockSeedTabs(store);
  write(tabsKey(store), seed);
  return seed;
}

export function saveLocalTabs(store: string, tabs: Tab[]): void {
  write(tabsKey(store), tabs);
}

export function upsertLocalTab(store: string, tab: Tab): void {
  const tabs = getLocalTabs(store);
  const index = tabs.findIndex((t) => t.id === tab.id);
  if (index >= 0) tabs[index] = tab;
  else tabs.push(tab);
  saveLocalTabs(store, tabs);
}

export function getLocalAds(store: string): LocalAd[] {
  const existing = read<LocalAd[]>(adsKey(store));
  if (existing) return existing;
  const seed = mockAds.map((ad) => ({ ...ad, store_id: store }));
  write(adsKey(store), seed);
  return seed;
}

export function saveLocalAds(store: string, ads: LocalAd[]): void {
  write(adsKey(store), ads);
}

export function getLocalDevices(store: string): TableDevice[] {
  const existing = read<TableDevice[]>(devicesKey(store));
  if (existing) return existing;
  const seed = mockDevices(store);
  write(devicesKey(store), seed);
  return seed;
}

export function saveLocalDevices(store: string, devices: TableDevice[]): void {
  write(devicesKey(store), devices);
}

export function isDeviceLockedLocally(store: string, tableId: string): boolean {
  return getLocalDevices(store).some((d) => d.table_number === tableId && d.is_locked);
}

/** Escuta mudanças locais (mesma aba e outras abas) e chama o callback. */
export function onLocalChange(callback: () => void): () => void {
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener("comandafast:local-change", handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("comandafast:local-change", handler);
  };
}
