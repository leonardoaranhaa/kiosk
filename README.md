# Kiosk — MVP (antes ComandaFast)

PWA ultra-leve de autoatendimento para mesas de trailers e lanchonetes.
Roda em display touch de 8" em modo Kiosk e no celular do cliente via QR Code/NFC.

Stack: **Next.js (App Router) + TypeScript + Tailwind CSS + Supabase**
(cliente oficial `@supabase/supabase-js`, com Realtime).

## Como rodar

```bash
npm install
npm run dev
```

Abra http://localhost:3000 — sem nenhuma configuração o app roda em
**modo demo local**: mesa, cozinha e admin abertos no mesmo navegador
compartilham os dados via `localStorage`, simulando o Realtime.

Rotas de demonstração (loja `trailer-do-ze`):

| Rota | Quem usa | O que faz |
| --- | --- | --- |
| `/mesa/trailer-do-ze/1` | Cliente | Identificação por WhatsApp (CPF opcional), cashback, cardápio, carrinho com observações, fechamento com PIX (QR mockado) ou cartão NFC (SDK simulado), gravando em `payments`. Após 60s sem toque, screensaver com anúncios locais. |
| `/kds/trailer-do-ze` | Cozinha | Pedidos em tempo real por tempo de espera, alerta sonoro, botões grandes Preparar → Pronto → Entregue. |
| `/admin/trailer-do-ze` | Dono | Mesas abertas, faturamento do dia, ticket médio, gestão de anúncios locais e bloqueio remoto antifurto dos displays. |

Para ver a tela de bloqueio sem o admin: `/mesa/trailer-do-ze/1?locked=1`.

## Supabase conectado (28/12/2026)

- Projeto: **comandafast** (`shrcvlrqfhstwaxdqdfz`), organização
  `leonardoaranhaa's Org`, plano gratuito, região **South America (São Paulo)
  — sa-east-1**.
- Schema canônico aplicado com sucesso e seed conferido: 4 categorias,
  9 produtos, 3 anúncios e 8 displays da loja `trailer-do-ze`.
- `.env.local` local já preenchido (fora do git). Teste de ponta a ponta
  (leitura, escrita com limpeza e Realtime) em `scripts/test-supabase.mjs`:
  `node scripts/test-supabase.mjs`.
- A senha do banco foi gerada pelo Supabase na criação e não foi salva;
  se um dia precisar dela, redefina em Project Settings → Database.

## Ligando o Supabase (outro ambiente)

1. Crie um projeto em https://supabase.com
2. Rode [`supabase/schema.sql`](supabase/schema.sql) no SQL Editor
   (schema multi-tenant: `stores`, `tables_devices`, `customers`,
   `categories`, `products`, `tabs`, `order_items`, `payments`,
   `local_ads`, Realtime, RLS de MVP e seed da loja demo).
3. Copie `.env.example` para `.env.local` e preencha:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=SUA_CHAVE_ANON_PUBLICA
```

4. Reinicie o `npm run dev`. O selo na home muda para "Supabase conectado"
   e mesa/KDS/admin passam a usar o banco + Realtime de verdade.

> ⚠️ As policies de RLS do schema são permissivas para o MVP.
> Antes de produção: restringir por loja, exigir autenticação no
> `/admin` e `/kds` e fechar a escrita livre em `customers`/`tabs`.

## Estrutura

```
src/
  app/
    page.tsx                              # home com as 3 telas
    mesa/[storeSlug]/[tableId]/page.tsx   # cliente (touch/kiosk/QR)
    kds/[storeSlug]/page.tsx              # cozinha em tempo real
    admin/[storeSlug]/page.tsx            # painel do dono
  components/
    Screensaver.tsx                       # anúncios após 60s idle
    DeviceLock.tsx                        # bloqueio antifurto tela cheia
    RegisterSW.tsx                        # service worker do PWA
  lib/
    supabase.ts                           # cliente oficial (null = demo)
    types.ts                              # view models da UI (centavos)
    mappers.ts                            # banco (numeric/maiúsculas) <-> UI
    mock-data.ts                          # cardápio/anúncios de demo
    local-store.ts                        # persistência do modo demo
    format.ts                             # BRL, máscaras, tempo decorrido
supabase/schema.sql                       # banco + seed
public/manifest.webmanifest               # PWA instalável
```

## Decisões do MVP

- **Dinheiro**: banco em `numeric(10,2)` (reais), UI em centavos inteiros;
  a conversão fica isolada em `lib/mappers.ts`.
- **Multi-tenant por `store_id`**: a rota usa o `slug` da loja, o app resolve
  para `stores.id` e todas as consultas/Realtime filtram por `store_id`.
- **Cashback** no percentual da loja (`stores.cashback_percentage`, padrão 5%)
  sobre o valor pago; saldo pode abater a próxima conta e o abatimento vira
  uma linha `CASHBACK` em `payments`.
- **Cliente único por loja**: `unique(store_id, whatsapp)`; CPF é opcional.
- **PIX mockado**: QR desenhado localmente + código copia-e-cola de exemplo.
  Em produção, trocar pela API do PSP/banco e confirmar via webhook.
- **NFC simulado**: botão simula a chamada ao SDK da maquininha
  (processando → aprovado). Em produção, integrar o SDK do adquirente.
- **Leveza**: sem biblioteca de UI, sem imagens pesadas (emoji como ícone),
  botões com alvo mínimo de toque grande e tema escuro de alto contraste.
- **Antifurto**: `tables_devices.is_locked = true` no admin derruba a mesa
  para a tela vermelha de bloqueio via Realtime (ou polling no demo).

## Próximos passos sugeridos

1. Auth do dono/cozinha e RLS por loja.
2. Cadastro de produtos pelo admin (hoje: seed/SQL).
3. PIX real com webhook de confirmação.
4. Impressão de pedido na cozinha como fallback do KDS.
5. QR Code impresso por mesa apontando para `/mesa/[slug]/[mesa]`.

## Blindagem nível produção (28/12/2026)

Migração `supabase/migrations/002_hardening.sql` (rodar depois do schema):

- **Zero trust no cliente**: pedido e pagamento passam por RPCs
  (`create_order`, `complete_payment`) que buscam o preço em `products`,
  recalculam totais no banco (trigger) e rodam em transação atômica.
- **Pré-pago vs pós-pago** por loja (`stores.payment_mode`): no pré-pago o
  item nasce `AWAITING_PAYMENT` e só entra no KDS após pagamento aprovado.
- **Idempotência**: `payments.idempotency_key` e
  `order_items.client_request_id` únicos — clique duplo, retry da fila
  offline e webhook duplicado não duplicam nada.
- **Offline-first na mesa**: fila local com backoff exponencial e banner
  "aguardando rede"; reenvio automático quando o Wi-Fi/4G voltar.
- **Polling de contingência** do Pix a cada 5s + badge de conexão e
  reconexão com ressincronização no KDS.
- **RLS endurecido**: anon não escreve direto em pedidos/pagamentos nem
  altera saldo/comanda; mutações só via RPC. `audit_logs` registra
  pedidos, pagamentos, status da cozinha e mudanças de modo.
- UX de rua: skeletons, ErrorBoundary em português, botões com estado
  ocupado e erro amigável sem tela branca.

Pendente para produção real: auth do dono (admin/KDS), service_role só no
servidor restringindo as RPCs sensíveis, gateway Pix/Tap to Pay de verdade.
