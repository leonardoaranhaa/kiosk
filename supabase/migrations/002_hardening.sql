-- ComandaFast — Blindagem nível produção (28/12/2026)
-- Rode no SQL Editor do Supabase DEPOIS do schema.sql inicial.
-- Idempotente: pode rodar mais de uma vez sem quebrar.

-- 1) Modo de pagamento por loja: PREPAID (trailer de rua) ou POSTPAID (bar)
alter table stores
  add column if not exists payment_mode text not null default 'POSTPAID'
  check (payment_mode in ('PREPAID', 'POSTPAID'));

-- Loja demo vira pré-paga (perfil trailer): pedido só cai na cozinha após pagar.
update stores set payment_mode = 'PREPAID' where slug = 'trailer-do-ze';

-- 2) Idempotência: clique duplo / webhook duplicado não duplica cobrança nem pedido
alter table payments add column if not exists idempotency_key text;
create unique index if not exists payments_idempotency_key_uidx
  on payments (idempotency_key) where idempotency_key is not null;

alter table order_items add column if not exists client_request_id text;
create unique index if not exists order_items_client_request_uidx
  on order_items (client_request_id, product_id) where client_request_id is not null;

-- 3) Novo status de cozinha para o modo pré-pago
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'order_items'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) ilike '%kitchen_status%';
  if c is not null then
    execute format('alter table order_items drop constraint %I', c);
  end if;
end $$;
alter table order_items add constraint order_items_kitchen_status_check
  check (kitchen_status in ('AWAITING_PAYMENT','PENDING','PREPARING','READY','DELIVERED'));

-- 4) Auditoria: cancelamentos, preços, descontos, bloqueios, pagamentos
create table if not exists audit_logs (
  id uuid primary key default uuid_generate_v4(),
  store_id uuid references stores(id) on delete cascade,
  actor text not null default 'system',
  action text not null,
  entity text,
  entity_id text,
  details jsonb,
  created_at timestamp with time zone default now()
);
alter table audit_logs enable row level security;
drop policy if exists mvp_all_audit_logs on audit_logs;
create policy mvp_all_audit_logs on audit_logs for all using (true) with check (true);

-- 5) Totais da comanda recalculados SOMENTE no banco
create or replace function recalc_tab_total()
returns trigger language plpgsql as $$
declare v_tab uuid := coalesce(new.tab_id, old.tab_id);
begin
  update tabs t set
    subtotal = coalesce((select sum(quantity * unit_price) from order_items where tab_id = v_tab), 0),
    total = greatest(
      coalesce((select sum(quantity * unit_price) from order_items where tab_id = v_tab), 0)
      - coalesce(t.cashback_used, 0), 0)
  where t.id = v_tab;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_recalc_tab_total on order_items;
create trigger trg_recalc_tab_total
  after insert or update or delete on order_items
  for each row execute function recalc_tab_total();

