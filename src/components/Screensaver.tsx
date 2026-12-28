"use client";

import { useEffect, useState } from "react";
import type { LocalAd } from "@/lib/types";

export default function Screensaver({
  ads,
  onDismiss,
}: {
  ads: LocalAd[];
  onDismiss: () => void;
}) {
  const active = ads.filter((ad) => ad.is_active);
  const [index, setIndex] = useState(0);

  const currentSeconds = active[index % Math.max(active.length, 1)]?.display_seconds ?? 8;
  useEffect(() => {
    if (active.length <= 1) return;
    const timer = setTimeout(
      () => setIndex((i) => (i + 1) % active.length),
      Math.max(3, currentSeconds) * 1000
    );
    return () => clearTimeout(timer);
  }, [active.length, currentSeconds, index]);

  if (active.length === 0) return null;
  const ad = active[index % active.length];

  return (
    <button
      type="button"
      onClick={onDismiss}
      className={`fixed inset-0 z-[90] flex w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br ${ad.gradient} px-6 text-center text-white`}
      aria-label="Fechar anúncios e abrir o cardápio"
    >
      {ad.media_url.startsWith("http") &&
        (/\.(mp4|webm)(\?|$)/i.test(ad.media_url) ? (
          <video
            key={ad.id}
            src={ad.media_url}
            autoPlay
            muted
            loop
            playsInline
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={ad.id}
            src={ad.media_url}
            alt={ad.title}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ))}
      <div key={ad.id} className="relative animate-[fadeSlide_.5s_ease] max-w-2xl">
        {!ad.media_url.startsWith("http") && (
          <div className="text-8xl sm:text-9xl" aria-hidden>
            {ad.emoji}
          </div>
        )}
        <h2 className="mt-6 text-4xl font-black leading-tight sm:text-6xl">{ad.title}</h2>
        <p className="mt-4 text-xl font-medium text-white/90 sm:text-2xl">{ad.subtitle}</p>
        <span className="mt-10 inline-block rounded-full bg-white px-8 py-4 text-xl font-black text-neutral-900 shadow-2xl">
          {ad.cta} 👆
        </span>
      </div>
      <div className="absolute bottom-8 flex gap-2">
        {active.map((item, i) => (
          <span
            key={item.id}
            className={`h-2.5 rounded-full transition-all ${i === index % active.length ? "w-10 bg-white" : "w-2.5 bg-white/40"}`}
          />
        ))}
      </div>
    </button>
  );
}
