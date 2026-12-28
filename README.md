# NODUS

Plataforma para organizar dados, produtos e processos do varejo em um só lugar.

O projeto começou focado em automação de ofertas, mas a estrutura foi mantida aberta para crescer para outras rotinas operacionais.

## O que existe hoje

- **Visão geral:** resumo do catálogo e atalhos para as rotinas.
- **Catálogo:** produtos, códigos, custos, estoque e imagens, com importação de vários arquivos de uma vez e histórico de importações.
- **Ofertas:** cruzamento da planilha de ofertas com o catálogo, revisão dos casos em dúvida e exportação para o Clube.
- **Reativação:** devolve os itens da oferta de sexta e sábado ao preço Clube da campanha.
- **Imagens:** busca, validação e aprovação das imagens dos produtos, dentro do Catálogo.

A leitura e a geração de CSV/XLSX ficam num módulo só, `planilhas`, usado por todas as telas.

## Stack

- **Aplicação:** TypeScript, React 19, TanStack Start/Router/Query, Vite 8 e Nitro.
- **Interface:** Tailwind CSS 4 e componentes Radix UI.
- **Dados e login:** Supabase (Postgres 17, Auth e RLS).
- **Arquivos:** SheetJS (`xlsx`) para planilhas e `sharp` para imagens.
- **Testes:** test runner do Node e Playwright.
- **Ferramentas:** Node 24, pnpm 11, ESLint e Prettier. A produção roda na Vercel.

## Estrutura

```text
src/
├── components/              # Componentes visuais reutilizáveis
├── hooks/                   # Hooks compartilhados entre telas
├── integrations/supabase/   # Cliente, tipos e middleware de autenticação
├── lib/                     # Cabeçalhos de segurança e página de erro
├── modules/
│   ├── catalogo/            # Cadastro e dados dos produtos
│   ├── imagens/             # Busca e validação de imagens
│   ├── ofertas/             # Regras e seleção de produtos
│   ├── planilhas/           # Importação e exportação
│   └── reactivation/        # Reativação de sexta e sábado
├── routes/
│   ├── _authenticated/      # Telas internas
│   └── auth.tsx             # Login interno (sem cadastro)
└── shared/                  # Funções compartilhadas
e2e/                         # Testes de interface (Playwright)
tests/                       # Testes de regras, segurança e regressão
scripts/                     # Conferência do banco e diagnósticos
supabase/migrations/         # Schema, políticas RLS e funções do banco
```

Cada módulo de `src/modules/` tem um `README.md` com as regras dele.

## Princípios

- Regras de negócio ficam em módulos, não espalhadas pelas telas.
- EAN e código interno são tratados como identificadores diferentes.
- Dados importados devem ser preservados antes de qualquer transformação.
- Exceções explícitas não devem ser ignoradas pelo matching.
- A IA será uma camada de sugestão para casos ambíguos, sem substituir regras fixas automaticamente.

## Desenvolvimento

Requisitos: **Node 24** e **pnpm 11** (a CI usa 24.19.0 e 11.19.0).

```bash
pnpm config set --location=project --json allowBuilds '{"sharp":true}'  # uma vez, libera o build nativo do sharp
pnpm install --frozen-lockfile
cp .env.example .env                                                    # preencha antes de seguir
pnpm dev                                                                # http://localhost:3000
```

O primeiro comando cria um `pnpm-workspace.yaml` local, que não deve entrar no commit.

