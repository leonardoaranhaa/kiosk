"use client";

import { useEffect } from "react";

/**
 * Tela vermelha de bloqueio remoto antifurto: aparelho inutilizável,
 * com alarme sonoro/vibração periódicos e identificação do dono.
 * O desbloqueio só acontece pelo painel do proprietário (is_locked=false),
 * que chega via Realtime/polling na página da mesa.
 */
export default function DeviceLock({ storeSlug, tableId }: { storeSlug: string; tableId: string }) {
  useEffect(() => {
    let cancelled = false;
    const alarm = () => {
      if (cancelled) return;
      try {
        navigator.vibrate?.([300, 100, 300]);
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        [1200, 900].forEach((frequency, index) => {
          const oscillator = ctx.createOscillator();
          const gain = ctx.createGain();
          oscillator.frequency.value = frequency;
          oscillator.type = "square";
          gain.gain.setValueAtTime(0.12, ctx.currentTime + index * 0.25);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + index * 0.25 + 0.22);
          oscillator.connect(gain).connect(ctx.destination);
          oscillator.start(ctx.currentTime + index * 0.25);
          oscillator.stop(ctx.currentTime + index * 0.25 + 0.23);
        });
      } catch {
        // sem áudio/vibração: a tela vermelha continua bloqueando
      }
    };
    alarm();
    const timer = setInterval(alarm, 15_000);
    const prevent = (event: Event) => event.preventDefault();
    document.addEventListener("contextmenu", prevent);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("contextmenu", prevent);
    };
  }, []);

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
        painel do dono — fora daqui, ele não serve para mais nada.
      </p>
    </div>
  );
}
