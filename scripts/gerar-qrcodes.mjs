// Gera a folha imprimível de QR Codes das mesas (cavaletes NFC/QR do piloto).
// Uso: node scripts/gerar-qrcodes.mjs <baseUrl> <storeSlug> [qtdMesas] [nomeLoja]
// Ex.: node scripts/gerar-qrcodes.mjs https://comandafast.vercel.app trailer-do-ze 8 "Trailer do Zé"
// Saída: qrcodes-<slug>.html na raiz do projeto (abrir no navegador e imprimir).
import { writeFileSync } from "node:fs";
import QRCode from "qrcode";

const [baseUrl, storeSlug, mesasArg, nomeLoja] = process.argv.slice(2);
if (!baseUrl || !storeSlug) {
  console.error(
    "Uso: node scripts/gerar-qrcodes.mjs <baseUrl> <storeSlug> [qtdMesas] [nomeLoja]"
  );
  process.exit(1);
}
const mesas = Math.max(1, Number(mesasArg) || 8);
const loja = nomeLoja || storeSlug;
const base = baseUrl.replace(/\/$/, "");

const cards = [];
for (let mesa = 1; mesa <= mesas; mesa++) {
  const url = `${base}/mesa/${storeSlug}/${mesa}`;
  const qr = await QRCode.toDataURL(url, { width: 640, margin: 2 });
  cards.push(`
    <section class="card">
      <p class="loja">${loja}</p>
      <h1>MESA ${mesa}</h1>
      <img src="${qr}" alt="QR Code da mesa ${mesa}" />
      <p class="cta">📱 Aponte a câmera ou encoste o celular (NFC)</p>
      <p class="sub">Peça e pague direto da mesa, sem fila no caixa.<br/>Ganhe cashback em todo pedido! 🎁</p>
      <p class="url">${url}</p>
    </section>`);
}

const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<title>QR Codes — ${loja}</title>
<style>
  * { box-sizing: border-box; font-family: system-ui, sans-serif; }
  body { margin: 0; background: #eee; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12mm; padding: 12mm; }
  .card { background: #111; color: #fff; border-radius: 6mm; padding: 8mm; text-align: center;
          page-break-inside: avoid; }
  .loja { margin: 0; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #fbbf24; }
  h1 { margin: 2mm 0; font-size: 34pt; }
  img { width: 62mm; height: 62mm; background: #fff; padding: 3mm; border-radius: 4mm; }
  .cta { font-size: 14pt; font-weight: 800; }
  .sub { color: #cbd5e1; }
  .url { font-size: 8pt; color: #64748b; word-break: break-all; }
  @media print { body { background: #fff; } .grid { padding: 0; } }
</style></head>
<body><main class="grid">${cards.join("\n")}</main></body></html>`;

const out = new URL(`../qrcodes-${storeSlug}.html`, import.meta.url);
writeFileSync(out, html);
console.log(`OK: ${mesas} QR Codes de ${loja} em ${out.pathname}`);
console.log("Abra no navegador, imprima e cole nos cavaletes (tag NFC atrás, mesma URL).");
