-- Links Supabase Auth users to the admin panel with the right role.
--
-- 1. Create each user (email + password) in Supabase → Authentication → Users.
-- 2. Replace the example emails below. Add or remove lines as needed:
--      'admin'   → Vitor/Lucca: sees and changes everything.
--      'partner' → limited to the products and finances of one owner.
-- 3. Run this file in the SQL Editor. It is safe to run again.

with wanted(email, role, owner) as (
  values
    ('admin@example.com', 'admin', null),
    ('asher@example.com', 'partner', 'asher')
)
insert into public.admin_users (user_id, business_id, role, owner)
select u.id, b.id, w.role, w.owner
from wanted w
join auth.users u on lower(u.email) = lower(w.email)
cross join public.businesses b
where b.slug = 'main'
on conflict (user_id) do update
set business_id = excluded.business_id,
    role = excluded.role,
    owner = excluded.owner;

-- Check: every email above must appear here with the expected role.
-- A missing email means the user was not created in Authentication yet.
select u.email, au.role, au.owner
from public.admin_users au
join auth.users u on u.id = au.user_id
order by au.role, u.email;