-- 6) RPC de pedido com preço do servidor (zero trust no cliente) + idempotência
create or replace function create_order(
  p_tab_id uuid,
  p_client_request_id text,
  p_items jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tab tabs%rowtype;
  v_store stores%rowtype;
  v_status text;
  v_existing int;
begin
  select * into v_tab from tabs where id = p_tab_id;
  if not found then raise exception 'comanda não encontrada'; end if;
  if v_tab.status not in ('OPEN','AWAITING_PAYMENT') then
    raise exception 'comanda não está aberta';
  end if;
  select * into v_store from stores where id = v_tab.store_id;

  select count(*) into v_existing from order_items
   where client_request_id = p_client_request_id;
  if v_existing > 0 then
    return jsonb_build_object('duplicated', true, 'items',
      (select coalesce(jsonb_agg(to_jsonb(oi)), '[]'::jsonb)
         from order_items oi where oi.client_request_id = p_client_request_id));
  end if;

  v_status := case when v_store.payment_mode = 'PREPAID'
                   then 'AWAITING_PAYMENT' else 'PENDING' end;

  insert into order_items
    (store_id, tab_id, product_id, product_name, unit_price, quantity, notes,
     kitchen_status, client_request_id)
  select v_tab.store_id, v_tab.id, p.id, p.name, p.price,
         greatest(1, (item->>'quantity')::int),
         nullif(item->>'notes',''), v_status, p_client_request_id
    from jsonb_array_elements(p_items) as item
    join products p
      on p.id = (item->>'product_id')::uuid
     and p.store_id = v_tab.store_id
     and p.is_available = true;

  if not found then raise exception 'nenhum item válido no pedido'; end if;

  insert into audit_logs (store_id, actor, action, entity, entity_id, details)
  values (v_tab.store_id, 'mesa', 'order_created', 'tabs', v_tab.id::text,
          jsonb_build_object('client_request_id', p_client_request_id,
                             'payment_mode', v_store.payment_mode,
                             'kitchen_status', v_status));

  return jsonb_build_object('duplicated', false, 'kitchen_status', v_status, 'items',
    (select coalesce(jsonb_agg(to_jsonb(oi)), '[]'::jsonb)
       from order_items oi where oi.client_request_id = p_client_request_id));
end $$;

-- 7) RPC de pagamento atômico + idempotente (libera cozinha no pré-pago)
create or replace function complete_payment(
  p_tab_id uuid,
  p_method text,
  p_idempotency_key text,
  p_use_cashback boolean default true,
  p_qr_code_payload text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tab tabs%rowtype;
  v_customer customers%rowtype;
  v_store stores%rowtype;
  v_subtotal numeric;
  v_cashback_used numeric := 0;
  v_total numeric;
  v_earned numeric;
  v_existing payments%rowtype;
begin
  select * into v_existing from payments where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('duplicated', true, 'payment_id', v_existing.id,
                              'amount', v_existing.amount);
  end if;

  select * into v_tab from tabs where id = p_tab_id for update;
  if not found then raise exception 'comanda não encontrada'; end if;
  if v_tab.status = 'PAID' then
    return jsonb_build_object('duplicated', true, 'already_paid', true);
  end if;
  select * into v_store from stores where id = v_tab.store_id;
  select * into v_customer from customers where id = v_tab.customer_id for update;

  select coalesce(sum(quantity * unit_price), 0) into v_subtotal
    from order_items where tab_id = p_tab_id;
  if p_use_cashback and v_customer.id is not null then
    v_cashback_used := least(coalesce(v_customer.cashback_balance,0), v_subtotal);
  end if;
  v_total := greatest(v_subtotal - v_cashback_used, 0);
  v_earned := round(v_total * coalesce(v_store.cashback_percentage,5) / 100, 2);

  insert into payments (store_id, tab_id, method, amount, status,
                        qr_code_payload, idempotency_key)
  values (v_tab.store_id, p_tab_id, p_method, v_total, 'APPROVED',
          p_qr_code_payload, p_idempotency_key);

  if v_cashback_used > 0 then
    insert into payments (store_id, tab_id, method, amount, status, idempotency_key)
    values (v_tab.store_id, p_tab_id, 'CASHBACK', v_cashback_used, 'APPROVED',
            p_idempotency_key || ':cashback');
  end if;

  update order_items set kitchen_status = 'PENDING'
   where tab_id = p_tab_id and kitchen_status = 'AWAITING_PAYMENT';

  update tabs set status = 'PAID', subtotal = v_subtotal,
         cashback_used = v_cashback_used, total = v_total, closed_at = now()
   where id = p_tab_id;

  if v_customer.id is not null then
    update customers set
      cashback_balance = coalesce(cashback_balance,0) - v_cashback_used + v_earned,
      total_orders = coalesce(total_orders,0) + 1,
      last_visit_at = now()
    where id = v_customer.id;
  end if;

  insert into audit_logs (store_id, actor, action, entity, entity_id, details)
  values (v_tab.store_id, 'mesa', 'payment_approved', 'tabs', p_tab_id::text,
          jsonb_build_object('method', p_method, 'total', v_total,
                             'cashback_used', v_cashback_used,
                             'cashback_earned', v_earned,
                             'idempotency_key', p_idempotency_key));

  return jsonb_build_object('duplicated', false, 'subtotal', v_subtotal,
    'cashback_used', v_cashback_used, 'total', v_total,
    'cashback_earned', v_earned);
end $$;

-- 8) RPC do KDS (transição de status com auditoria)
create or replace function advance_kitchen_status(p_item_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_item order_items%rowtype;
begin
  if p_status not in ('PENDING','PREPARING','READY','DELIVERED') then
    raise exception 'status inválido';
  end if;
  update order_items set kitchen_status = p_status
   where id = p_item_id returning * into v_item;
  if not found then raise exception 'item não encontrado'; end if;
  insert into audit_logs (store_id, actor, action, entity, entity_id, details)
  values (v_item.store_id, 'kds', 'kitchen_status', 'order_items',
          p_item_id::text, jsonb_build_object('status', p_status));
end $$;

grant execute on function create_order(uuid, text, jsonb) to anon, authenticated;
grant execute on function complete_payment(uuid, text, text, boolean, text) to anon, authenticated;
grant execute on function advance_kitchen_status(uuid, text) to anon, authenticated;

-- 9) Endurecimento RLS: escrita direta do anon sai de pedidos/pagamentos;
--    mutações passam pelas RPCs acima. Leitura continua para Realtime/polling.
drop policy if exists mvp_all_order_items on order_items;
drop policy if exists order_items_select on order_items;
create policy order_items_select on order_items for select using (true);

