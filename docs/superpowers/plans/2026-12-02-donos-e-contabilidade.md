# Donos, acesso do Asher e contabilidade — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Marcar cada produto com um dono interno (Vitor/Lucca ou Asher), dar ao Asher um admin limitado aos itens dele, criar contabilidade geral e por dono, e deixar o projeto limpo para produção.

**Architecture:** O dono fica no produto e é copiado para cada item vendido, junto com o valor real da linha. As rotas `app/api/*` (service role) aplicam o escopo do papel; as políticas RLS repetem a regra para o caso de alguém chamar o PostgREST direto com o próprio token. A lógica de contabilidade é um módulo puro (`lib/finance.ts`) testado com `node --test`.

**Tech Stack:** Next.js 16.3 (App Router), React 19, Supabase (Postgres + Auth), zod, Tailwind 4, Node 24 (`node --test` com remoção de tipos nativa).

**Spec:** `docs/superpowers/specs/2026-12-02-donos-e-contabilidade-design.md`

## Global Constraints

- Donos: exatamente `vitor_lucca` e `asher`. Rótulos na tela: "Vitor/Lucca" e "Asher".
- Papéis em `admin_users.role`: `admin` (geral) e `partner` (limitado a `admin_users.owner`).
- Só `admin` confirma pagamentos, cria contas de pagamento, cria/edita/apaga categorias, registra venda manual e apaga vendas.
- Respostas públicas (`GET /api/products?business=`) nunca incluem `cost_price` nem `owner`.
- Nenhuma senha ou chave em arquivo versionado nem no chat.
- Textos da tela seguem em inglês como o resto do app (o app é en-CA); a documentação do repositório fica em português.
- Antes de escrever código Next, consultar `node_modules/next/dist/docs/` quando usar API do framework além do que o projeto já usa (regra do `AGENTS.md`).
- Trabalho na branch `donos-e-contabilidade`, criada a partir de `liquid-glass-storefront`. As alterações locais que já existiam (`VERCEL_SETUP.md`, `supabase/set-admin-email.sql`, scripts) não entram nos commits sem o usuário pedir; arquivos dessas listas que o plano apaga são apagados normalmente.

## Review Focus

1. **Pedido misto** (pizza da casa + item do Asher, com tamanho e extras): cada dono recebe exatamente o valor das suas linhas e a soma das linhas é igual a `orders.total`. → teste em Task 4 (SQL) e Task 5 (`summarize`).
2. **Asher chamando a API com o id de um produto da casa** (PATCH/DELETE): deve receber 404, sem alterar nada. → teste em Task 4 (RLS) e passo de verificação em Task 6.
3. **Troca de dono de um produto depois de vendido**: vendas antigas continuam no dono antigo. → teste em Task 4.
4. **Pedido pendente misto na tela do Asher**: aparece só com o subtotal dele, sem botão de confirmar. → teste em Task 5 (`pendingForOwner`).
5. **Cliente logado (Google) lendo `products` direto pelo PostgREST**: não pode ver `cost_price`/`owner`. → teste em Task 4.

---

### Task 1: Branch, dependências e linha de base

**Files:**
- Modify: `package.json` (script `test`)

- [ ] **Step 1:** `git switch -c donos-e-contabilidade`
- [ ] **Step 2:** Reinstalar dependências (a instalação atual está corrompida, falta `GoTrueClient.js`): `rm -rf node_modules && npm ci`. Esperado: termina sem erro.
- [ ] **Step 3:** Adicionar em `package.json` o script `"test": "node --test \"lib/**/*.test.ts\""`.
- [ ] **Step 4:** Rodar `npx tsc --noEmit`, `npm run lint`, `npm run build` e anotar os erros pré-existentes (se houver) para não confundir com regressões.

### Task 2: Remover sobras do starter

**Files:**
- Delete: `examples/`, `db/`, `drizzle/`, `drizzle.config.ts`, `build/`, `scripts/`, `.openai/`, `cloudflare-env.d.ts`, `vite.config.ts`, `vendor/`, `app/chatgpt-auth.ts`, `lib/connector-errors.mts`, `lib/connector-contract.mts`, `lib/connectors.ts`, `lib/connector-context.ts`, `lib/connector-preview.d.ts`, `components/connector-error.tsx`, `dist/`, `.wrangler/`, `.sites-runtime/`, `.vinext/`, `site-archive.tar.gz`, `tsconfig.tsbuildinfo`, `supabase/temp-admin-login.sql`
- Modify: `package.json`, `tsconfig.json` (`types`: só `node`; tirar `examples` do `exclude`), `.gitignore` (tirar entradas só do starter)

