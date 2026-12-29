-- ComandaFast — Login do dono: membros por loja + RLS de escrita
create table if not exists store_members (
  id uuid primary key default uuid_generate_v4(),
  store_id uuid not null references stores(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'owner' check (role in ('owner','kitchen')),
  created_at timestamp with time zone default now(),
  unique (store_id, user_id)
);
alter table store_members enable row level security;
drop policy if exists store_members_select_own on store_members;
create policy store_members_select_own on store_members
  for select using (user_id = auth.uid());

create or replace function is_store_member(p_store_id uuid)
returns boolean language sql security definer set search_path = public as $$
  select exists (
    select 1 from store_members
    where store_id = p_store_id and user_id = auth.uid()
  );
$$;

-- Primeiro usuário logado reivindica a loja (dono). Depois disso, só
-- membros existentes entram — convites ficam para a próxima etapa.
create or replace function claim_store(p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store stores%rowtype; v_members int;
begin
  if auth.uid() is null then raise exception 'faça login primeiro'; end if;
  select * into v_store from stores where slug = p_slug;
  if not found then raise exception 'loja não encontrada'; end if;
  select count(*) into v_members from store_members where store_id = v_store.id;
  if v_members = 0 then
    insert into store_members (store_id, user_id, role)
    values (v_store.id, auth.uid(), 'owner');
    insert into audit_logs (store_id, actor, action, entity, entity_id)
    values (v_store.id, 'auth', 'store_claimed', 'stores', v_store.id::text);
    return jsonb_build_object('claimed', true, 'role', 'owner');
  end if;
  if is_store_member(v_store.id) then
    return jsonb_build_object('claimed', false, 'member', true);
  end if;
  return jsonb_build_object('claimed', false, 'member', false);
end $$;
grant execute on function claim_store(text) to authenticated;
grant execute on function is_store_member(uuid) to anon, authenticated;

-- Escrita de catálogo/anúncios/dispositivos/loja: só membro logado.
-- Leitura pública continua (cardápio da mesa, screensaver, heartbeat visual).
do $$
declare t text;
begin
  foreach t in array array['products','categories','local_ads','tables_devices','stores']
  loop
    execute format('drop policy if exists mvp_all_%s on %s', t, t);
    execute format('drop policy if exists %s_select on %s', t, t);
    execute format('create policy %s_select on %s for select using (true)', t, t);
  end loop;
end $$;

drop policy if exists products_write on products;
create policy products_write on products for all
  using (is_store_member(store_id)) with check (is_store_member(store_id));
drop policy if exists categories_write on categories;
create policy categories_write on categories for all
  using (is_store_member(store_id)) with check (is_store_member(store_id));
drop policy if exists local_ads_write on local_ads;
create policy local_ads_write on local_ads for all
  using (is_store_member(store_id)) with check (is_store_member(store_id));
drop policy if exists tables_devices_write on tables_devices;
create policy tables_devices_write on tables_devices for all
  using (is_store_member(store_id)) with check (is_store_member(store_id));
drop policy if exists stores_write on stores;
create policy stores_write on stores for all
  using (is_store_member(id)) with check (is_store_member(id));

-- Cozinha só avança pedido logada (mesa/cliente não usam esta RPC).
revoke execute on function advance_kitchen_status(uuid, text) from anon;
grant execute on function advance_kitchen_status(uuid, text) to authenticated;

-- Heartbeat do display continua sem login, mas só via RPC limitada
-- (não dá escrita livre na tabela de dispositivos).
create or replace function device_ping(
  p_slug text, p_table_number text, p_battery int default null,
  p_wifi text default null, p_lat double precision default null,
  p_lng double precision default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  update tables_devices d set
    last_ping_at = now(),
    battery_level = coalesce(p_battery, d.battery_level),
    last_wifi_ssid = coalesce(p_wifi, d.last_wifi_ssid),
    last_lat = coalesce(p_lat, d.last_lat),
    last_lng = coalesce(p_lng, d.last_lng)
  from stores s
  where d.store_id = s.id and s.slug = p_slug
    and d.table_number = p_table_number;
end $$;
grant execute on function device_ping(text, text, int, text, double precision, double precision)
  to anon, authenticated;
revoke execute on function advance_kitchen_status(uuid, text) from public;