| Variável                                   | Uso                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_PUBLISHABLE_KEY`            | Obrigatória. Chave publicável usada no navegador.                                                    |
| `VITE_SUPABASE_URL`                        | Projeto Supabase usado no navegador. **Vazia, o app aponta para o projeto de produção.**             |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Obrigatórias para a busca de imagens, que roda no servidor. Use o mesmo projeto das variáveis acima. |
| `NODUS_IMAGE_OBSERVABILITY`                | Opcional. `true` registra tempos e fontes da busca de imagens, sem dados de conta ou de produto.     |

A chave `service_role` não é usada e não deve ser configurada. Variáveis com prefixo `VITE_` vão para o navegador: nunca coloque segredos nelas.

Um projeto Supabase novo precisa das migrações de `supabase/migrations/`, em ordem, e de uma conta liberada, como descrito em [Acesso restrito](docs/seguranca/ACESSO-RESTRITO.md).

## Testes e verificações

| Comando          | O que faz                                          |
| ---------------- | -------------------------------------------------- |
| `pnpm test`      | Testes de regras, segurança e regressão (`tests/`) |
| `pnpm typecheck` | TypeScript do app e dos testes de interface        |
| `pnpm lint`      | ESLint, com a formatação do Prettier               |
| `pnpm build`     | Build de produção (cliente, SSR e Nitro)           |
| `pnpm test:e2e`  | Testes de interface no Chromium (`e2e/`)           |
| `pnpm format`    | Formata o repositório inteiro (altera arquivos)    |

Para rodar um arquivo só: `node --import ./tests/register.mjs --test tests/fluxo.test.ts`.

Os testes de interface compilam o app apontando para um Supabase falso, sem segredos e sem chamar o Supabase real. Antes da primeira execução, instale o navegador:

```bash
pnpm exec playwright install chromium
```

As migrações podem ser conferidas num Postgres 17 **vazio e descartável** (nunca em produção), com `psql` instalado:

```bash
PGHOST=localhost PGUSER=postgres PGPASSWORD=... PGDATABASE=nodus scripts/sql/aplicar-migracoes.sh
```

## CI

O workflow [`build-and-validate.yml`](.github/workflows/build-and-validate.yml) roda a cada push e PR, com três verificações:

| Verificação                        | O que confere                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `Testes e build normal`            | Instalação pelo lockfile, `pnpm audit --prod --audit-level high`, testes, TypeScript, ESLint e build                                  |
| `Testes de interface (Playwright)` | `pnpm test:e2e`; se falhar, o relatório fica disponível por 7 dias                                                                    |
| `Migrações num Postgres limpo`     | Aplica todas as migrações, compara o resultado com `scripts/sql/conferir-schema.sql` e testa o RLS das tabelas de rascunho e memórias |

As três são obrigatórias para o merge na `main`, e o PR precisa estar atualizado com ela.

## Segurança

O Nódus é de uso interno e só uma conta entra: não há cadastro público, login com Google nem página pública de apresentação. A lista de acesso fica no banco (`private.usuarios_autorizados`) e é conferida na tela protegida, nas server functions e por RLS.

- **Banco:** RLS em todas as tabelas, com dados separados por usuário e uma política restritiva que exige a conta autorizada. O papel `anon` não acessa tabelas nem funções do app, e `authenticated` só tem `SELECT`, `INSERT`, `UPDATE` e `DELETE`.
- **Server functions:** token e lista de acesso conferidos antes de cada chamada, proteção CSRF e recusas genéricas, sem detalhes internos.
- **Downloads de imagens (SSRF):** só HTTP/HTTPS nas portas 80 e 443. Endereços internos são recusados na URL, em cada redirecionamento e no IP resolvido no momento da conexão.
- **Conteúdo externo:** limite de tamanho para páginas e imagens; só JPEG, PNG e WebP, reconhecidos pela assinatura do arquivo, chegam ao `sharp`.
- **Planilhas:** até 15 MB por arquivo; só a primeira aba é carregada, e nomes de produto são exportados como texto, nunca como fórmula.
- **Cabeçalhos HTTP:** bloqueio de iframe, `nosniff`, `Referrer-Policy` e `Permissions-Policy`. Uma Content-Security-Policy mais ampla roda em modo de relatório: registra violações no console do navegador, sem bloquear.
- **Cadeia de dependências:** lockfile obrigatório, auditoria das dependências de produção na CI e GitHub Actions fixadas por SHA, com permissão só de leitura.
- **Dados de teste:** estoque, preços e códigos internos dos fixtures são fictícios. Novos fixtures devem seguir a mesma regra, porque o repositório é público.

Configuração e detalhes: [Acesso restrito](docs/seguranca/ACESSO-RESTRITO.md) e [Auditoria de segurança](docs/seguranca/AUDITORIA-SEGURANCA.md).

### Senhas

As regras de senha ficam em `src/shared/senha.ts` e são usadas por `src/routes/auth.tsx`:

- **Redefinição de senha:** mínimo de 12 caracteres (o mesmo do painel do Supabase, que também exige maiúsculas, minúsculas, dígitos e símbolos) e máximo de 72 bytes (limite do bcrypt usado pelo Supabase Auth; acentos ocupam 2 bytes e emojis 4). Senhas feitas só de espaços são recusadas.
- **Login:** aceita qualquer senha não vazia. Contas criadas quando o mínimo era menor continuam entrando; a regra nova só vale quando a senha é criada ou trocada.
- **Senha fraca ou vazada:** quando o Supabase Auth recusa a senha, a tela mostra uma mensagem em português em vez do texto original em inglês.

## Documentação

- [Auditorias técnicas](docs/auditorias/)
- [Validações funcionais](docs/validacoes/)
- [Avaliação da busca de imagens](docs/avaliacoes/imagens/README.md)
- [Auditoria de segurança](docs/seguranca/AUDITORIA-SEGURANCA.md): achados, correções e testes `tests/seguranca-*.test.ts`
- [Acesso restrito a uma conta](docs/seguranca/ACESSO-RESTRITO.md): auditoria de acesso, passos no Supabase e testes `tests/acesso-restrito.test.ts`
- Armazenamento (plano gratuito, 500 MB): `scripts/sql/relatorio-armazenamento.sql` (só leitura) mostra as maiores tabelas, a memória de códigos e o histórico do pg_cron, que é limpo todo dia (14 dias).

## Evolução

O sistema deve continuar simples, previsível e modular. Novos recursos devem ser adicionados como módulos independentes sempre que possível, evitando aumentar a complexidade das telas existentes.