- [ ] **Step 1:** Para cada item acima, confirmar com `grep -rn "<nome>" app components lib hooks *.ts *.mjs *.json` que nada fora da própria lista o importa. `vendor/` só pode sair se `app/globals.css` não o importar; se importar, fica.
- [ ] **Step 2:** Apagar os itens confirmados.
- [ ] **Step 3:** Remover de `package.json` as dependências sem uso restante: `vinext`, `wrangler`, `vite`, `@cloudflare/vite-plugin`, `@cloudflare/workers-types`, `@vitejs/plugin-react`, `@vitejs/plugin-rsc`, `react-server-dom-webpack`, `drizzle-orm`, `drizzle-kit`, `json-rpc-2.0`, `raw-body`, o script `db:generate` e o bloco `overrides.miniflare`. Para cada uma, `grep -rn` antes.
- [ ] **Step 4:** `npm install` para atualizar o `package-lock.json`, depois `npx tsc --noEmit && npm run lint && npm run build`. Esperado: igual ou melhor que a linha de base.
- [ ] **Step 5:** Commit `chore: remove unused starter tooling`.

### Task 3: Remover demonstração, multi-negócio e telas falsas

**Files:**
- Delete: `app/admin/preview/`, `app/signup/`, `app/signin/`, `app/business/`, `app/api/register/`
- Modify: `app/page.tsx` (remover `demoProductImages`, `presentationMenu`, `presentationCategories`, `BusinessLandingPage`, prop `previewMode` e `previewOrders` do `AdminPanel`, aba `settings` com o formulário de Telegram que não faz nada), `.env.example` (tirar `ADMIN_REGISTRATION_CODE`; acrescentar `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, que o código já usa)

- [ ] **Step 1:** `getProductImage(item)` passa a ser `item.image_url || "/menu-food.jpg"`.
- [ ] **Step 2:** No `catch` do carregamento do menu em `Storefront` (hoje troca pelo cardápio falso), guardar uma mensagem `menuError = "The menu is temporarily unavailable. Please try again in a moment."` e renderizá-la no lugar da lista quando `items` estiver vazio.
- [ ] **Step 3:** `grep -rn "previewMode\|presentation\|/signin\|/signup\|/business\"" app components` não retorna nada.
- [ ] **Step 4:** `npx tsc --noEmit && npm run lint && npm run build` passam.
- [ ] **Step 5:** Commit `chore: remove demo menu, preview and multi-business signup`.

### Task 4: Migração de donos, papéis e valor por linha

**Files:**
- Create: `supabase/migrations/20261202000000_owners_and_roles.sql`
- Create: `supabase/tests/owners_and_roles.sql`

**Interfaces:**
- Produces (banco):
  - `products.owner text not null default 'vitor_lucca' check (owner in ('vitor_lucca','asher'))`, índice `(business_id, owner, active)`.
  - `admin_users.role text not null default 'admin' check (role in ('admin','partner'))`, `admin_users.owner text check (owner in ('vitor_lucca','asher'))`, constraint `role = 'admin' or owner is not null`.
  - `order_items.owner_snapshot text not null default 'vitor_lucca'`, `order_items.line_total numeric(10,2) not null default 0 check (line_total >= 0)`, índice `(owner_snapshot)`.
  - `private.is_full_admin() returns boolean` — existe linha em `admin_users` com `role = 'admin'` para `auth.uid()`.
  - `private.current_owner_scope() returns text` — `owner` se o usuário é `partner`, senão `null`.
  - `public.place_order(payload jsonb)` grava `line_total` de cada linha = (preço base + preço do tamanho + soma dos extras escolhidos) × quantidade, com o mesmo cálculo que já soma `orders.total`.
  - `private.capture_item_cost()` também preenche `new.owner_snapshot` a partir de `products.owner`.

- [ ] **Step 1: Escrever o teste SQL** em `supabase/tests/owners_and_roles.sql`. Roda dentro de `begin; … rollback;` como `postgres`; cada verificação é um `do $$ … if not <condição> then raise exception '<nome>'; end if; $$;`. Cria em memória: uma loja de teste, um usuário `admin` e um `partner`/`asher` em `auth.users` + `admin_users`, um produto da casa (preço 10, custo 4, variante "Large" +3, extra "Cheese" +1.5) e um do Asher (preço 5, custo 2). Verificações:
  - `mixed_order_split`: `place_order` com 2× produto da casa (Large + Cheese) e 1× do Asher → linhas com `line_total` 29.00 (casa) e 5.00 (asher), `owner_snapshot` certos, e soma das linhas = `orders.total` = 34.00.
  - `owner_change_keeps_history`: mudar o produto do Asher para `vitor_lucca` não altera `owner_snapshot` da linha já gravada.
  - `partner_cannot_update_house_product`: com `set local role authenticated` e `set local request.jwt.claims` do partner, `update products set price = 1 where id = <casa>` afeta 0 linhas.
  - `partner_can_update_own_product`: mesmo contexto, update no produto do Asher afeta 1 linha.
  - `partner_cannot_read_orders`: `select count(*) from orders` = 0 no contexto do partner; `order_items` visíveis só com `owner_snapshot = 'asher'`.
  - `partner_cannot_write_categories`: insert em `product_categories` falha por RLS.
  - `customer_cannot_read_products_directly`: com um usuário autenticado sem `admin_users`, `select cost_price from products` não retorna linhas (ou dá permissão negada).
- [ ] **Step 2: Rodar o teste e ver falhar.** Executar o arquivo no banco (via MCP `execute_sql` do projeto certo, ou SQL Editor). Esperado: erro em `mixed_order_split` (coluna `line_total` não existe).
- [ ] **Step 3: Escrever a migração.** Além das colunas e funções acima:
  - Backfill: `update order_items set line_total = unit_price * quantity where line_total = 0;` e `owner_snapshot` a partir do produto.
  - Trocar políticas de `products`: apagar `public reads active products`; criar leitura/insert/update só para `business_id = private.current_business_id() and (private.current_owner_scope() is null or owner = private.current_owner_scope())`. `revoke select on public.products from anon;` (a loja lê pelo servidor; isso também resolve o erro `permission denied for function current_business_id` de visitantes).
  - `orders`: select/update/delete só com `private.is_full_admin()` além do `business_id`.
  - `order_items`: select para admin geral como hoje; para partner só `owner_snapshot = private.current_owner_scope()` e `orders.business_id` igual.
  - `product_categories`: insert/update/delete exigem `private.is_full_admin()`; leitura igual a hoje.
  - `grant execute` nas novas funções para `authenticated`; `revoke all … from public`.
- [ ] **Step 4: Aplicar a migração e rodar o teste de novo.** Esperado: termina sem exceção (o `rollback` final desfaz os dados de teste).
- [ ] **Step 5:** Commit `feat(db): product owners, partner role and per-line totals`.

### Task 5: Módulos de donos, acesso e contabilidade

**Files:**
- Create: `lib/owners.ts`, `lib/finance.ts`, `lib/finance.test.ts`
- Modify: `lib/supabase/admin.ts`

**Interfaces:**
- Produces:
  - `lib/owners.ts`: `export const OWNERS = ["vitor_lucca", "asher"] as const; export type Owner = (typeof OWNERS)[number]; export const OWNER_LABELS: Record<Owner, string>; export function isOwner(value: unknown): value is Owner`. Sem imports (para rodar no `node --test`).
  - `lib/supabase/admin.ts`: `export type AdminRole = "admin" | "partner"; export type AdminContext = { user: User; businessId: string; role: AdminRole; owner: Owner | null }`. `requireAdmin(request): Promise<AdminContext | null>` lê `role,owner` de `admin_users`. Nova `requireFullAdmin(request): Promise<AdminContext | null>` devolve `null` quando `role !== "admin"`. Nova `ownerScope(admin: AdminContext): Owner | null` (null = todos).
  - `lib/finance.ts` (sem imports além de `./owners.ts`):
    - `export type FinanceLine = { order_id: string; order_number: number; customer_name: string; created_at: string; confirmed_at: string | null; payment_status: "pending" | "confirmed"; owner: Owner; line_total: number; cost: number }` (`cost` = `purchase_cost_snapshot × quantity`).
    - `export type FinanceSummary = { revenue: number; costs: number; profit: number; margin: number; confirmed_sales: number; daily: { date: string; revenue: number; profit: number }[] }`.
    - `export function summarize(lines: FinanceLine[], owner?: Owner): FinanceSummary` — só linhas `confirmed`; `confirmed_sales` conta pedidos distintos; `daily` agrupado por `confirmed_at.slice(0,10)` e ordenado; valores arredondados a 2 casas.
    - `export type PendingOrder = { id: string; order_number: number; customer_name: string; created_at: string; total: number }`.
    - `export function pendingForOwner(lines: FinanceLine[], owner?: Owner): PendingOrder[]` — agrupa linhas `pending` por pedido; `total` = soma das linhas do dono (ou de todas sem dono); omite pedidos sem linhas do dono; ordem `created_at` desc.

- [ ] **Step 1: Escrever os testes** em `lib/finance.test.ts` (`import { test } from "node:test"; import assert from "node:assert/strict";`):
  - `summarize splits a mixed order by owner`: pedido confirmado com linha casa 29.00/custo 8.00 e Asher 5.00/custo 2.00 → `summarize(lines, "asher")` = revenue 5, costs 2, profit 3, margin 60, confirmed_sales 1; `summarize(lines, "vitor_lucca").revenue` = 29; `summarize(lines).revenue` = 34 e `confirmed_sales` = 1.
  - `summarize ignores pending lines`: só linhas pendentes → revenue 0, margin 0, daily `[]`.
  - `summarize groups daily by confirmation date`: duas datas → `daily` com 2 entradas em ordem crescente.
  - `pendingForOwner shows only the owner subtotal`: pedido pendente misto → para `"asher"` 1 pedido com total 5; para `undefined` total 34; pedido só da casa não aparece para `"asher"`.
- [ ] **Step 2:** `npm test` → falha (módulo não existe).
- [ ] **Step 3:** Implementar `lib/owners.ts`, `lib/finance.ts` e as mudanças em `lib/supabase/admin.ts`.
- [ ] **Step 4:** `npm test` passa; `npx tsc --noEmit` passa.
- [ ] **Step 5:** Commit `feat: owner and finance helpers`.

### Task 6: Rotas da API com escopo por papel

**Files:**
- Modify: `app/api/products/route.ts`, `app/api/categories/route.ts`, `app/api/admin/orders/route.ts`, `app/api/admin/finance/route.ts`, `app/api/account/business/route.ts`, `app/api/orders/route.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `requireFullAdmin`, `ownerScope`, `isOwner`, `summarize`, `pendingForOwner`, `FinanceLine` (Task 5).
- Produces (contratos que a tela usa na Task 7):
  - `GET /api/account/business` → `{ name, slug, role: AdminRole, owner: Owner | null }`.
  - `GET /api/products` (admin) → produtos com `owner` e `cost_price`, filtrados por `ownerScope`. `GET /api/products?business=` (público) → mesmos campos de hoje **sem** `cost_price`/`owner`.
  - `POST/PATCH /api/products` aceitam `owner?: Owner`. Partner: `owner` forçado para o dele, e PATCH/DELETE filtram `.eq("owner", scope)`; produto fora do escopo → 404 `{ error: "Product not found" }`.
  - `POST /api/categories` → `requireFullAdmin` (403 `{ error: "Only the main administrator can manage categories." }` para partner).
  - `POST /api/orders` sem `business_slug` (venda manual) → `requireFullAdmin`.
  - `GET /api/admin/orders`: admin igual a hoje (+ `owner_snapshot`, `line_total` nos itens). Partner: só pedidos com itens dele, `order_items` filtrados para os dele, `total` substituído pela soma das linhas dele. `DELETE` → `requireFullAdmin`.
  - `GET /api/admin/finance?days=N` → admin: `{ role: "admin", views: { all: FinanceSummary, vitor_lucca: FinanceSummary, asher: FinanceSummary }, pending: PendingOrder[], accounts }`; partner: `{ role: "partner", views: { [owner]: FinanceSummary }, pending: pendingForOwner(lines, owner), accounts: [] }`. Linhas lidas de `order_items` com join em `orders` (`payment_status`, `confirmed_at`, `status != 'cancelled'`), paginadas de 1000 em 1000 como hoje. `POST` e `PATCH` → `requireFullAdmin`.

- [ ] **Step 1:** Implementar as mudanças acima, rota por rota. O select público de produtos passa a listar as colunas explicitamente; apagar o fallback "legacy" de colunas (as migrações já estão aplicadas em produção).
- [ ] **Step 2:** `npx tsc --noEmit && npm run lint && npm test` passam.
- [ ] **Step 3:** Com acesso ao banco: script `scratchpad/api-check.mjs` que, com o servidor local rodando, chama cada rota acima com o token de um usuário admin de teste e de um partner de teste (criados e apagados pelo próprio script via service role, e-mails `*@owners-check.test`) e confere: partner PATCH em produto da casa → 404; partner GET products só traz `owner = "asher"`; GET público não tem `cost_price`; partner POST categories → 403; partner GET finance não tem `views.vitor_lucca`. Esperado: todas as verificações "ok".
- [ ] **Step 4:** Commit `feat(api): scope admin routes by owner role`.

### Task 7: Telas do admin por papel

**Files:**
- Create: `components/admin/finance-dashboard.tsx` (move `FinanceDashboard`, `PendingPayment`, `MarginPreview` de `app/page.tsx`)
- Modify: `app/page.tsx` (`AdminPanel`, `MenuItem`), `app/admin/page.tsx`

**Interfaces:**
- Consumes: contratos da Task 6; `OWNERS`, `OWNER_LABELS`, `Owner` de `lib/owners.ts`.
- Produces: `MenuItem.owner?: Owner`; `AdminPanel` recebe `role: AdminRole` e `owner: Owner | null` (carregados em `app/admin/page.tsx` pelo `GET /api/account/business`); `FinanceDashboard({ role }: { role: AdminRole })`.

- [ ] **Step 1:** Formulários de criar e editar produto: `<select name="owner">` com `OWNER_LABELS`, só quando `role === "admin"` (padrão `vitor_lucca`). Enviar `owner` no JSON.
- [ ] **Step 2:** Aba Menu: etiqueta "Asher" nos cards de produtos do Asher (só admin geral) e filtro "All · Vitor/Lucca · Asher". Para partner, esconder o formulário de nova categoria.
- [ ] **Step 3:** Aba Orders: para partner esconder o formulário de venda manual e o botão de apagar; mostrar o subtotal dele.
- [ ] **Step 4:** `FinanceDashboard`: admin vê seletor "Overall · Vitor/Lucca · Asher"; em "Overall", além dos 4 cards, uma linha "Vitor/Lucca $X · Asher $Y" de faturamento e lucro. Partner vê só os números dele, pendentes sem botão de confirmar e sem o bloco de contas de pagamento.
- [ ] **Step 5:** `npx tsc --noEmit && npm run lint && npm run build` passam.
- [ ] **Step 6:** Verificação no navegador (`preview_start` com `pedido`): loja abre e lista produtos; `/admin` mostra o login. Com os usuários de teste da Task 6 (e-mails `*@owners-check.test`, senha gerada pelo script e guardada só no scratchpad): conferir abas, seletor e etiquetas para cada papel; screenshot de cada um.
- [ ] **Step 7:** Commit `feat(admin): owner tags and per-owner finance views`.

### Task 8: Documentação e ligação dos logins

**Files:**
- Create: `supabase/setup-admins.sql`
- Modify: `README.md`, `VERCEL_SETUP.md`, `supabase/set-admin-email.sql` (substituído por `setup-admins.sql`; apagar)

- [ ] **Step 1:** `setup-admins.sql`: dois blocos com o e-mail entre `:'…'` fáceis de trocar — um `insert … on conflict (user_id) do update set role = 'admin', owner = null, business_id = <loja main>` e um com `role = 'partner', owner = 'asher'`; depois um `select` de conferência (e-mail, papel, dono).
- [ ] **Step 2:** `README.md` em português: o que é o app, rotas (`/`, `/admin`), papéis, como rodar local, variáveis (`.env.example`), comandos (`dev`, `build`, `lint`, `test`).
- [ ] **Step 3:** `VERCEL_SETUP.md`: ordem completa das migrações (incluindo a nova), criação dos usuários em Authentication → Users, `setup-admins.sql`, variáveis na Vercel.
- [ ] **Step 4:** Commit `docs: production setup and admin roles`.

### Task 9: Aplicar em produção e limpar dados de teste

Precisa de acesso ao banco de produção e do "sim" do usuário em cada passo destrutivo.

- [ ] **Step 1:** Aplicar `20261202000000_owners_and_roles.sql` em produção e rodar `supabase/tests/owners_and_roles.sql` (termina em rollback). Esperado: sem exceção.
- [ ] **Step 2:** Levantar, só leitura: pedidos (número, cliente, total, data), perfis de clientes, usuários do Auth (e-mail, último login, se é admin), negócios além de `main`, contas de pagamento. Mostrar a lista ao usuário e marcar o que parece teste.
- [ ] **Step 3:** Com o "sim" do usuário sobre a lista exata: apagar os pedidos (o gatilho bloqueia apagar pagamento confirmado — usar `set local session_replication_role = replica` dentro de uma transação só para esse delete, e só com o OK explícito), perfis, usuários e negócios aprovados.
- [ ] **Step 4:** O usuário cria os logins em Authentication → Users e passa os e-mails; rodar `setup-admins.sql` com eles e mostrar a conferência.
- [ ] **Step 5:** O admin geral marca na tela quais produtos são do Asher.

### Task 10: Verificação final

- [ ] **Step 1:** `npx tsc --noEmit && npm run lint && npm test && npm run build` passam.
- [ ] **Step 2:** Rodar de novo o `api-check.mjs` da Task 6 contra o banco já migrado. Esperado: tudo "ok" e usuários de teste apagados ao final.
- [ ] **Step 3:** Revisão de código da branch inteira (skill `requesting-code-review`).
