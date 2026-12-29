/**
 * Fila offline-first de pedidos da mesa.
 * Se o Wi-Fi/4G cair na hora de enviar, o pedido fica salvo no aparelho e
 * é reenviado em background com backoff exponencial. O clientRequestId é
 * a chave de idempotência: reenviar nunca duplica o pedido na cozinha.
 */
export interface QueuedOrder {
  clientRequestId: string;
  tabId: string;
  items: { productId: string; quantity: number; notes?: string }[];
  createdAt: number;
  attempts: number;
}

const KEY = "comandafast-order-queue";

export function loadQueue(): QueuedOrder[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as QueuedOrder[]) : [];
  } catch {
    return [];
  }
}

function saveQueue(queue: QueuedOrder[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(queue));
  } catch {
    // armazenamento cheio/indisponível: a fila vive só em memória nesta sessão
  }
}

export function enqueueOrder(order: Omit<QueuedOrder, "createdAt" | "attempts">): QueuedOrder[] {
  const queue = loadQueue();
  if (!queue.some((item) => item.clientRequestId === order.clientRequestId)) {
    queue.push({ ...order, createdAt: Date.now(), attempts: 0 });
    saveQueue(queue);
  }
  return queue;
}

export async function postOrder(order: QueuedOrder): Promise<any> {
  const response = await fetch("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tabId: order.tabId,
      clientRequestId: order.clientRequestId,
      items: order.items,
    }),
  });
  if (!response.ok) throw new Error(`pedido recusado (${response.status})`);
  return response.json();
}

/** Tenta esvaziar a fila; retorna quantos pedidos foram confirmados. */
export async function flushQueue(): Promise<{ sent: number; remaining: QueuedOrder[] }> {
  let queue = loadQueue();
  let sent = 0;
  for (const order of [...queue]) {
    try {
      await postOrder(order);
      queue = queue.filter((item) => item.clientRequestId !== order.clientRequestId);
      sent++;
    } catch {
      queue = queue.map((item) =>
        item.clientRequestId === order.clientRequestId
          ? { ...item, attempts: item.attempts + 1 }
          : item
      );
      break; // sem rede: para e tenta de novo no próximo ciclo
    }
  }
  saveQueue(queue);
  return { sent, remaining: queue };
}

/** Delay do próximo retry: 2s, 4s, 8s... teto de 60s. */
export function backoffMs(attempts: number): number {
  return Math.min(60_000, 2_000 * 2 ** Math.min(attempts, 5));
}
