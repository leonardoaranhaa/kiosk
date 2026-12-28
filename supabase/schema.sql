-- ComandaFast — schema canônico multi-tenant (enviado por Leonardo em 28/12/2026)
-- Rode no SQL Editor do Supabase. Depois preencha .env.local com
-- NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY.
--
-- ATENÇÃO: o bloco final de compatibilidade liga RLS com policies
-- permissivas de MVP e faz o seed da loja demo. Antes de produção:
-- restringir por loja (store_id), exigir auth no /admin e /kds e
-- fechar a escrita livre em customers/tabs/payments ao anon.

-- Habilita extensão para geração de UUIDs
create extension if not exists "uuid-ossp";

-- 1. LOJAS (Multi-tenant: cada trailer/lanchonete é uma loja)
create table stores (
    id uuid primary key default uuid_generate_v4(),
    name text not null,
    slug text unique not null, -- ex: 'burger-do-joao'
    wifi_ssid text, -- usado para checagem antifurto do display
    cashback_percentage numeric(5,2) default 5.00, -- ex: 5% de volta
    pix_key text,
    is_active boolean default true,
    created_at timestamp with time zone default now()
);

-- 2. MESAS E DISPOSITIVOS (Híbrido: Display Portátil ou Cavalete NFC)
create table tables_devices (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    table_number text not null, -- ex: '01', '02', 'VIP-01'
    device_type text check (device_type in ('DISPLAY_TOUCH', 'NFC_QR_ONLY')) not null,
    nfc_tag_id text unique, -- ID único para redirecionamento rápido
    -- Controle Antifurto & Monitoramento
    device_token text unique, -- token exclusivo do aparelho em modo Kiosk
    is_locked boolean default false, -- trava remota de emergência
    last_ping_at timestamp with time zone,
    last_wifi_ssid text,
    battery_level integer,
    created_at timestamp with time zone default now()
);

-- 3. CLIENTES (CRM & Cashback)
create table customers (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    cpf text,
    whatsapp text not null,
    name text,
    cashback_balance numeric(10,2) default 0.00,
    total_orders integer default 0,
    last_visit_at timestamp with time zone default now(),
    created_at timestamp with time zone default now(),
    unique(store_id, whatsapp) -- garante um cadastro único por loja
);

-- 4. CARDÁPIO (Categorias e Produtos)
create table categories (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    name text not null,
    sort_order integer default 0
);

create table products (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    category_id uuid references categories(id) on delete set null,
    name text not null,
    description text,
    price numeric(10,2) not null,
    image_url text,
    is_available boolean default true,
    created_at timestamp with time zone default now()
);

-- 5. COMANDAS (Sessão ativa na mesa)
create table tabs (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    table_id uuid references tables_devices(id) on delete set null,
    customer_id uuid references customers(id) on delete set null,
    status text check (status in ('OPEN', 'AWAITING_PAYMENT', 'PAID', 'CANCELLED')) default 'OPEN',
    subtotal numeric(10,2) default 0.00,
    cashback_used numeric(10,2) default 0.00,
    total numeric(10,2) default 0.00,
    opened_at timestamp with time zone default now(),
    closed_at timestamp with time zone
);

-- 6. ITENS DO PEDIDO (O que vai para a Cozinha / KDS em Tempo Real)
create table order_items (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    tab_id uuid references tabs(id) on delete cascade,
    product_id uuid references products(id),
    product_name text not null, -- snapshot do nome no momento do pedido
    unit_price numeric(10,2) not null, -- snapshot do preço
    quantity integer not null default 1,
    notes text, -- ex: 'sem cebola, bem passado'
    kitchen_status text check (kitchen_status in ('PENDING', 'PREPARING', 'READY', 'DELIVERED')) default 'PENDING',
    created_at timestamp with time zone default now()
);

-- 7. PAGAMENTOS (Pix Dinâmico & NFC / Tap to Pay)
create table payments (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    tab_id uuid references tabs(id) on delete cascade,
    method text check (method in ('PIX', 'NFC_CARD', 'CASHBACK')) not null,
    amount numeric(10,2) not null,
    status text check (status in ('PENDING', 'APPROVED', 'FAILED')) default 'PENDING',
    external_reference text, -- ID da transação no Mercado Pago / InfinitePay / Asaas
    qr_code_payload text, -- Copia e cola do Pix
    created_at timestamp with time zone default now()
);

