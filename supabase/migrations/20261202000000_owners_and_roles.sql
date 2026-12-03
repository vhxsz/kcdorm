-- Product owners (Vitor/Lucca or Asher), a limited "partner" administrator
-- role, and per-line sale values so mixed orders can be split by owner.
-- Apply after 20261006000000_menu_discovery.sql.

-- Owners ---------------------------------------------------------------------
alter table public.products
  add column if not exists owner text not null default 'vitor_lucca'
  check (owner in ('vitor_lucca', 'asher'));

create index if not exists idx_products_business_owner
  on public.products (business_id, owner, active);

-- Administrator roles --------------------------------------------------------
alter table public.admin_users
  add column if not exists role text not null default 'admin'
    check (role in ('admin', 'partner')),
  add column if not exists owner text
    check (owner in ('vitor_lucca', 'asher'));

alter table public.admin_users
  drop constraint if exists admin_users_partner_owner;
alter table public.admin_users
  add constraint admin_users_partner_owner check (role = 'admin' or owner is not null);

create or replace function private.is_full_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admin_users
    where user_id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function private.current_owner_scope() returns text
language sql stable security definer set search_path = '' as $$
  select owner from public.admin_users
  where user_id = (select auth.uid()) and role = 'partner';
$$;

revoke all on function private.is_full_admin() from public;
revoke all on function private.current_owner_scope() from public;
grant execute on function private.is_full_admin() to authenticated;
grant execute on function private.current_owner_scope() to authenticated;

-- Per-line values on sold items ---------------------------------------------
alter table public.order_items
  add column if not exists owner_snapshot text not null default 'vitor_lucca'
    check (owner_snapshot in ('vitor_lucca', 'asher')),
  add column if not exists line_total numeric(10,2) not null default 0
    check (line_total >= 0);

create index if not exists idx_order_items_owner
  on public.order_items (owner_snapshot, order_id);

-- Backfill historical lines. The cost trigger is paused so these updates do
-- not rewrite confirmed orders (which validate_order_payment forbids).
alter table public.order_items disable trigger update_order_cost_after_item;

update public.order_items oi
set owner_snapshot = p.owner
from public.products p
where p.id = oi.product_id;

-- Older lines stored only the base price, while orders.total also includes
-- sizes and extras. Split each order's real total across its lines in
-- proportion to the base price, putting the rounding remainder on the last
-- line, so the lines of every order add up to orders.total.
with base as (
  select oi.id, oi.order_id, o.total,
         oi.unit_price * oi.quantity as base_amount,
         sum(oi.unit_price * oi.quantity) over (partition by oi.order_id) as order_base,
         count(*) over (partition by oi.order_id) as line_count,
         row_number() over (partition by oi.order_id order by oi.id) as position
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.line_total = 0
),
shares as (
  select id, order_id, total, line_count, position,
         case when order_base > 0 then round(total * base_amount / order_base, 2)
              else round(total / line_count, 2) end as share
  from base
),
final as (
  select id,
         case when position = line_count
              then total - coalesce(sum(share) over (partition by order_id order by position
                                                     rows between unbounded preceding and 1 preceding), 0)
              else share end as amount
  from shares
)
update public.order_items oi
set line_total = greatest(final.amount, 0)
from final
where final.id = oi.id;

alter table public.order_items enable trigger update_order_cost_after_item;

create or replace function private.capture_item_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select cost_price, owner
    into new.purchase_cost_snapshot, new.owner_snapshot
  from public.products where id = new.product_id;
  return new;
end $$;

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
    if product.id is null or product.stock < (line->>'quantity')::integer then
      raise exception 'Item unavailable';
    end if;
    if nullif(line->>'variant', '') is not null and not exists (
      select 1 from jsonb_array_elements(product.variants) variant where variant->>'name' = line->>'variant'
    ) then
      raise exception 'Invalid variant';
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

    update public.products
    set stock = stock - (line->>'quantity')::integer, updated_at = now()
    where id = product.id and business_id = requested_business;
  end loop;

  update public.orders set total = amount where id = new_order.id returning * into new_order;

  return jsonb_build_object('id', new_order.id, 'order_number', new_order.order_number,
                            'total', new_order.total, 'status', new_order.status);
