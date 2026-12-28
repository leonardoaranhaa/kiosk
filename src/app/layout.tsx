import type { Metadata, Viewport } from "next";
import RegisterSW from "@/components/RegisterSW";
import "./globals.css";

export const metadata: Metadata = {
  title: "ComandaFast — autoatendimento para trailers e lanchonetes",
  description:
    "PWA ultra-leve de autoatendimento: mesa via QR Code/NFC, cozinha em tempo real e painel do dono.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "ComandaFast" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#07090d",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh bg-ink font-sans antialiased">
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
