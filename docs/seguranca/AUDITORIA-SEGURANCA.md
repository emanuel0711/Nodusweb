# Auditoria de segurança — 08/12/2026

Escopo: autenticação e sessão, server functions, políticas RLS e RPCs do
Supabase, ingestão de planilhas (catálogo e ofertas), exportação para o Clube,
busca de imagens e as regras de senha do PR #5 (`src/shared/senha.ts`).

Método: leitura do código em `main` (commit `581258c`) e do PR #5, testes
automatizados novos (`tests/seguranca-*.test.ts`) e verificação do build de
produção com `node .output/server/index.mjs`. Não houve teste contra o Supabase
ou a Vercel de produção (sem acesso a partir do ambiente da auditoria).

## Resumo por severidade

| Severidade | Achado                                                               | Situação                                         |
| ---------- | -------------------------------------------------------------------- | ------------------------------------------------ |
| Alta       | `@tanstack/react-start` 1.168.32 com XSS conhecido (CVE-2026-102989) | Atualizar para 1.168.60+ (em andamento no PR #5) |
| Alta       | Política de senha só no navegador (PR #5)                            | Ação manual no painel do Supabase                |
| Média      | SSRF na busca de imagens                                             | Corrigido neste PR                               |
| Média      | `xlsx` 0.18.5 com CVEs conhecidas                                    | Recomendação (troca de origem do pacote)         |
| Média      | Sem proteção contra clickjacking e cabeçalhos HTTP de segurança      | Corrigido neste PR                               |
| Baixa      | RPCs executáveis pelo papel `anon`                                   | Corrigido (migração)                             |
| Baixa      | Filtro `or()` do PostgREST montado com texto da busca                | Corrigido neste PR                               |
| Baixa      | Cabeçalho `__proto__` em planilha some do registro                   | Corrigido neste PR                               |
| Baixa      | Limite de 72 conta caracteres, não bytes (PR #5)                     | Recomendação ao PR #5                            |
| Baixa      | Histórico de cargas editável pelo próprio usuário                    | Recomendação                                     |
| Baixa      | Mensagens de erro do Auth exibidas sem tradução                      | Recomendação                                     |
| Info       | Regex de `mensagemErroSenha` é quadrático (PR #5)                    | Recomendação                                     |

Sem achados: isolamento entre usuários (RLS), validação de token nas server
functions, CSRF das server functions, fluxo de aceite OAuth por nonce, XSS na
interface e injeção de fórmula na planilha exportada. Os testes novos travam
esses comportamentos para não regredirem.

## Achados

### Alta — `@tanstack/react-start` 1.168.32 com XSS conhecido

O build da Vercel do PR #5 (08/12/2026) foi bloqueado com: "@tanstack/react-start@1.168.32
contains a known cross-site scripting vulnerability (CVE-2026-102989). Update to 1.168.60 or
later" (advisory GHSA-qx66-fv34-fjm8). É por isso que os previews falham em ~2 s em todos os PRs,
inclusive este. A `main` tem a mesma versão fixada em `package.json`.

**Ação:** subir `@tanstack/react-start` para 1.168.60 ou mais nova (junto com
`@tanstack/react-router` e `@tanstack/router-plugin` compatíveis) e regenerar o
`pnpm-lock.yaml`. A atualização está sendo feita no PR #5; não use a variável
`DANGEROUSLY_DEPLOY_VULNERABLE_TANSTACK_START_XSS=1`.

### Alta — Política de senha só no navegador (PR #5)

`credenciaisCadastroSchema` e `novaSenhaSchema` exigem 8 caracteres, mas a
validação roda só no formulário. Qualquer pessoa pode chamar
`POST /auth/v1/signup` ou `PUT /auth/v1/user` com a chave publicável (que é
pública por definição) e criar ou trocar para uma senha de 6 caracteres. O
mesmo vale para "senha vazada": quem bloqueia é o Supabase Auth, não o app.

**Ação (manual, painel do Supabase → Authentication → Policies / Providers →
Email):** definir _Minimum password length_ = 8 e ligar _Leaked password
protection_ (HaveIBeenPwned; disponível no plano Pro). Sem isso o PR #5 só
melhora a mensagem na tela. `supabase/config.toml` hoje só tem `project_id`,
então nada no repositório aplica essa configuração.

### Média — SSRF na busca de imagens (corrigido)

`buscarCandidatosImagem`, `buscarCandidatosWeb` e `buscarCandidatosFabricante`
baixam no servidor URLs extraídas de páginas de terceiros (Google Imagens,
varejistas, fabricantes) e seguiam redirecionamentos automaticamente. Uma
página com `http://169.254.169.254/...`, `http://localhost:3000/...` ou um 302
para a rede interna faria o servidor buscar esse endereço.

Correção: `src/shared/url-externa.ts` (`urlExternaPermitida`) recusa esquemas
não HTTP, credenciais na URL, nomes locais e IPs internos em IPv4/IPv6 (inclui
formas decimal, hexa, octal e IPv4 mapeado). `baixarRespostaLimitada` ganhou
`opcoes.validarUrl`, que segue redirecionamentos manualmente e valida cada
destino. O resultado aparece na observabilidade como `destino_bloqueado`.

Limite que continua: um nome público que resolve para IP privado (DNS
rebinding) não é detectado sem consultar o DNS. Na Vercel o risco é baixo
(funções sem rede interna exposta), mas vale lembrar se o app mudar de
hospedagem.

### Média — `xlsx` 0.18.5 com vulnerabilidades conhecidas

O pacote `xlsx` do npm parou na 0.18.5, que tem prototype pollution
(CVE-2023-30533, corrigido na 0.19.3) e ReDoS (CVE-2024-22363, corrigido na
0.20.2). A planilha é lida no navegador do próprio usuário, então o impacto é
travar ou corromper a sessão de quem abriu um arquivo malicioso (por exemplo,
uma planilha de ofertas recebida de fornecedor).

**Recomendação:** instalar da CDN oficial da SheetJS
(`pnpm add https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) e rodar os
testes de planilha. Não foi feito aqui porque muda a origem de uma dependência
e merece um PR próprio.

### Média — Cabeçalhos HTTP de segurança (corrigido)

Nenhuma resposta tinha `X-Frame-Options`/`frame-ancestors`, então o app podia
ser carregado num iframe de outro site (clickjacking sobre "Desfazer carga",
importação, login). `src/lib/cabecalhos-seguranca.ts` agora aplica em toda
resposta do servidor: `X-Frame-Options: DENY`,
`Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options:
nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` e
`Permissions-Policy`. Conferido no build de produção local.

Uma CSP completa (`script-src`, `img-src`) não foi aplicada: as imagens vêm de
domínios arbitrários e precisa de teste no navegador.

### Baixa — RPCs executáveis por `anon` (corrigido)

No Supabase, os privilégios padrão concedem `EXECUTE` explicitamente a `anon`
em funções novas do schema `public`; o `revoke all ... from public` das
migrações não remove essa concessão. As quatro RPCs já recusam
`auth.uid() is null` e são `SECURITY INVOKER`, então não havia vazamento. A
migração `20261208120000_revoke_anon_rpc_execute.sql` retira o acesso de
`anon` como defesa em profundidade. **Precisa ser aplicada no banco** pelo
fluxo normal de migrações.

### Baixa — Filtro `or()` do PostgREST com texto da busca (corrigido)

A busca do catálogo montava
`description.ilike.%termo%,ean.ilike.%termo%,...` removendo só `,` e `%`.
Parênteses, aspas, barra invertida e `*` ainda alteravam a gramática do filtro
(erros de parsing ou curingas inesperados). O RLS sempre limitou o resultado às
linhas do usuário. `termoBuscaCatalogo` agora remove `, ( ) " \ % *` e limita
o termo a 120 caracteres.

### Baixa — Cabeçalho `__proto__` em planilha (corrigido)

Em `lerPlanilha`, uma coluna chamada `__proto__` era atribuída com
`registro[nome] = valor`, o que aciona o setter de protótipo: a coluna sumia
sem aviso. Não havia poluição global (os valores são primitivos), mas agora as
colunas são gravadas com `Object.defineProperty` e sempre viram propriedade
própria.

### Baixa — Limite de 72 caracteres x 72 bytes (PR #5)

O bcrypt do Supabase Auth limita a senha a 72 **bytes**. `z.string().max(72)`
conta unidades UTF-16: uma senha com acentos ou emoji passa na tela e é
recusada (ou truncada) pelo servidor. Sugestão para o PR #5:
`.refine((s) => new TextEncoder().encode(s).length <= 72, ...)`. Também vale
recusar senha só com espaços (`"        "` passa hoje). Ficou registrado como
`test.todo` em `tests/seguranca-senha.test.ts`.

### Baixa — Histórico de cargas editável pelo próprio usuário

`catalog_imports` concede `insert/update` a `authenticated` porque
`import_catalog`/`undo_catalog_import` rodam como `SECURITY INVOKER`. Com isso
o usuário consegue, pela API REST, editar o `snapshot` e o
`post_import_fingerprint` das próprias cargas e "restaurar" produtos
arbitrários na própria conta. A restauração força `user_id` da carga e o RLS de
`products` barra linhas de outros usuários, então o efeito fica restrito aos
dados de quem fez. Se o histórico precisar ser confiável (auditoria), mover as
duas funções para `SECURITY DEFINER` com checagem de `auth.uid()` e retirar
`insert/update` direto da tabela.

### Baixa — Mensagens de erro do Auth sem tradução

`getAuthErrorMessage` mostra `message (code — HTTP status)` para erros não
mapeados. Por exemplo, "User already registered" no cadastro confirma que um
e-mail tem conta (enumeração). A recuperação de senha já usa mensagem neutra.
Sugestão: mapear `user_already_exists` para a mensagem genérica de cadastro.

### Info — Regex de `mensagemErroSenha` (PR #5)

`/password.*(breach|leak|pwned)|.../i` é quadrático (~0,3 s com 50 mil
caracteres). A entrada é a mensagem do Supabase Auth, não do usuário, então não
é explorável hoje. Melhor usar `error.code === "weak_password"` e
`error.reasons` (`"pwned"`, `"length"`, `"characters"`) que o Auth já devolve.

## O que foi verificado e está correto

- **RLS:** as 5 tabelas (`products`, `offer_runs`, `image_candidates`,
  `catalog_imports`, `offer_match_memory`) têm RLS e política
  `to authenticated using (auth.uid() = user_id) with check (...)`.
  `image_candidates` também exige que o produto seja do mesmo usuário.
- **RPCs:** todas `SECURITY INVOKER`, com `search_path` fixo, sem parâmetro de
  id de usuário e recusando sessão anônima.
- **Server functions:** as três passam por `requireSupabaseAuth`, que valida o
  JWT com `getClaims`, recusa esquema diferente de `Bearer`, token fora do
  formato e claims sem `sub`, e cria um cliente por requisição com a chave
  publicável (RLS aplicado), sem persistir sessão. A service role não é usada
  em nenhum fluxo.
- **CSRF:** `createCsrfMiddleware` está registrado para server functions.
- **Aceite OAuth:** nonce por aba em `sessionStorage`, validade de 15 min,
  consumo único; registro adulterado é ignorado.
- **Sessão no navegador:** troca de usuário limpa cache do React Query e o
  catálogo; expiração do token encerra a área autenticada.
- **XSS:** nenhum `dangerouslySetInnerHTML`, `innerHTML`, `eval` ou
  `new Function` em `src/`; nomes com HTML são renderizados como texto.
- **Planilha do Clube:** nomes como `=HYPERLINK(...)`, `+SUM`, `@SUM` saem como
  célula de texto (`t: "s"`), nunca como fórmula.
- **Callback de autenticação:** a descrição de erro vinda do provedor não é
  exibida (sem reflexão de texto externo).

## Testes automatizados

| Arquivo                           | Cobre                                                                                                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/seguranca-ssrf.test.ts`    | IPs internos, formas alternativas de IPv4/IPv6, esquemas, credenciais, redirecionamento para destino interno, laço de redirecionamentos                                             |
| `tests/seguranca-entrada.test.ts` | Payloads XSS/SQL/fórmula em nomes de produto e oferta, filtro do PostgREST, `__proto__` em planilha, exportação do Clube, varredura de sinks de XSS                                 |
| `tests/seguranca-sessao.test.ts`  | Bearer ausente/errado, token vazio/forjado/`alg: none`, claims sem `sub`, indisponibilidade do Auth, isolamento do cliente por requisição, aceite OAuth adulterado, cabeçalhos HTTP |
| `tests/seguranca-rls.test.ts`     | Leitura estática das migrações: RLS em toda tabela, políticas por `auth.uid()`, nada para `anon`, sem `SECURITY DEFINER`, `search_path` fixo, RPCs sem id de usuário                |
| `tests/seguranca-senha.test.ts`   | Regras do PR #5: mínimo, tipos inesperados, e-mail com CRLF/payload, strings enormes, mensagens fixas para senha vazada/fraca. Pulado até o PR #5 entrar na `main`                  |

Rodar: `pnpm test` (todos) ou
`node --import ./tests/register.mjs --test tests/seguranca-*.test.ts`.
