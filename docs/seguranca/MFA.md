# Verificação em duas etapas (TOTP)

O login do Nódus pode pedir, além da senha, o código de 6 dígitos de um
aplicativo autenticador (Google Authenticator, 1Password, Authy etc.). É
opcional: conta sem autenticador entra só com a senha, como antes.

> **Limite atual:** até a regra `aal2` da seção 4 ser aplicada, a segunda etapa
> é cobrada **só pela interface do app**. Quem roubar a senha ainda pode chamar
> a API do Supabase direto e ler os dados, sem código nenhum. O banco só passa
> a exigir o código com a regra.

## 1. Ativar e testar

1. Entre no Nódus, abra o perfil (nome no menu, ou a engrenagem no celular) →
   **Verificação em duas etapas** → **Ativar com aplicativo**.
2. Leia o QR Code e **guarde a chave em um gerenciador de senhas**. Ela só
   aparece nesse momento e recria os códigos em outro aparelho.
3. Digite o código e confirme. As outras sessões abertas só com a senha caem.
4. Recomendado: **Adicionar outro autenticador**, em outro aparelho.
5. **Mantenha essa janela aberta** e teste em uma janela anônima: senha certa e
   código errado (não entra), código certo (entra) e `/painel` digitado antes do
   código (volta para a etapa do código).
6. Teste também **Esqueci minha senha**: o link pede o código antes de deixar
   trocar a senha. O próprio Supabase recusa a troca sem ele.

Para desativar, use **Remover** na mesma tela.

## 2. Perdi o celular

Tente nesta ordem:

1. Entrar com o segundo autenticador.
2. Cadastrar a chave guardada em um aplicativo novo.
3. Remover o autenticador pelo Supabase (exige acesso ao projeto):
   - **SQL Editor**, trocando o e-mail:

     ```sql
     select f.id, f.friendly_name, f.status, f.created_at
     from auth.mfa_factors f join auth.users u on u.id = f.user_id
     where lower(u.email) = lower('SEU_EMAIL_AQUI');

     delete from auth.mfa_factors f using auth.users u
     where u.id = f.user_id and lower(u.email) = lower('SEU_EMAIL_AQUI');
     ```

   - ou pelo painel, em _Authentication → Users_ → usuário → opção de remover os
     autenticadores (**não conferido**: a posição e o nome podem mudar).

O link de "Esqueci minha senha" **não** contorna o código. Por isso, proteja
também a conta do Supabase com duas etapas: ela é a chave reserva.

Depois de remover o autenticador:

| Situação                 | O que acontece                                                                                                                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Antes** da regra aal2  | O login volta a pedir só a senha. Entre e ative um autenticador novo.                                                                                                                                                                                             |
| **Depois** da regra aal2 | Só a senha não abre mais o painel (a conta é tratada como sem acesso e desconectada). Abra **`/auth?configurar=mfa`**, entre com a senha e ative um autenticador novo nessa tela; ela não depende da lista de acesso. Ou aplique antes o SQL de volta da seção 4. |

Se o celular perdido estava conectado ao Nódus, entre e use **Sair** no app:
isso encerra todas as sessões da conta. Troque a senha também.

## 3. Como funciona

- Depois da senha a sessão é `aal1`; depois do código, `aal2`. O nível está no
  token e é lido sem rede. A lista de autenticadores vem de `getUser()`.
- `/auth` e `_authenticated` usam a mesma regra (`situacaoMfa` em
  `src/shared/mfa.ts`). Se não der para saber o nível de uma conta com
  autenticador, ninguém entra: `/auth` mostra o erro com **Tentar novamente** e
  **Sair**.
- Autenticador ativado em outro aparelho é notado na próxima checagem completa
  (até 5 minutos de navegação, `VALIDADE_ACESSO_MS`).

## 4. RASCUNHO, não aplicar ainda: exigir o código no banco

```sql
-- RASCUNHO, não aplicar ainda.
create or replace function public.nodus_usuario_autorizado()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
    and exists (
      select 1
      from private.usuarios_autorizados a
      where a.user_id = (select auth.uid())
    );
$$;
```

Voltar atrás (vale na hora, rode no SQL Editor):

```sql
create or replace function public.nodus_usuario_autorizado()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.usuarios_autorizados a
    where a.user_id = (select auth.uid())
  );
$$;
```

### Efeito no app

A função responde `false` para sessão `aal1`, e o app entende `false` como
"conta sem acesso" e **desconecta**. Por isso a ordem importa:

- **Com esta versão do app:** conta com autenticador vai para a etapa do código
  **antes** de a função ser consultada. O login funciona.
- **Conta sem autenticador:** é desconectada ao abrir o painel. Só
  `/auth?configurar=mfa` permite ativar um.
- **Versão antiga do app** (aba antiga aberta ou rollback na Vercel): desconecta
  todo login, porque consulta a função sem pedir o código.
- **Server functions e API direta:** token `aal1` recebe 403 ou nenhuma linha.

### Ordem segura

1. Publicar esta versão e confirmar que ela está em produção.
2. Ativar o autenticador, guardar a chave e, de preferência, ativar um segundo.
3. Sair e entrar de novo com senha e código, no computador e no celular.
4. Deixar o SQL de volta aberto no SQL Editor.
5. Criar a migração, aplicar em produção e registrar a versão como em
   [ACESSO-RESTRITO.md](ACESSO-RESTRITO.md). Recarregar o painel e testar em uma
   janela anônima.
6. Se algo falhar, rodar o SQL de volta.

### O que a migração futura precisa mudar junto

- `scripts/sql/conferir-schema.sql`: a assinatura `fn` muda (gere a nova como
  explica o fim do arquivo). O SQL de volta restaura a assinatura atual.
- `scripts/sql/ci-stub-supabase.sql`: criar `auth.jwt()`; sem ela a migração
  falha na CI.
- `scripts/sql/testar-rls-rascunho.sql`: incluir `aal: aal2` nas claims, senão
  as gravações do teste são recusadas.
- Texto de **Remover** em `ConfigurarMfa.tsx`: "O login volta a pedir só a senha"
  deixa de ser verdade.

## 5. O que foi e o que não foi conferido

- **Testado** num Postgres 17 local com as migrações do repositório: o rascunho
  nega `aal1` e token sem `aal`, aceita `aal2` só para a conta da lista e mantém
  as permissões; o SQL de volta restaura o schema esperado.
- **Lido no código** do Supabase Auth (`supabase/auth`, 28/12/2026): troca de
  senha, remoção e novo cadastro exigem `aal2` quando há autenticador; confirmar
  um código derruba as sessões `aal1`; limite padrão de 10 autenticadores. A
  versão hospedada pode ser diferente.
- **Não testado:** nada foi rodado no Supabase real, nem o `delete` em
  `auth.mfa_factors`, nem a opção do painel. Os testes de interface usam um
  Supabase simulado.
