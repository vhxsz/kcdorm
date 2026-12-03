-- Verifies product owners, the partner role and per-line totals.
-- Run as the postgres role (SQL Editor). Everything runs inside one
-- transaction that is rolled back at the end, so no data is kept.
-- Any failed check raises an exception naming the check.

begin;

-- Fixtures ------------------------------------------------------------------
insert into public.businesses (id, name, slug)
values ('a0000000-0000-4000-8000-000000000001', 'Owners Test Store', 'owners-test-store');

insert into auth.users (id, email, aud, role) values
  ('a0000000-0000-4000-8000-0000000000a1', 'admin@owners-check.test', 'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-0000000000a2', 'partner@owners-check.test', 'authenticated', 'authenticated'),
  ('a0000000-0000-4000-8000-0000000000a3', 'customer@owners-check.test', 'authenticated', 'authenticated');

insert into public.admin_users (user_id, business_id, role, owner) values
  ('a0000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-000000000001', 'admin', null),
  ('a0000000-0000-4000-8000-0000000000a2', 'a0000000-0000-4000-8000-000000000001', 'partner', 'asher');

insert into public.products
  (id, business_id, title, price, cost_price, stock, delivery_minutes, variants, extras, owner)
values
  ('a0000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-000000000001',
   'Test House Pizza', 10, 4, 10, 20,
   '[{"name":"Large","price":3}]', '[{"name":"Cheese","price":1.5}]', 'vitor_lucca'),
  ('a0000000-0000-4000-8000-0000000000b2', 'a0000000-0000-4000-8000-000000000001',
   'Test Asher Item', 5, 2, 10, 20, '[]', '[]', 'asher');

select public.place_order(jsonb_build_object(
  'business_id', 'a0000000-0000-4000-8000-000000000001',
  'customer_name', 'Owners Check',
  'room_number', '101',
  'payment_method', 'cash',
  'items', jsonb_build_array(
    jsonb_build_object('product_id', 'a0000000-0000-4000-8000-0000000000b1', 'quantity', 2,
                       'extras', jsonb_build_array('Cheese'), 'variant', 'Large'),
    jsonb_build_object('product_id', 'a0000000-0000-4000-8000-0000000000b2', 'quantity', 1)
  )
));

-- Checks as postgres --------------------------------------------------------
do $$
declare house_total numeric; asher_total numeric; order_total numeric; lines_total numeric;
begin
  select oi.line_total into house_total from public.order_items oi
   where oi.product_id = 'a0000000-0000-4000-8000-0000000000b1' and oi.owner_snapshot = 'vitor_lucca';
  select oi.line_total into asher_total from public.order_items oi
   where oi.product_id = 'a0000000-0000-4000-8000-0000000000b2' and oi.owner_snapshot = 'asher';
  select o.total, sum(oi.line_total) into order_total, lines_total
    from public.orders o join public.order_items oi on oi.order_id = o.id
   where o.business_id = 'a0000000-0000-4000-8000-000000000001' group by o.total;
  if house_total is distinct from 29.00 or asher_total is distinct from 5.00
     or order_total is distinct from 34.00 or lines_total is distinct from order_total then
    raise exception 'mixed_order_split: house=% asher=% order=% lines=%',
      house_total, asher_total, order_total, lines_total;
  end if;
end $$;

update public.products set owner = 'vitor_lucca' where id = 'a0000000-0000-4000-8000-0000000000b2';
do $$
begin
  if not exists (select 1 from public.order_items
                  where product_id = 'a0000000-0000-4000-8000-0000000000b2' and owner_snapshot = 'asher') then
    raise exception 'owner_change_keeps_history';
  end if;
end $$;
update public.products set owner = 'asher' where id = 'a0000000-0000-4000-8000-0000000000b2';

-- Checks as the partner (Asher) --------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a0000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);

do $$
declare affected integer;
begin
  update public.products set price = 1 where id = 'a0000000-0000-4000-8000-0000000000b1';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'partner_cannot_update_house_product: % rows', affected; end if;

  update public.products set stock = 9 where id = 'a0000000-0000-4000-8000-0000000000b2';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'partner_can_update_own_product: % rows', affected; end if;

  begin
    update public.products set owner = 'vitor_lucca' where id = 'a0000000-0000-4000-8000-0000000000b2';
    raise exception 'partner_cannot_give_away_product';
  exception when insufficient_privilege or check_violation then null;
  end;

  begin
    insert into public.products (business_id, title, price, stock, delivery_minutes, owner)
    values ('a0000000-0000-4000-8000-000000000001', 'Sneaky', 1, 1, 5, 'vitor_lucca');
    raise exception 'partner_cannot_create_house_product';
  exception when insufficient_privilege then null;
  end;

  if (select count(*) from public.products) <> 1 then
    raise exception 'partner_sees_only_own_products';
  end if;

  if (select count(*) from public.orders) <> 0 then
    raise exception 'partner_cannot_read_orders';
  end if;

  if (select count(*) from public.order_items) <> 1
     or exists (select 1 from public.order_items where owner_snapshot <> 'asher') then
    raise exception 'partner_reads_only_own_order_items';
  end if;

  begin
    insert into storage.objects (bucket_id, name)
    values ('product-images', 'a0000000-0000-4000-8000-000000000001/house.jpg');
    raise exception 'partner_cannot_write_product_images';
  exception when insufficient_privilege then null;
  end;

  update public.orders set status = 'cancelled';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'partner_cannot_update_orders: % rows', affected; end if;

  begin
    insert into public.product_categories (business_id, name, slug)
    values ('a0000000-0000-4000-8000-000000000001', 'Partner Category', 'partner-category');
    raise exception 'partner_cannot_write_categories';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Checks as the main administrator -----------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);

do $$
declare affected integer;
begin
  update public.products set price = 11 where id = 'a0000000-0000-4000-8000-0000000000b1';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'admin_can_update_house_product: % rows', affected; end if;
  if (select count(*) from public.orders) <> 1 then
    raise exception 'admin_reads_orders';
  end if;
end $$;

-- Checks as a signed-in customer -------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a0000000-0000-4000-8000-0000000000a3","role":"authenticated"}', true);

do $$
begin
  if (select count(*) from public.products) <> 0 then
    raise exception 'customer_cannot_read_products_directly';
  end if;
end $$;

reset role;
select 'owners_and_roles: all checks passed' as result;
rollback;
