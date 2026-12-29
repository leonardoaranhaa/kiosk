export default function Loading() {
  return (
    <main className="min-h-dvh bg-ink px-4 py-6 text-white sm:px-6" aria-busy="true">
      <div className="mx-auto max-w-7xl animate-pulse">
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 rounded-2xl bg-white/10" />
          <div>
            <div className="h-7 w-44 rounded-lg bg-white/10" />
            <div className="mt-2 h-4 w-28 rounded-lg bg-white/10" />
          </div>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-36 rounded-3xl border border-white/10 bg-panel" />
          ))}
        </div>
        <p className="mt-8 text-center font-bold text-slate-400">Carregando...</p>
      </div>
    </main>
  );
}
