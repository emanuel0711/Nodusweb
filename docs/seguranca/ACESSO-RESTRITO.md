# Acesso restrito a uma única conta — 08/12/2026

O Nódus passa a ser de uso interno: só a conta do dono entra. Este documento
traz a auditoria de autenticação, autorização e rotas, as mudanças feitas e os
passos que **só podem ser feitos no painel do Supabase**.

> **Ordem segura (não pule):** 1) confirmar que a conta entra com e-mail e
> senha → 2) rodar o SQL → 3) mudar o painel do Supabase → 4) fazer o merge.
> Rodar o SQL antes do merge é seguro: o código atual continua funcionando para
> a conta liberada.

## 1. Como a conta é provisionada (verificação anti-bloqueio)

- A conta vive no Supabase Auth (`auth.users`, projeto `amcfgvgyaqwkoxmoncwo`).
  O código não guarda e-mail nem ID de ninguém (o repositório é público).
- A autorização passa a depender de uma linha em `private.usuarios_autorizados`
  (schema fora da API). A migração cria a tabela vazia; o passo 2.2 libera a
  conta. Sem essa linha, ninguém vê dados (falha fechada).
- **Nenhuma variável de ambiente nova.** Continuam as mesmas:

| Variável                                   | Onde              | Uso                                                                                                                                       |
| ------------------------------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_PUBLISHABLE_KEY`            | Vercel (build)    | Obrigatória. Chave publicável (pública por definição).                                                                                    |
| `VITE_SUPABASE_URL`                        | Vercel (build)    | Opcional; padrão é a URL do projeto.                                                                                                      |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Vercel (servidor) | Obrigatórias para as server functions de busca de imagem.                                                                                 |
| `SUPABASE_SERVICE_ROLE_KEY`                | —                 | **Não usada**: o cliente administrativo (`client.server.ts`) foi removido. Se estiver na Vercel, pode remover. Nunca com prefixo `VITE_`. |

### 1.1 Conferir as contas existentes (SQL Editor)

```sql
select id, email,
       email_confirmed_at is not null           as email_confirmado,
       coalesce(encrypted_password, '') <> ''   as tem_senha,
       raw_app_meta_data -> 'providers'         as provedores,
       created_at, last_sign_in_at
from auth.users
order by created_at;
```

- A sua linha precisa ter `email_confirmado = true`.
- Se `tem_senha = false` (conta criada pelo Google) ou se você não lembra a
  senha: no site atual, abra `/auth` → **Esqueci minha senha** → informe o
  e-mail → abra o link → defina a senha (mín. 8). Depois **saia e entre de novo
  com e-mail e senha** para confirmar. Faça isso **antes** de desligar o Google.
  O link volta para `https://nodusweb.vercel.app/auth?reset=1`; essa URL precisa
  estar em _Authentication → URL Configuration → Redirect URLs_ (ex.:
  `https://nodusweb.vercel.app/auth*`).
- Qualquer outra linha é uma conta criada pelo cadastro público ou pelo Google.
  Anote-as para o passo 3.3.

## 2. SQL para colar no SQL Editor

### 2.1 Migração

Cole o arquivo inteiro
[`supabase/migrations/20261208190000_acesso_restrito_conta_unica.sql`](../../supabase/migrations/20261208190000_acesso_restrito_conta_unica.sql)
e rode. Ele cria a lista de acesso, a RPC `nodus_usuario_autorizado()`, uma
política RLS **restritiva** em toda tabela de `public` com RLS, retira o papel
`anon` das tabelas e cria o gatilho que recusa novas contas em `auth.users`.
Se aparecer um aviso "Tabela ... está sem RLS", me avise antes de seguir.

### 2.2 Liberar a sua conta (logo em seguida)

Troque `SEU_EMAIL_AQUI` pelo e-mail da sua conta:

```sql
begin;
insert into private.usuarios_autorizados (user_id, email)
select id, lower(email) from auth.users where lower(email) = lower('SEU_EMAIL_AQUI')
on conflict (user_id) do update set email = excluded.email;

do $$
begin
  if (select count(*) from private.usuarios_autorizados) <> 1 then
    raise exception 'Esperava exatamente 1 conta autorizada. Confira o e-mail.';
  end if;
end
$$;
commit;
```

Se o e-mail estiver errado, o bloco falha e nada é gravado.

### 2.3 Conferir

