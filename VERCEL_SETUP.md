# Produção: Vercel + Supabase

## 1. Banco (Supabase → SQL Editor)

Rode as migrações de `supabase/migrations/` nesta ordem, cada uma uma vez só:

1. `20261001000000_room_service.sql`
2. `20261001010000_sales_features.sql`
3. `20261001020000_product_weight.sql`
4. `20261002000000_multi_business.sql`
5. `20261003000000_principal_business.sql`
6. `20261003010000_product_measure.sql`
7. `20261004000000_finance.sql`
8. `20261005000000_customer_accounts.sql`
9. `20261006000000_menu_discovery.sql`
10. `20261202000000_owners_and_roles.sql`: donos dos produtos, papel `partner` e valor por linha

Depois da última, rode `supabase/tests/owners_and_roles.sql`. Ele precisa terminar com
`owners_and_roles: all checks passed` e não grava nada.

## 2. Logins do painel

1. Supabase → Authentication → Users → **Add user**: crie cada login com e-mail e senha
   (Vitor/Lucca e Asher). Senhas não vão para o repositório nem para mensagens.
2. Troque os e-mails de exemplo em `supabase/setup-admins.sql` e rode o arquivo.
3. O `select` do final precisa mostrar cada e-mail com o papel certo
   (`admin`, ou `partner` + `asher`).

## 3. Login dos clientes (Google)

Supabase → Authentication → Providers → Google ativo. Em URL Configuration, inclua o domínio
da Vercel e `https://<domínio>/auth/callback` nas URLs de redirecionamento.

## 4. Vercel

Variáveis de ambiente (veja `.env.example`):

| Variável | Onde achar |
|----------|------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Settings → API keys (publishable) |
| `SUPABASE_SECRET_KEY` | Supabase → Settings → API keys (secret). Só no servidor. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Bot que recebe o aviso de cada pedido novo |

Framework preset: **Next.js**.

## 5. Depois do deploy

- Entre em `/admin` com o login de Vitor/Lucca e marque, em **Menu & stock**, quais produtos são do Asher
  (campo **Owner**, ao editar o produto).
- Preencha o custo de compra de cada produto para o lucro sair certo.
- Se havia vendas reais antes da migração de donos: depois de marcar os produtos do Asher, rode
  `supabase/resnapshot-owners.sql` uma vez (troque a data pela data em que a migração foi aplicada).
  Sem isso, as vendas antigas dos itens do Asher continuam contadas para Vitor/Lucca.
