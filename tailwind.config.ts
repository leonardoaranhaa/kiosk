import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#07090d",
        panel: "#10141c",
        panel2: "#171d29",
        brand: "#ffb020",
        mint: "#2ee6a8",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(255,176,32,.25), 0 18px 50px rgba(0,0,0,.45)",
      },
    },
  },
  plugins: [],
};

export default config;
