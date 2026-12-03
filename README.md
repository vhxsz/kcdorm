# Pizza Next Door

Loja de pedidos para entrega no quarto, com painel administrativo e contabilidade.
Next.js 16 (App Router) + Supabase (Postgres e Auth), publicado na Vercel.

## Rotas

| Rota | Para quem | O que faz |
|------|-----------|-----------|
| `/` | Clientes | Cardápio, carrinho e pedido (login com Google) |
| `/admin` | Administradores | Pedidos, cardápio e estoque, financeiro (login com e-mail e senha) |

## Donos e papéis

Cada produto tem um dono interno, que o cliente nunca vê: **Vitor/Lucca** (`vitor_lucca`) ou **Asher** (`asher`).
Cada item vendido guarda o dono e o valor da linha no momento da venda. Por isso, trocar o dono
de um produto não muda o histórico, e um pedido misto é dividido corretamente.

| Papel | Quem | Pode |
|-------|------|------|
| `admin` | Vitor/Lucca | Tudo: todos os produtos, categorias, pedidos, confirmar pagamentos, contas, contabilidade geral e por dono |
| `partner` | Asher | Só os próprios produtos (criar, editar, desativar, estoque), os pedidos com itens dele (apenas as linhas dele) e a contabilidade dele |

As regras valem no servidor (`app/api/*`) e no banco (políticas RLS em `supabase/migrations/`).

## Rodar localmente

```bash
npm ci
cp .env.example .env.local   # preencha os valores
npm run dev
```

| Comando | O que faz |
|---------|-----------|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm run lint` | ESLint |
| `npm test` | Testes da contabilidade (`lib/*.test.ts`, `node --test`) |

Variáveis em `.env.example`. A chave secreta do Supabase só existe no servidor; nunca use o prefixo `NEXT_PUBLIC_` nela.

## Banco de dados

- Migrações em ordem: `supabase/migrations/` (nome com data).
- Logins de administrador: `supabase/setup-admins.sql`.
- Teste das regras de donos e papéis: `supabase/tests/owners_and_roles.sql` (roda numa transação e desfaz tudo no final).

Passo a passo de produção: [VERCEL_SETUP.md](VERCEL_SETUP.md).