end $$;

revoke all on function public.place_order(jsonb) from public, anon, authenticated;
grant execute on function public.place_order(jsonb) to service_role;

-- Access rules ---------------------------------------------------------------
-- The storefront reads the menu through the server, so products are no
-- longer readable directly by visitors or customers. This keeps purchase
-- costs and owners private.
drop policy if exists "public reads active products" on public.products;
drop policy if exists "business admins insert products" on public.products;
drop policy if exists "business admins update products" on public.products;
revoke select on public.products from anon;

create policy "admins read scoped products" on public.products
  for select to authenticated
  using (
    business_id = (select private.current_business_id())
    and ((select private.current_owner_scope()) is null or owner = (select private.current_owner_scope()))
  );
create policy "admins insert scoped products" on public.products
  for insert to authenticated
  with check (
    business_id = (select private.current_business_id())
    and ((select private.current_owner_scope()) is null or owner = (select private.current_owner_scope()))
  );
create policy "admins update scoped products" on public.products
  for update to authenticated
  using (
    business_id = (select private.current_business_id())
    and ((select private.current_owner_scope()) is null or owner = (select private.current_owner_scope()))
  )
  with check (
    business_id = (select private.current_business_id())
    and ((select private.current_owner_scope()) is null or owner = (select private.current_owner_scope()))
  );

drop policy if exists "business admins read orders" on public.orders;
drop policy if exists "business admins update orders" on public.orders;
drop policy if exists "business admins delete pending orders" on public.orders;
create policy "main admins read orders" on public.orders
  for select to authenticated
  using (business_id = (select private.current_business_id()) and (select private.is_full_admin()));
create policy "main admins update orders" on public.orders
  for update to authenticated
  using (business_id = (select private.current_business_id()) and (select private.is_full_admin()))
  with check (business_id = (select private.current_business_id()) and (select private.is_full_admin()));
create policy "main admins delete pending orders" on public.orders
  for delete to authenticated
  using (
    business_id = (select private.current_business_id())
    and (select private.is_full_admin())
    and payment_status = 'pending'
  );

-- order_items checks the parent order with a security definer helper so the
-- partner, who cannot read orders, can still read their own sold lines.
create or replace function private.order_in_current_business(target_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders
    where id = target_order
      and business_id = (
        select business_id from public.admin_users where user_id = (select auth.uid())
      )
  );
$$;
revoke all on function private.order_in_current_business(uuid) from public;
grant execute on function private.order_in_current_business(uuid) to authenticated;

drop policy if exists "business admins read order items" on public.order_items;
create policy "admins read scoped order items" on public.order_items
  for select to authenticated
  using (
    private.order_in_current_business(order_id)
    and ((select private.current_owner_scope()) is null or owner_snapshot = (select private.current_owner_scope()))
  );

drop policy if exists "business admins insert product categories" on public.product_categories;
drop policy if exists "business admins update product categories" on public.product_categories;
drop policy if exists "business admins delete product categories" on public.product_categories;
create policy "main admins insert product categories" on public.product_categories
  for insert to authenticated
  with check (business_id = (select private.current_business_id()) and (select private.is_full_admin()));
create policy "main admins update product categories" on public.product_categories
  for update to authenticated
  using (business_id = (select private.current_business_id()) and (select private.is_full_admin()))
  with check (business_id = (select private.current_business_id()) and (select private.is_full_admin()));
create policy "main admins delete product categories" on public.product_categories
  for delete to authenticated
  using (business_id = (select private.current_business_id()) and (select private.is_full_admin()));

-- Product images: uploads go through the server, but a partner must not be
-- able to replace or delete house images directly through Storage.
drop policy if exists "admins upload product images" on storage.objects;
drop policy if exists "admins update product images" on storage.objects;
drop policy if exists "admins delete product images" on storage.objects;
create policy "main admins upload product images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-images' and (select private.is_full_admin()));
create policy "main admins update product images" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-images' and (select private.is_full_admin()))
  with check (bucket_id = 'product-images' and (select private.is_full_admin()));
create policy "main admins delete product images" on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-images' and (select private.is_full_admin()));
