export default function DeviceLock({ storeSlug, tableId }: { storeSlug: string; tableId: string }) {
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-red-700 px-6 text-center text-white">
      <div className="text-8xl" aria-hidden>
        🔒
      </div>
      <h1 className="mt-6 text-4xl font-black uppercase tracking-tight sm:text-5xl">
        Dispositivo bloqueado
      </h1>
      <p className="mt-4 max-w-md text-lg font-medium text-red-100">
        Este display pertence a <strong>{storeSlug}</strong> (Mesa {tableId}) e foi bloqueado
        remotamente pelo proprietário.
      </p>
      <p className="mt-2 max-w-md text-base text-red-200">
        Se você encontrou este aparelho, devolva ao estabelecimento. O desbloqueio só é feito pelo
        painel do dono.
      </p>
    </div>
  );
}
