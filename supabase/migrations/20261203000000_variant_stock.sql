-- Each variant keeps its own stock inside products.variants[].stock.
-- products.stock stays as the total of the variants, so every screen that
-- reads it keeps working. Apply after 20261202000000_owners_and_roles.sql.

-- Keep products.stock equal to the sum of the variants' stock, and refuse
-- negative variant stock (which means an order asked for more than was left).
create or replace function private.sync_product_stock() returns trigger
language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(new.variants) = 'array' and jsonb_array_length(new.variants) > 0 then
    if exists (
      select 1 from jsonb_array_elements(new.variants) variant
      where coalesce((variant->>'stock')::integer, 0) < 0
    ) then
      raise exception 'Item unavailable';
    end if;
    new.stock := (
      select coalesce(sum(coalesce((variant->>'stock')::integer, 0)), 0)
      from jsonb_array_elements(new.variants) variant
    );
  end if;
  return new;
end $$;

drop trigger if exists sync_product_stock on public.products;
create trigger sync_product_stock before insert or update of variants, stock on public.products
for each row execute function private.sync_product_stock();

-- Existing variants start with the stock the product has today, so nothing
-- sells out the moment this runs. Adjust each one in /admin afterwards.
update public.products p
set variants = (
  select jsonb_agg(
           case when variant->'stock' is not null then variant
                else variant || jsonb_build_object('stock', p.stock) end
           order by position)
  from jsonb_array_elements(p.variants) with ordinality as entry(variant, position)
)
where jsonb_typeof(p.variants) = 'array' and jsonb_array_length(p.variants) > 0;

create or replace function public.place_order(payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  new_order public.orders;
  line jsonb;
  product public.products;
  selected_variant jsonb;
  saved_extras jsonb;
  line_amount numeric(10,2);
  amount numeric(10,2) := 0;
  requested_business uuid := (payload->>'business_id')::uuid;
begin
  if not exists (select 1 from public.businesses where id = requested_business and active = true) then
    raise exception 'Business unavailable';
  end if;

  for line in select * from jsonb_array_elements(payload->'items') loop
    select * into product from public.products
      where id = (line->>'product_id')::uuid and business_id = requested_business and active = true
      for update;
    if product.id is null then
      raise exception 'Item unavailable';
    end if;

    selected_variant := null;
    if jsonb_array_length(product.variants) > 0 then
      -- A product with variants is always sold as one of them.
      select variant into selected_variant
      from jsonb_array_elements(product.variants) variant
      where variant->>'name' = nullif(line->>'variant', '')
      limit 1;
      if selected_variant is null then
        raise exception 'Invalid variant';
      end if;
      if coalesce((selected_variant->>'stock')::integer, 0) < (line->>'quantity')::integer then
        raise exception 'Item unavailable';
      end if;
    else
      if nullif(line->>'variant', '') is not null then
        raise exception 'Invalid variant';
      end if;
      if product.stock < (line->>'quantity')::integer then
        raise exception 'Item unavailable';
      end if;
    end if;
  end loop;

  insert into public.orders(business_id, customer_name, room_number, scheduled_for, payment_method, status, total)
  values (
    requested_business, payload->>'customer_name', payload->>'room_number',
    nullif(payload->>'scheduled_for', '')::timestamptz, payload->>'payment_method',
    case when payload->>'scheduled_for' is null then 'new' else 'scheduled' end, 0
  )
  returning * into new_order;

  for line in select * from jsonb_array_elements(payload->'items') loop
    select * into product from public.products
      where id = (line->>'product_id')::uuid and business_id = requested_business
      for update;

    selected_variant := null;
    if nullif(line->>'variant', '') is not null then
      select variant into selected_variant
      from jsonb_array_elements(product.variants) variant
      where variant->>'name' = line->>'variant'
      limit 1;
    end if;

    line_amount := (
      product.price
      + coalesce((selected_variant->>'price')::numeric, 0)
      + coalesce((
          select sum((extra->>'price')::numeric)
          from jsonb_array_elements(product.extras) extra
          where extra->>'name' in (select jsonb_array_elements_text(coalesce(line->'extras', '[]'::jsonb)))
        ), 0)
    ) * (line->>'quantity')::integer;
    amount := amount + line_amount;

    saved_extras := coalesce(line->'extras', '[]'::jsonb);
    if nullif(line->>'variant', '') is not null then
      saved_extras := saved_extras || jsonb_build_array('Size: ' || (line->>'variant'));
    end if;

    insert into public.order_items(order_id, product_id, title_snapshot, unit_price, quantity, extras, line_total)
    values (new_order.id, product.id, product.title, product.price, (line->>'quantity')::integer, saved_extras, line_amount);

    if selected_variant is not null then
      -- Only the chosen variant loses stock; the trigger refreshes products.stock.
      update public.products
      set variants = (
            select jsonb_agg(
                     case when variant->>'name' = line->>'variant'
                          then jsonb_set(variant, '{stock}',
                                 to_jsonb(coalesce((variant->>'stock')::integer, 0) - (line->>'quantity')::integer))
                          else variant end
                     order by position)
            from jsonb_array_elements(variants) with ordinality as entry(variant, position)
          ),
          updated_at = now()
      where id = product.id and business_id = requested_business;
    else
      update public.products
      set stock = stock - (line->>'quantity')::integer, updated_at = now()
      where id = product.id and business_id = requested_business;
    end if;
  end loop;

  update public.orders set total = amount where id = new_order.id returning * into new_order;

  return jsonb_build_object('id', new_order.id, 'order_number', new_order.order_number,
                            'total', new_order.total, 'status', new_order.status);
end $$;

revoke all on function public.place_order(jsonb) from public, anon, authenticated;
grant execute on function public.place_order(jsonb) to service_role;
