# Funções de leitura do catálogo: planos, aplicação e reversão

Migração `supabase/migrations/20261229190000_resumo_e_conflitos_do_catalogo.sql` (itens M9, M10 e M11 da auditoria de 28/12/2026). Cria duas funções de leitura e não muda dados, tabelas, políticas, índices nem regras de correspondência.

| Função                         | Devolve                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------- |
| `resumo_categorias_catalogo()` | Total e assinatura de cada categoria. A assinatura muda com qualquer coluna que o app carrega.    |
| `conflitos_catalogo()`         | Cadastros de mesma categoria e descrição com código, unidade, preço, custo ou estoque diferentes. |

As duas rodam com os direitos de quem chama (RLS), filtram por `auth.uid()` e só `authenticated` (e `service_role`, pelo padrão do Supabase) pode executá-las.

## Medições

Postgres 17.12 local, `EXPLAIN (ANALYZE, BUFFERS)` como `authenticated` com RLS ligado, dados em memória. Catálogo fictício: 24.000 produtos de um usuário em 25 categorias (uma nula; a maior com 2.829 produtos), 39 pares de conflitos, tabela de 6,4 MB. São tempos do banco, sem rede; o servidor do plano gratuito é mais lento, então valem como comparação.

| Consulta                                     | Plano sem índice novo                     | Sem índice novo | Com `(user_id, category, id)` |
| -------------------------------------------- | ----------------------------------------- | --------------- | ----------------------------- |
| `resumo_categorias_catalogo()`               | Seq Scan + HashAggregate (25 linhas)      | 57 a 81 ms      | igual (lê tudo)               |
| `conflitos_catalogo()`                       | Seq Scan + agregação + junção (78 linhas) | 153 a 201 ms    | igual (lê tudo)               |
| Página da maior categoria (`limit 1000`)     | Seq Scan + ordenação, 807 blocos          | 5,2 ms          | 2,2 ms                        |
| Página de uma categoria média (811 produtos) | Seq Scan + ordenação, 807 blocos          | 5,2 ms          | 1,0 ms                        |
| Página de `category is null` (661 produtos)  | Seq Scan + ordenação, 807 blocos          | 4,0 ms          | 0,8 ms                        |
| Primeira página do catálogo inteiro          | Index Scan em `products_pkey`             | 1,1 ms          | igual                         |
| Última página do catálogo inteiro (`offset`) | Seq Scan + ordenação em disco (4,9 MB)    | 25 ms           | igual                         |

## Decisão: nenhum índice novo

O índice `(user_id, category, id)` pouparia de 3 a 4 ms por página de categoria, pouco perto do tempo de rede de cada pedido, e não ajuda as duas funções, que precisam ler o catálogo todo. Em troca ocuparia 1,6 MB e encareceria as gravações (mediana de 5 rodadas):

| Gravação                                          | Sem índice novo | Com índice novo |
| ------------------------------------------------- | --------------- | --------------- |
| Atualizar preço, custo e estoque de tudo (24 mil) | 582 ms          | 831 ms          |
| Atualizar a maior categoria (2.829)               | 58 ms           | 81 ms           |
| Inserir de novo a maior categoria                 | 44 ms           | 66 ms           |

Vale medir de novo se o catálogo crescer muito (centenas de milhares de produtos).

## Correspondência com o app

`conflitos_catalogo` repete em SQL a conta de `normalizarTexto`. Conferido localmente: resultado igual nos 1.112.063 caracteres Unicode possíveis (todos menos o nulo, que o Postgres não guarda) e, em 60.000 cadastros aleatórios, a tela montada com as linhas da função ficou idêntica à montada com o catálogo inteiro. O app reagrupa o que recebe, então a regra da tela continua sendo a dele.

## Aplicar (antes do merge do PR)

O app novo chama as funções sem alternativa: elas precisam existir antes da publicação.

1. No SQL Editor de produção, cole e rode o arquivo da migração inteiro. Pode rodar mais de uma vez.
2. Registre a versão `20261229190000` como nas migrações anteriores ([`ACESSO-RESTRITO.md`](../seguranca/ACESSO-RESTRITO.md)).

## Verificar

1. Rode `scripts/sql/conferir-schema.sql` (só leitura): todas as linhas com `ok`; `fn` e `fnacl` com 12 itens.
2. No SQL Editor não há usuário logado, então as funções devolvem zero linhas. Para ver o resultado da conta:

   ```sql
   begin;
   select set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true)
   from private.usuarios_autorizados;
   set local role authenticated;
   select * from public.resumo_categorias_catalogo();
   select count(*) from public.conflitos_catalogo();
   rollback;
   ```

O comportamento é testado na CI por `scripts/sql/testar-funcoes-catalogo.sql`, num banco descartável. Não rode esse teste em produção.

## Desfazer

Primeiro volte o app para a versão anterior (a nova depende das funções). Depois:

```sql
drop function if exists public.resumo_categorias_catalogo();
drop function if exists public.conflitos_catalogo();
notify pgrst, 'reload schema';
```

Nenhum dado se perde. Reverta também os valores `fn` e `fnacl` de `conferir-schema.sql` junto com o PR.
