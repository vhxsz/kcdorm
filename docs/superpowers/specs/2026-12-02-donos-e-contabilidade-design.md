# Donos dos produtos, acesso do Asher e contabilidade — desenho

Data: 2026-12-02 · Projeto: `pedido` (Next.js 16 + Supabase, deploy na Vercel)

## Por quê

A loja vende itens de dois donos: **Vitor/Lucca** (a casa) e **Dean Asher**.
Hoje o sistema não sabe de quem é cada produto, então não dá para separar o
dinheiro nem deixar o Asher cuidar só dos itens dele. Junto com isso, o projeto
precisa sair do estado de protótipo: tirar código de demonstração, arquivos do
starter que não são usados e dados de teste do banco.

## Objetivos

1. Cada produto tem um dono interno: `vitor_lucca` ou `asher`. O cliente nunca vê isso.
2. Dois tipos de login no `/admin` (e-mail + senha, como já é hoje):
   - **Admin geral (Vitor/Lucca):** vê e altera tudo.
   - **Parceiro (Asher):** vê, cria, edita e desativa **só os produtos dele**, e vê **só a contabilidade dele**.
3. **Contabilidade geral** (só admin geral): totais da loja e a divisão entre os dois donos.
4. **Contabilidade separada** por dono: Vitor/Lucca e Asher. O admin geral vê as duas; o Asher vê só a dele.
5. Projeto limpo e pronto para uso real, sem dados de teste.

## Fora do escopo

- Registrar repasses de dinheiro ao Asher (pagamentos feitos a ele). A tela mostra quanto os itens dele venderam; o acerto fica fora do sistema por enquanto.
- Mudar a loja do cliente, o carrinho ou o checkout (além de remover o cardápio de demonstração).
- Criar mais donos pela tela. A lista de donos fica fixa no banco; adicionar um terceiro é uma migração pequena.

## O que não pode acontecer

- O Asher conseguir ver ou alterar um produto, venda ou valor de Vitor/Lucca, mesmo chamando a API direto.
- O custo de compra ou o dono de um produto aparecer para o cliente (hoje o menu público envia `cost_price`; isso será corrigido).
- Trocar o dono de um produto mudar o histórico de vendas já feitas.
- O Asher confirmar pagamentos, apagar vendas ou mexer em configurações da loja.

## Abordagens consideradas

1. **Dono no produto e no item vendido (escolhida).** Coluna de dono no produto, copiada para cada item no momento da venda. Num pedido misto, cada dono recebe o valor e o custo dos seus itens. Funciona com o carrinho único de hoje.
2. **Duas lojas separadas** (o sistema já suporta várias lojas). Isolamento simples, mas o cliente teria que fazer dois pedidos e pagar duas vezes. Descartada.
3. **Só uma tag visual no produto, filtrando na tela.** Rápido, mas não protege nada: o Asher veria tudo pela API e a divisão de pedidos mistos ficaria errada. Descartada.

## Decisões já tomadas

- Só Vitor/Lucca confirmam pagamentos, inclusive de itens do Asher (resposta do usuário).
- A proteção é feita no servidor e no banco, não só escondendo botões.
- Pedido misto: dividido por item.

## Desenho

### Banco (nova migração em `supabase/migrations/`)

- `products.owner text not null default 'vitor_lucca' check (owner in ('vitor_lucca','asher'))`. Produtos existentes ficam como `vitor_lucca`; o admin geral marca os do Asher pela tela.
- `admin_users.role text not null default 'admin' check (role in ('admin','partner'))` e `admin_users.owner text` (obrigatório quando `role = 'partner'`, ex.: `asher`).
- `order_items.owner_snapshot text` e `order_items.line_total numeric(10,2)`.
  - Hoje `order_items.unit_price` guarda só o preço base; o valor de tamanho e extras entra no total do pedido mas não fica salvo por item. Sem `line_total` não dá para dividir um pedido misto corretamente. `place_order` passa a gravar `line_total` = (preço + tamanho + extras) × quantidade.
  - O gatilho que já copia o custo (`capture_item_cost`) passa a copiar também o dono.
- Políticas de acesso (RLS) atualizadas para o papel `partner` só alcançar produtos e itens do seu `owner`. É uma segunda camada; a primeira é a API.
- Corrigir a política pública de produtos, que hoje dá erro para visitantes anônimos (`permission denied for function current_business_id`).

### Servidor (`app/api/...`, `lib/supabase/admin.ts`)