```sql
-- Lista, políticas e gatilho
select user_id, email from private.usuarios_autorizados;
select tablename, policyname, permissive from pg_policies where schemaname = 'public' order by 1, 2;
select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;

-- Simula a sua sessão: deve dar eu_autorizado = true e mostrar seus produtos
begin;
select set_config('request.jwt.claims',
  json_build_object('sub', (select user_id from private.usuarios_autorizados limit 1),
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.nodus_usuario_autorizado() as eu_autorizado,
       (select count(*) from public.products) as meus_produtos;
rollback;
```

## 3. Painel do Supabase (só você consegue mudar)

1. **Authentication → Sign In / Providers → User Signups:** desligue _Allow new
   users to sign up_. Deixe _Allow anonymous sign-ins_ desligado.
2. **Authentication → Sign In / Providers → Google:** desligue o provedor (e,
   se quiser, apague o OAuth Client no Google Cloud Console). Remover o botão do
   app não impede a API de aceitar o Google; só o painel impede. O provedor
   **Email** continua ligado (é o login).
3. **Authentication → Users:** apague as contas que não são suas (passo 1.1).
   Os dados delas são apagados em cascata.
4. **Authentication → Sign In / Providers → Email:** senha mínima **12** e
   _Password requirements_ com maiúsculas, minúsculas, dígitos e símbolos
   (configurado em 14/12/2026). O app pede o mesmo mínimo
   (`TAMANHO_MINIMO_SENHA` em `src/shared/senha.ts`).
   _Leaked password protection_ só existe no plano Pro; o projeto fica no
   plano gratuito sem ela (decisão de 14/12/2026).
5. Opcional: ativar a verificação em duas etapas (TOTP) pelo perfil, no próprio
   app. Veja [MFA.md](MFA.md).

## 4. Depois do merge (Vercel)

- Abrir `https://nodusweb.vercel.app/` → vai direto para a tela de login.
- Entrar com e-mail e senha → painel.
- Em uma janela anônima, abrir `/painel`, `/catalogo`, `/ofertas` → voltam para
  o login sem mostrar dados.
- Cadastro pela API deve falhar ("Signups not allowed" ou "Cadastro desativado"):

```bash
curl -s -X POST https://amcfgvgyaqwkoxmoncwo.supabase.co/auth/v1/signup \
  -H "apikey: <VITE_SUPABASE_PUBLISHABLE_KEY>" -H "content-type: application/json" \
  -d '{"email":"teste-bloqueio@example.com","password":"SenhaDeTeste123!"}'
```

## 5. Se precisar desfazer ou liberar outra conta

- Liberar mais alguém: crie a conta pelo painel depois de
  `insert into private.cadastros_permitidos (email) values ('outro@exemplo.com');`
  e depois insira a linha dela em `private.usuarios_autorizados`.
- Se o app negar o seu acesso por engano, rode de novo o passo 2.2.
- Desligar a trava inteira (emergência):

```sql
do $$
declare t record;
begin
  for t in select tablename from pg_policies
           where schemaname = 'public' and policyname = 'Somente conta autorizada'
  loop
    execute format('drop policy "Somente conta autorizada" on public.%I', t.tablename);
  end loop;
end $$;
create or replace function private.bloquear_novas_contas() returns trigger
  language plpgsql security definer set search_path = '' as $$ begin return new; end; $$;
```

(Sem as políticas, o código novo continua exigindo a linha em
`private.usuarios_autorizados`.)

### Tabelas criadas depois desta migração

O laço do passo 2.1 só aplicou "Somente conta autorizada" às tabelas que já
existiam. Toda tabela nova em `public` precisa criar a mesma política na
própria migração (exemplo: `20261209200000_club_carousels.sql`).

### RLS nas tabelas privadas (14/12/2026)

`private.usuarios_autorizados` e `private.cadastros_permitidos` têm RLS ligado
e **nenhuma política**: só o dono (`postgres`) e as funções `SECURITY DEFINER`
que pertencem a ele (`nodus_usuario_autorizado()` e o gatilho
`bloquear_novas_contas`) leem ou gravam. É uma defesa extra: o schema
`private` já não tem `USAGE` nem grants para `anon`/`authenticated`.

Até 14/12/2026 o RLS estava desligado em produção, embora a migração de
08/12 o ligasse (o SQL colado no SQL Editor era uma versão anterior). A
migração `20261214180000_alinhar_producao_e_repositorio.sql` ligou o RLS e
alinhou o resto do schema. Para conferir a qualquer momento se produção
continua igual ao repositório, rode `scripts/sql/conferir-schema.sql` no SQL
Editor: todas as linhas devem sair `ok`. A CI faz a mesma conferência num
Postgres limpo a cada push (job "Migrações num Postgres limpo").

