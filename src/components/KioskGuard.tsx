"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Lacre kiosk do display da mesa (camada web do antifurto):
 * - tela cheia no primeiro toque + Wake Lock (tela não apaga no expediente)
 * - bloqueia menu de contexto, seleção de texto, arrastar imagem e zoom pinça
 * - saída só com PIN do dono: segurar o canto superior esquerdo por 3s
 *   (PIN padrão de demonstração 2468; troque via localStorage
 *   "comandafast-kiosk-pin" no aparelho — em produção, PIN por loja no banco)
 * - registra tentativas de adulteração (sair da tela cheia, troca de aba)
 *   no audit_logs quando houver callback.
 *
 * Ativo quando a URL tem ?kiosk=1 ou o app roda instalado (standalone).
 * O lacre de sistema (device owner / Screen Pinning do Android) é a camada
 * de hardware que complementa esta — ver PLANO-PILOTO.
 */
export default function KioskGuard({
  onTamper,
}: {
  onTamper?: (event: string) => void;
}) {
  const [active, setActive] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tamperRef = useRef(onTamper);
  tamperRef.current = onTamper;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    setActive(params.get("kiosk") === "1" || standalone);
  }, []);

  useEffect(() => {
    if (!active || unlocked) return;

    const prevent = (event: Event) => event.preventDefault();
    document.addEventListener("contextmenu", prevent);
    document.addEventListener("selectstart", prevent);
    document.addEventListener("dragstart", prevent);
    const preventPinch = (event: TouchEvent) => {
      if (event.touches.length > 1) event.preventDefault();
    };
    document.addEventListener("touchmove", preventPinch, { passive: false });

    let wakeLock: { release: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      try {
        wakeLock = await (
          navigator as unknown as {
            wakeLock: { request: (type: string) => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock.request("screen");
      } catch {
        // sem Wake Lock: screensaver de anúncios cobre a ociosidade
      }
    };
    requestWakeLock();

    const enterFullscreen = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    document.addEventListener("pointerdown", enterFullscreen);

    const onFullscreenChange = () => {
      if (!document.fullscreenElement) tamperRef.current?.("kiosk_exit_fullscreen");
    };
    const onVisibility = () => {
      if (document.hidden) tamperRef.current?.("kiosk_hidden");
      else requestWakeLock();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("contextmenu", prevent);
      document.removeEventListener("selectstart", prevent);
      document.removeEventListener("dragstart", prevent);
      document.removeEventListener("touchmove", preventPinch);
      document.removeEventListener("pointerdown", enterFullscreen);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibility);
      wakeLock?.release().catch(() => {});
    };
  }, [active, unlocked]);

  if (!active || unlocked) return null;

  const startPress = () => {
    pressTimer.current = setTimeout(() => {
      const expected = localStorage.getItem("comandafast-kiosk-pin") ?? "2468";
      const typed = window.prompt("PIN do proprietário para sair do modo kiosk:");
      if (typed === expected) {
        setUnlocked(true);
        document.exitFullscreen?.().catch(() => {});
      } else if (typed !== null) {
        tamperRef.current?.("kiosk_wrong_pin");
        window.alert("PIN incorreto. O aparelho continua lacrado.");
      }
    }, 3000);
  };
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
  };

  return (
    <div
      aria-hidden
      className="fixed left-0 top-0 z-[90] h-14 w-14 touch-none opacity-0"
      onPointerDown={startPress}
      onPointerUp={cancelPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
    />
  );
}
