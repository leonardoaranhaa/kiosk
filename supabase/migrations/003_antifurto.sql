-- ComandaFast — Antifurto: localização no heartbeat + auditoria de bloqueio
alter table tables_devices add column if not exists last_lat double precision;
alter table tables_devices add column if not exists last_lng double precision;

create or replace function audit_device_lock()
returns trigger language plpgsql as $$
begin
  if new.is_locked is distinct from old.is_locked then
    insert into audit_logs (store_id, actor, action, entity, entity_id, details)
    values (new.store_id, 'admin',
            case when new.is_locked then 'device_locked' else 'device_unlocked' end,
            'tables_devices', new.id::text,
            jsonb_build_object('table_number', new.table_number));
  end if;
  return new;
end $$;
drop trigger if exists trg_audit_device_lock on tables_devices;
create trigger trg_audit_device_lock
  after update of is_locked on tables_devices
  for each row execute function audit_device_lock();