Para criar uma tabela nova em `public` ou mudar uma função, crie a migração
no repositório, rode-a no SQL Editor e registre a versão em
`supabase_migrations.schema_migrations` (`insert ... (version, name)`), e
atualize a tabela `esperado` de `scripts/sql/conferir-schema.sql`.

### Privilégios de tabela (28/12/2026)

`authenticated` só tem `SELECT`, `INSERT`, `UPDATE` e `DELETE` nas tabelas de
`public`, sempre sob RLS. `TRUNCATE`, `TRIGGER`, `REFERENCES` e `MAINTAIN`
foram revogados, inclusive do padrão de tabelas novas criadas por `postgres`
(`20261228180000_menor_privilegio_authenticated.sql`). O `conferir-schema.sql`
confere os dois: linhas `tblacl` (tabelas atuais) e `defacl` (padrão).

## 6. Auditoria — achados

| Severidade | Achado                                                                                                                                                                  | Situação                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Alta       | Cadastro público aberto: aba "Criar conta" e `POST /auth/v1/signup` com a chave publicável                                                                              | Corrigido (UI, gatilho no banco) + painel   |
| Alta       | Autorização = autenticação: qualquer conta logada usava as server functions de imagem (buscas e downloads no servidor, custo e abuso)                                   | Corrigido (lista de acesso no middleware)   |
| Média      | Login com Google aceitava qualquer conta Google e criava usuário na hora                                                                                                | Removido do app + desligar no painel        |
| Média      | Qualquer conta logada abria todas as telas (só RLS por usuário separava os dados)                                                                                       | Corrigido (rota protegida + RLS restritiva) |
| Baixa      | Página pública de apresentação, Termos e Privacidade, e `robots.txt` liberando indexação                                                                                | Removidos; `noindex` e `Disallow: /`        |
| Baixa      | Contas criadas antes da trava podem existir                                                                                                                             | Ação manual (passos 1.1 e 3.3)              |
| Baixa      | Mensagem de erro do Auth mostrava o texto original (com código e status) quando não reconhecida                                                                         | Corrigido (mensagem genérica)               |
| Info       | `/painel`, `/catalogo`, `/ofertas` respondem 200 com o esqueleto da página; nada é renderizado no servidor (`ssr: false`) e os dados só vêm do Supabase após a checagem | Aceito                                      |
| Info       | `supabaseAdmin` (service role) existe mas não é usado; o app nunca ignora o RLS                                                                                         | Teste trava o uso                           |
| Info       | Chave publicável no bundle é pública por definição; a proteção é o RLS                                                                                                  | Aceito                                      |
| Info       | "Esqueci minha senha" continua público: só envia e-mail para conta existente e tem limite de envio; é o caminho anti-bloqueio                                           | Aceito                                      |

Sem achados novos: CSRF das server functions, cabeçalhos de segurança, SSRF
(PR #7), RPCs sem `anon` (migração de 08/12), isolamento por usuário nas
políticas existentes, nenhuma rota de API (server route) pública.

### Camadas da trava

1. **Banco (RLS restritiva):** toda tabela de `public` com RLS exige
   `nodus_usuario_autorizado()`, além da política por usuário. Vale para o app,
   para chamadas diretas à API com a chave publicável e para as RPCs (todas
   SECURITY INVOKER).
2. **Banco (gatilho em `auth.users`):** nenhuma conta nova é criada, mesmo se o
   cadastro for religado no painel.
3. **Server functions:** `requireSupabaseAuth` valida o token e consulta a lista
   de acesso antes do handler (`src/integrations/supabase/auth-middleware.ts`).
4. **Rotas:** `/` redireciona para `/auth`; `_authenticated` exige sessão e
   lista de acesso, senão desconecta e volta ao login com o motivo
   (`src/routes/_authenticated/route.tsx`, `src/shared/acesso.ts`).
5. **Tela de login:** só e-mail e senha e recuperação de senha.

## 7. Testes

`tests/acesso-restrito.test.ts` trava: regra de acesso falha fechada; tela sem
Google, sem cadastro e sem login anônimo; nenhum código chama `signUp` ou
`signInWithOAuth`; `/` só redireciona; páginas públicas removidas; rota
protegida nega sessão ausente, conta fora da lista e banco sem configuração;
toda server function usa o middleware; service role não usada; migração com
política restritiva, gatilho e sem concessões a `anon`.
`tests/seguranca-sessao.test.ts` cobre o middleware com conta fora da lista.
`tests/seguranca-rls.test.ts` só aceita SECURITY DEFINER nas duas funções da
lista de acesso.