- `requireAdmin` passa a devolver `role` e `owner`. Novo helper `requireFullAdmin` para rotas só do admin geral.
- **Produtos:** parceiro só lista/cria/edita/desativa produtos com `owner` igual ao dele; o campo dono é forçado no servidor. Admin geral escolhe o dono livremente.
- **Menu público** (`GET /api/products?business=`): para de enviar `cost_price` e `owner`.
- **Categorias:** só admin geral cria. Parceiro escolhe entre as existentes.
- **Upload de imagens:** liberado para os dois.
- **Pedidos (`/api/admin/orders`):** admin geral como hoje. Parceiro recebe só pedidos que têm itens dele, mostrando apenas as linhas dele (número, data, status, cliente, itens dele e subtotal dele). Sem mudar status nem apagar.
- **Contabilidade (`/api/admin/finance`):** calculada pelos itens de pedidos com pagamento confirmado e não cancelados.
  - Por dono: faturamento (`line_total`), custo (`purchase_cost_snapshot × qtd`), lucro, margem, nº de vendas, gráfico diário.
  - Admin geral recebe `geral` + `vitor_lucca` + `asher`, contas de pagamento e pagamentos pendentes.
  - Parceiro recebe só o bloco dele e os pendentes que têm itens dele (somente leitura, só o subtotal dele).
  - Confirmar pagamento e criar contas: só admin geral.
- **Configurações / Telegram / dados da loja:** só admin geral.

### Tela do admin (`app/page.tsx` → `AdminPanel`, `FinanceDashboard`)

- Formulário de produto: campo **Dono** (Vitor/Lucca · Asher) visível só para admin geral; etiqueta pequena "Asher" nos cards do admin. Filtro por dono na aba Cardápio.
- Parceiro vê as abas **Cardápio**, **Pedidos** e **Financeiro**; não vê **Configurações**.
- Financeiro do admin geral: seletor **Geral · Vitor/Lucca · Asher**. Em "Geral", cards com o total e a divisão entre os dois.
- Financeiro do Asher: só os números dele, sem seletor.

### Limpeza do código

- Remover o cardápio de demonstração (`presentationMenu`, `demoProductImages`) e o fallback que mostra esse cardápio falso para clientes quando a API falha; mostrar uma mensagem de erro real.
- Remover a prévia `/admin/preview`.
- Remover a parte "vender o sistema para outros negócios": `/signup`, `/api/register`, `/business`, `/signin` e `ADMIN_REGISTRATION_CODE`. O login de admin continua em `/admin`. (Proposta — confirmar.)
- Remover sobras do starter que o app não usa: `examples/`, `db/`, `drizzle/`, `drizzle.config.ts`, `build/`, scripts de Sites/Cloudflare, `.openai/`, `cloudflare-env.d.ts`, `vite.config.ts`, `app/chatgpt-auth.ts`, `lib/connector*`, `components/connector-error.tsx`, `dist/`, `.wrangler/`, `.sites-runtime/`, `site-archive.tar.gz`, `tsconfig.tsbuildinfo`, `supabase/temp-admin-login.sql`. Cada um é conferido com busca de imports antes de apagar.
- Tirar do `package.json` as dependências que só esses arquivos usavam (vinext, wrangler, vite, drizzle, cloudflare…) e reinstalar `node_modules` (a instalação local está com arquivos faltando).
- Reescrever `README.md` e `VERCEL_SETUP.md` com o setup real (migrações em ordem, criação de logins, variáveis).
- Pastas fora do app (`presentation-*`, `output/`, `tmp/`) não são tocadas.

### Limpeza dos dados (banco de produção)

- Apagar: pedidos e itens de pedido de teste, perfis de clientes de teste, usuários de teste (ex.: `temp-admin@pizzanextdoor.test`) e negócios de teste diferentes da loja principal.
- Manter: cardápio, categorias, contas de pagamento e a loja principal.
- Antes de apagar, a lista exata é mostrada ao usuário e só é executada com o "sim" dele.

### Logins

- O usuário cria os logins (e-mail + senha) em Supabase → Authentication → Users. Senhas nunca passam pelo chat.
- Um arquivo SQL (`supabase/setup-admins.sql`) liga cada e-mail ao papel certo: admin geral para Vitor/Lucca, `partner` + `asher` para o Asher.

## Verificação

- `tsc`, `eslint` e `next build` limpos.
- Testes SQL depois da migração: um pedido misto é dividido certo por dono; o parceiro não alcança produtos de outro dono pelas políticas.
- Teste da API com tokens de cada papel quando houver acesso ao banco.
- Conferência no navegador local da loja e do admin.

## O que fica com quem implementa

Textos exatos das telas, layout do seletor de contabilidade e nomes internos de funções.

## Pendências do usuário

1. Acesso ao banco: chave secreta válida em `.env.local` ou conexão do Supabase certo nesta sessão (a chave local atual é inválida e o Supabase conectado aqui é de outro projeto).
2. E-mails dos logins.