drop policy if exists mvp_all_payments on payments;
drop policy if exists payments_select on payments;
create policy payments_select on payments for select using (true);

-- tabs/customers: anon abre comanda/cadastro, mas não altera saldo nem fecha conta.
drop policy if exists mvp_all_tabs on tabs;
drop policy if exists tabs_select on tabs;
drop policy if exists tabs_insert on tabs;
create policy tabs_select on tabs for select using (true);
create policy tabs_insert on tabs for insert with check (true);

drop policy if exists mvp_all_customers on customers;
drop policy if exists customers_select on customers;
drop policy if exists customers_insert on customers;
create policy customers_select on customers for select using (true);
create policy customers_insert on customers for insert with check (true);

-- 10) Confirmação externa (webhook do gateway) via RPC — a rota valida o
--     segredo do webhook antes de chamar. Em produção, restringir esta RPC
--     à service_role e usar a chave secreta só no servidor.
create or replace function confirm_external_payment(
  p_external_reference text,
  p_status text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_payment payments%rowtype;
begin
  if p_status not in ('APPROVED','FAILED') then
    raise exception 'status inválido';
  end if;
  update payments set status = p_status
   where external_reference = p_external_reference
     and status = 'PENDING'
  returning * into v_payment;
  if not found then
    return jsonb_build_object('updated', 0, 'duplicated_or_missing', true);
  end if;
  if p_status = 'APPROVED' then
    update order_items set kitchen_status = 'PENDING'
     where tab_id = v_payment.tab_id and kitchen_status = 'AWAITING_PAYMENT';
    update tabs set status = 'PAID', closed_at = now() where id = v_payment.tab_id;
  end if;
  insert into audit_logs (store_id, actor, action, entity, entity_id, details)
  values (v_payment.store_id, 'webhook', 'payment_' || lower(p_status),
          'payments', v_payment.id::text,
          jsonb_build_object('external_reference', p_external_reference));
  return jsonb_build_object('updated', 1, 'tab_id', v_payment.tab_id);
end $$;
grant execute on function confirm_external_payment(text, text) to anon, authenticated;

-- 11) Criação da cobrança Pix pendente via RPC (valor calculado no banco)
create or replace function create_pix_payment(
  p_tab_id uuid,
  p_external_reference text,
  p_qr_code_payload text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_tab tabs%rowtype; v_amount numeric; v_id uuid;
begin
  select * into v_tab from tabs where id = p_tab_id;
  if not found then raise exception 'comanda não encontrada'; end if;
  select coalesce(sum(quantity * unit_price),0) into v_amount
    from order_items where tab_id = p_tab_id;
  insert into payments (store_id, tab_id, method, amount, status,
                        external_reference, qr_code_payload, idempotency_key)
  values (v_tab.store_id, p_tab_id, 'PIX', v_amount, 'PENDING',
          p_external_reference, p_qr_code_payload, p_external_reference)
  on conflict (idempotency_key) where idempotency_key is not null do nothing
  returning id into v_id;
  return jsonb_build_object('payment_id', v_id, 'amount', v_amount);
end $$;
grant execute on function create_pix_payment(uuid, text, text) to anon, authenticated;
