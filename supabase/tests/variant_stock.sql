-- Verifies per-variant stock. Run as postgres in the SQL Editor, after
-- 20261203000000_variant_stock.sql. Everything is rolled back at the end;
-- a failed check raises an exception naming it.

begin;

insert into public.businesses (id, name, slug)
values ('b0000000-0000-4000-8000-000000000001', 'Variant Stock Test', 'variant-stock-test');

insert into public.products (id, business_id, title, price, stock, delivery_minutes, variants, extras) values
  ('b0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-000000000001',
   'Variant Pizza', 10, 0, 20,
   '[{"name":"Medium","price":0,"stock":3},{"name":"Large","price":4,"stock":1}]', '[]'),
  ('b0000000-0000-4000-8000-0000000000c2', 'b0000000-0000-4000-8000-000000000001',
   'Plain Soda', 2, 5, 5, '[]', '[]');

-- The total follows the variants.
do $$
begin
  if (select stock from public.products where id = 'b0000000-0000-4000-8000-0000000000c1') <> 4 then
    raise exception 'insert_sets_total_from_variants';
  end if;
end $$;

-- Selling two Medium only takes stock from Medium.
select public.place_order(jsonb_build_object(
  'business_id', 'b0000000-0000-4000-8000-000000000001',
  'customer_name', 'Stock Check', 'room_number', '1', 'payment_method', 'cash',
  'items', jsonb_build_array(
    jsonb_build_object('product_id', 'b0000000-0000-4000-8000-0000000000c1', 'quantity', 2, 'variant', 'Medium'),
    jsonb_build_object('product_id', 'b0000000-0000-4000-8000-0000000000c2', 'quantity', 1))));

do $$
declare medium integer; large integer; total integer; soda integer; amount numeric;
begin
  select (v->>'stock')::integer into medium
    from public.products p, jsonb_array_elements(p.variants) v
   where p.id = 'b0000000-0000-4000-8000-0000000000c1' and v->>'name' = 'Medium';
  select (v->>'stock')::integer into large
    from public.products p, jsonb_array_elements(p.variants) v
   where p.id = 'b0000000-0000-4000-8000-0000000000c1' and v->>'name' = 'Large';
  select stock into total from public.products where id = 'b0000000-0000-4000-8000-0000000000c1';
  select stock into soda from public.products where id = 'b0000000-0000-4000-8000-0000000000c2';
  select o.total into amount from public.orders o where o.business_id = 'b0000000-0000-4000-8000-000000000001';
  if medium <> 1 or large <> 1 then raise exception 'sale_only_lowers_chosen_variant: medium=% large=%', medium, large; end if;
  if total <> 2 then raise exception 'sale_refreshes_total: %', total; end if;
  if soda <> 4 then raise exception 'plain_product_still_lowers_its_stock: %', soda; end if;
  if amount <> 22 then raise exception 'sale_total: %', amount; end if;
end $$;

-- A sold-out variant refuses the sale, but its sibling still sells.
do $$
begin
  begin
    perform public.place_order(jsonb_build_object(
      'business_id', 'b0000000-0000-4000-8000-000000000001',
      'customer_name', 'Stock Check', 'room_number', '1', 'payment_method', 'cash',
      'items', jsonb_build_array(
        jsonb_build_object('product_id', 'b0000000-0000-4000-8000-0000000000c1', 'quantity', 2, 'variant', 'Medium'))));
    raise exception 'oversell_variant_must_fail';
  exception when others then
    if sqlerrm <> 'Item unavailable' then raise; end if;
  end;

  perform public.place_order(jsonb_build_object(
    'business_id', 'b0000000-0000-4000-8000-000000000001',
    'customer_name', 'Stock Check', 'room_number', '1', 'payment_method', 'cash',
    'items', jsonb_build_array(
      jsonb_build_object('product_id', 'b0000000-0000-4000-8000-0000000000c1', 'quantity', 1, 'variant', 'Large'))));
end $$;

-- A variant product needs a variant, and a plain product must not get one.
do $$
begin
  begin
    perform public.place_order(jsonb_build_object(
      'business_id', 'b0000000-0000-4000-8000-000000000001',
      'customer_name', 'Stock Check', 'room_number', '1', 'payment_method', 'cash',
      'items', jsonb_build_array(
        jsonb_build_object('product_id', 'b0000000-0000-4000-8000-0000000000c1', 'quantity', 1))));
    raise exception 'missing_variant_must_fail';
  exception when others then
    if sqlerrm <> 'Invalid variant' then raise; end if;
  end;
  begin
    perform public.place_order(jsonb_build_object(
      'business_id', 'b0000000-0000-4000-8000-000000000001',
      'customer_name', 'Stock Check', 'room_number', '1', 'payment_method', 'cash',
      'items', jsonb_build_array(
        jsonb_build_object('product_id', 'b0000000-0000-4000-8000-0000000000c2', 'quantity', 1, 'variant', 'Big'))));
    raise exception 'variant_on_plain_product_must_fail';
  exception when others then
    if sqlerrm <> 'Invalid variant' then raise; end if;
  end;
end $$;

-- Editing a variant's stock refreshes the total; negative stock is refused.
update public.products
set variants = '[{"name":"Medium","price":0,"stock":7},{"name":"Large","price":4,"stock":5}]'
where id = 'b0000000-0000-4000-8000-0000000000c1';
do $$
begin
  if (select stock from public.products where id = 'b0000000-0000-4000-8000-0000000000c1') <> 12 then
    raise exception 'update_refreshes_total';
  end if;
  begin
    update public.products
    set variants = '[{"name":"Medium","price":0,"stock":-1}]'
    where id = 'b0000000-0000-4000-8000-0000000000c1';
    raise exception 'negative_variant_stock_must_fail';
  exception when others then
    if sqlerrm <> 'Item unavailable' then raise; end if;
  end;
end $$;

select 'variant_stock: all checks passed' as result;
rollback;
