-- Kiosk · migração 005: Pix via gateway (Mercado Pago)
-- 1) create_pix_payment aceita cashback abatido (limitado ao saldo real
--    do cliente e ao subtotal) e grava a linha CASHBACK pendente.
-- 2) confirm_external_payment, ao aprovar, fecha a comanda com totais,
--    libera a cozinha, debita o cashback usado e credita o novo.

create or replace function create_pix_payment(
  p_tab_id uuid,
  p_external_reference text,
  p_qr_code_payload text,
  p_cashback_amount numeric default 0
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_tab tabs%rowtype;
  v_subtotal numeric;
  v_balance numeric := 0;
  v_cashback numeric;
  v_amount numeric;
  v_id uuid;
begin
  select * into v_tab from tabs where id = p_tab_id;
  if not found then raise exception 'comanda não encontrada'; end if;
  select coalesce(sum(quantity * unit_price), 0) into v_subtotal
    from order_items where tab_id = p_tab_id;
  if v_tab.customer_id is not null then
    select cashback_balance into v_balance from customers where id = v_tab.customer_id;
  end if;
  v_cashback := least(greatest(coalesce(p_cashback_amount, 0), 0),
                      coalesce(v_balance, 0), v_subtotal);
  v_amount := v_subtotal - v_cashback;

  insert into payments (store_id, tab_id, method, amount, status,
                        external_reference, qr_code_payload, idempotency_key)
  values (v_tab.store_id, p_tab_id, 'PIX', v_amount, 'PENDING',
          p_external_reference, p_qr_code_payload, p_external_reference)
  on conflict (idempotency_key) where idempotency_key is not null do nothing
  returning id into v_id;

  if v_id is not null and v_cashback > 0 then
    insert into payments (store_id, tab_id, method, amount, status,
                          external_reference, idempotency_key)
    values (v_tab.store_id, p_tab_id, 'CASHBACK', v_cashback, 'PENDING',
            p_external_reference || ':cashback',
            p_external_reference || ':cashback')
    on conflict (idempotency_key) where idempotency_key is not null do nothing;
  end if;

  return jsonb_build_object('payment_id', v_id, 'amount', v_amount,
                            'subtotal', v_subtotal, 'cashback_used', v_cashback);
end $$;
grant execute on function create_pix_payment(uuid, text, text, numeric)
  to anon, authenticated;

create or replace function confirm_external_payment(
  p_external_reference text,
  p_status text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_payment payments%rowtype;
  v_tab tabs%rowtype;
  v_subtotal numeric;
  v_cashback_used numeric := 0;
  v_percentage numeric := 5;
  v_earned numeric := 0;
begin
  if p_status not in ('APPROVED', 'FAILED') then
    raise exception 'status inválido';
  end if;
  update payments set status = p_status
   where external_reference = p_external_reference
     and status = 'PENDING'
  returning * into v_payment;
  if not found then
    return jsonb_build_object('updated', 0, 'duplicated_or_missing', true);
  end if;

  -- Linha de cashback acompanha o destino do Pix.
  update payments set status = p_status
   where external_reference = p_external_reference || ':cashback'
     and status = 'PENDING'
  returning amount into v_cashback_used;
  v_cashback_used := coalesce(v_cashback_used, 0);

  if p_status = 'APPROVED' then
    select * into v_tab from tabs where id = v_payment.tab_id for update;
    select coalesce(sum(quantity * unit_price), 0) into v_subtotal
      from order_items where tab_id = v_payment.tab_id;
    select coalesce(cashback_percentage, 5) into v_percentage
      from stores where id = v_payment.store_id;
    v_earned := round(v_payment.amount * v_percentage / 100, 2);

    update order_items set kitchen_status = 'PENDING'
     where tab_id = v_payment.tab_id and kitchen_status = 'AWAITING_PAYMENT';
    update tabs
       set status = 'PAID', closed_at = now(),
           subtotal = v_subtotal, cashback_used = v_cashback_used,
           total = v_payment.amount
     where id = v_payment.tab_id;

    if v_tab.customer_id is not null then
      update customers
         set cashback_balance = greatest(0, cashback_balance - v_cashback_used) + v_earned,
             total_orders = total_orders + 1,
             last_visit_at = now()
       where id = v_tab.customer_id;
    end if;
  end if;

  insert into audit_logs (store_id, actor, action, entity, entity_id, details)
  values (v_payment.store_id, 'webhook', 'payment_' || lower(p_status),
          'payments', v_payment.id::text,
          jsonb_build_object('external_reference', p_external_reference,
                             'cashback_used', v_cashback_used,
                             'cashback_earned', v_earned));
  return jsonb_build_object('updated', 1, 'tab_id', v_payment.tab_id,
                            'cashback_earned', v_earned);
end $$;
grant execute on function confirm_external_payment(text, text)
  to anon, authenticated;