-- 8. ANÚNCIOS LOCAIS (Motor DOOH - Descanso de Tela)
create table local_ads (
    id uuid primary key default uuid_generate_v4(),
    store_id uuid references stores(id) on delete cascade,
    advertiser_name text not null,
    media_url text not null, -- imagem ou vídeo curto 9:16 ou 16:9
    display_seconds integer default 10,
    is_active boolean default true,
    expires_at timestamp with time zone,
    created_at timestamp with time zone default now()
);

-- Ativa Realtime para a Cozinha (KDS), Comandas e Pagamentos
alter publication supabase_realtime add table tabs;
alter publication supabase_realtime add table order_items;
alter publication supabase_realtime add table payments;
alter publication supabase_realtime add table tables_devices;

-- ===== Compatibilidade MVP + seed demo (acrescentado pelo Muse) =====
-- RLS ligado com policies permissivas de MVP (apertar antes de produção)
alter table public.stores enable row level security;
alter table public.tables_devices enable row level security;
alter table public.customers enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.tabs enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.local_ads enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['stores','tables_devices','customers','categories','products','tabs','order_items','payments','local_ads']
  loop
    execute format('drop policy if exists "mvp_all_%s" on public.%I', t, t);
    execute format('create policy "mvp_all_%s" on public.%I for all using (true) with check (true)', t, t);
  end loop;
end $$;

-- Seed: loja demo trailer-do-ze
insert into public.stores (name, slug, cashback_percentage, is_active)
values ('Trailer do Zé', 'trailer-do-ze', 5.00, true)
on conflict (slug) do nothing;

insert into public.categories (store_id, name, sort_order)
select s.id, c.name, c.sort_order
from public.stores s
cross join (values ('Lanches',1),('Porções',2),('Bebidas',3),('Sobremesas',4)) as c(name, sort_order)
where s.slug = 'trailer-do-ze'
and not exists (select 1 from public.categories x where x.store_id = s.id and x.name = c.name);

insert into public.products (store_id, category_id, name, description, price, is_available)
select s.id, cat.id, p.name, p.description, p.price, true
from public.stores s
join (values
  ('Lanches','X-Burger da Praça','Blend 160g, queijo prato, alface, tomate e maionese da casa',24.90),
  ('Lanches','X-Bacon Duplo','Dois blends, bacon crocante, cheddar e cebola caramelizada',32.90),
  ('Lanches','Frango Crocante','Filé empanado, queijo, alface e molho de alho',26.90),
  ('Porções','Batata Frita G','Porção grande com cheddar e bacon',21.90),
  ('Porções','Calabresa Acebolada','Calabresa fatiada, cebola e farofa',28.90),
  ('Bebidas','Refrigerante Lata','Coca, Guaraná ou Sprite — 350ml gelado',7.00),
  ('Bebidas','Suco Natural 500ml','Laranja, maracujá ou abacaxi com hortelã',12.00),
  ('Sobremesas','Churros com Doce de Leite','Recheado na hora, açúcar e canela',14.00),
  ('Sobremesas','Açaí 500ml','Com banana, granola e leite ninho',19.90)
) as p(category, name, description, price) on true
join public.categories cat on cat.store_id = s.id and cat.name = p.category
where s.slug = 'trailer-do-ze'
and not exists (select 1 from public.products x where x.store_id = s.id and x.name = p.name);

insert into public.tables_devices (store_id, table_number, device_type, is_locked)
select s.id, n::text, 'DISPLAY_TOUCH', false
from public.stores s
cross join generate_series(1,8) as n
where s.slug = 'trailer-do-ze'
and not exists (select 1 from public.tables_devices d where d.store_id = s.id and d.table_number = n::text);

insert into public.local_ads (store_id, advertiser_name, media_url, display_seconds, is_active)
select s.id, a.advertiser_name, a.media_url, a.display_seconds, true
from public.stores s
cross join (values
  ('Combo da Praça: X-Burger + Fritas + Refri por R$ 39,90','',8),
  ('Cashback de 5% em toda comanda — identifique-se com seu WhatsApp','',8),
  ('Anuncie aqui: seu negócio na mesa do cliente','',8)
) as a(advertiser_name, media_url, display_seconds)
where s.slug = 'trailer-do-ze'
and not exists (select 1 from public.local_ads x where x.store_id = s.id and x.advertiser_name = a.advertiser_name);
