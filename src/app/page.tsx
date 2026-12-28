import Link from "next/link";
import { DEMO_STORE } from "@/lib/mock-data";
import { isSupabaseConfigured } from "@/lib/supabase";

const screens = [
  {
    href: `/mesa/${DEMO_STORE}/1`,
    emoji: "🪑",
    title: "Mesa do cliente",
    description:
      "Autoatendimento touch: identificação por WhatsApp (CPF opcional), cardápio, carrinho, cashback e pagamento PIX/NFC. Após 60s sem toque, vira vitrine de anúncios locais.",
    cta: "Abrir Mesa 1",
  },
  {
    href: `/kds/${DEMO_STORE}`,
    emoji: "👨‍🍳",
    title: "Cozinha (KDS)",
    description:
      "Pedidos em tempo real ordenados por tempo de espera, com alerta sonoro e botões grandes: Preparar → Pronto → Entregue.",
    cta: "Abrir cozinha",
  },
  {
    href: `/admin/${DEMO_STORE}`,
    emoji: "📊",
    title: "Painel do dono",
    description:
      "Mesas abertas, faturamento do dia, gestão de anúncios locais e bloqueio remoto antifurto dos displays.",
    cta: "Abrir painel",
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 py-10 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand text-2xl">
            🧾
          </span>
          <div>
            <p className="text-xl font-black leading-none">ComandaFast</p>
            <p className="mt-1 text-sm text-slate-400">MVP de autoatendimento para trailers</p>
          </div>
        </div>
        <span
          className={`rounded-full px-4 py-2 text-sm font-bold ${
            isSupabaseConfigured
              ? "bg-emerald-500/15 text-emerald-300"
              : "bg-amber-500/15 text-amber-300"
          }`}
        >
          {isSupabaseConfigured ? "● Supabase conectado" : "● Modo demo local"}
        </span>
      </header>

      <section className="py-14 text-center sm:py-20">
        <h1 className="mx-auto max-w-3xl text-4xl font-black leading-tight sm:text-6xl">
          O cliente pede na mesa.
          <span className="text-brand"> A cozinha recebe na hora.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-300">
          PWA ultra-leve para display touch de 8&quot; em modo Kiosk ou celular do cliente via QR
          Code/NFC — feito para rodar sem travar em tablet Android de entrada.
        </p>
      </section>

      <section className="grid gap-4 pb-14 sm:grid-cols-3">
        {screens.map((screen) => (
          <article
            key={screen.href}
            className="flex flex-col rounded-3xl border border-white/10 bg-panel p-6"
          >
            <div className="text-5xl" aria-hidden>
              {screen.emoji}
            </div>
            <h2 className="mt-4 text-2xl font-black">{screen.title}</h2>
            <p className="mt-2 flex-1 text-slate-300">{screen.description}</p>
            <Link
              href={screen.href}
              className="mt-6 flex min-h-14 items-center justify-center rounded-2xl bg-brand px-5 text-lg font-black text-neutral-950 transition active:scale-[0.98]"
            >
              {screen.cta}
            </Link>
          </article>
        ))}
      </section>

      <footer className="mt-auto border-t border-white/10 pt-6 text-center text-sm text-slate-500">
        Loja de demonstração: <code className="text-slate-300">{DEMO_STORE}</code> · Troque o slug
        na URL para simular outro trailer.
      </footer>
    </main>
  );
}
