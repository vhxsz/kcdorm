-- Run ONCE, after the main administrator has marked Asher's products in
-- /admin. Sales made before the owners migration were all recorded as
-- Vitor/Lucca, because no product had an owner yet. This copies each
-- product's current owner onto those older sold lines.
--
-- Replace the date below with the moment 20261202000000_owners_and_roles.sql
-- was applied. Lines sold after that already store the right owner and are
-- not touched.

begin;

alter table public.order_items disable trigger update_order_cost_after_item;

update public.order_items oi
set owner_snapshot = p.owner
from public.products p, public.orders o
where p.id = oi.product_id
  and o.id = oi.order_id
  and o.created_at < timestamptz '2026-12-02 00:00:00-05'
  and oi.owner_snapshot is distinct from p.owner;

alter table public.order_items enable trigger update_order_cost_after_item;

-- Check: sold lines per owner before the cutoff.
select oi.owner_snapshot, count(*) as lines, sum(oi.line_total) as revenue
from public.order_items oi
join public.orders o on o.id = oi.order_id
where o.created_at < timestamptz '2026-12-02 00:00:00-05'
group by oi.owner_snapshot;

commit;
