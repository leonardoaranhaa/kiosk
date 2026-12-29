"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ink px-6 text-white">
      <section className="max-w-md rounded-3xl border border-white/10 bg-panel p-10 text-center">
        <div className="text-7xl" aria-hidden>
          😵
        </div>
        <h1 className="mt-4 text-3xl font-black">Algo travou por aqui</h1>
        <p className="mt-2 text-lg text-slate-300">
          Não se preocupe: seu pedido e seu pagamento estão salvos. Toque no botão
          para tentar de novo.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 min-h-16 w-full rounded-2xl bg-brand text-xl font-black text-neutral-950 active:scale-[0.98]"
        >
          Tentar de novo
        </button>
      </section>
    </main>
  );
}
