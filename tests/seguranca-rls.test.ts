/**
 * Testes de segurança: isolamento de dados entre usuários (RLS) nas migrações.
 *
 * Não há Postgres no CI, então estes testes leem `supabase/migrations/*.sql` e
 * verificam as regras que impedem um usuário de ler ou alterar dados de outro:
 * - toda tabela do schema public tem RLS ligado e política por `auth.uid()`;
 * - nenhuma política ou concessão vale para `anon`/`public` ou é `using (true)`;
 * - nenhuma função roda como SECURITY DEFINER (que ignoraria o RLS), exceto as
 *   duas do acesso restrito, que só leem a lista de acesso em `private`;
 * - toda função fixa `search_path` (evita sequestro por objetos homônimos);
 * - RPCs expostas a `authenticated` foram retiradas de `public` e de `anon`;
 * - RPCs usam `auth.uid()` e não aceitam o id do usuário como parâmetro.
 *
 * Uma nova migração que quebre qualquer regra faz o teste falhar.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const pasta = join(import.meta.dirname, "../supabase/migrations");
const migracoes = readdirSync(pasta)
  .filter((nome) => nome.endsWith(".sql"))
  .sort()
  .map((nome) => ({ nome, sql: readFileSync(join(pasta, nome), "utf8") }));
/** SQL de todas as migrações, em minúsculas e sem comentários de linha. */
const sql = migracoes
  .map(({ sql }) => sql.replace(/--[^\n]*/g, ""))
  .join("\n")
  .toLowerCase();

const tabelas = [
  ...new Set(
    [...sql.matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map(([, nome]) => nome!),
  ),
];

/** Corpo das políticas: `create policy "x" on public.tabela ... ;` */
const politicas = [...sql.matchAll(/create policy "[^"]+"\s+on public\.(\w+)([\s\S]*?);/g)].map(
  ([, tabela, corpo]) => ({ tabela: tabela!, corpo: corpo!.replace(/\s+/g, " ") }),
);

/**
 * Cada `create [or replace] function public.nome(...)` até o `;` final, que
 * inclui cláusulas escritas depois do corpo (`$$ language plpgsql set ...;`).
 * Só a última definição de cada função conta, pois é a que está em produção.
 */
const funcoes = [
  ...new Map(
    [
      ...sql.matchAll(
        /create (?:or replace )?function public\.(\w+)\s*\(([\s\S]*?)\)\s*returns([\s\S]*?)as (\$\w*\$)[\s\S]*?\4[^;]*;/g,
      ),
    ].map(([bloco, nome, parametros]) => [
      nome!,
      { nome: nome!, parametros: parametros!, bloco: bloco! },
    ]),
  ).values(),
];

test("RLS: encontra as tabelas esperadas nas migrações", () => {
  for (const tabela of [
    "products",
    "offer_runs",
    "image_candidates",
    "catalog_imports",
    "offer_match_memory",
  ]) {
    assert.ok(tabelas.includes(tabela), tabela);
  }
});

test("RLS: toda tabela do schema public tem row level security ligado", () => {
  for (const tabela of tabelas) {
    assert.match(
      sql,
      new RegExp(`alter table public\\.${tabela} enable row level security`),
      `${tabela} sem RLS`,
    );
    assert.doesNotMatch(
      sql,
      new RegExp(`alter table public\\.${tabela} disable row level security`),
      `${tabela} desliga RLS`,
    );
  }
});

test("RLS: toda tabela tem política que restringe linhas ao próprio usuário", () => {
  for (const tabela of tabelas) {
    // A política restritiva da conta única só reduz o acesso; as demais
    // (permissivas) precisam amarrar a linha ao próprio usuário.
    const restritiva =
      /^ as restrictive for all to authenticated using \(\(select public\.nodus_usuario_autorizado\(\)\)\) with check \(\(select public\.nodus_usuario_autorizado\(\)\)\)$/;
    const daTabela = politicas.filter((p) => p.tabela === tabela && !restritiva.test(p.corpo));
    assert.ok(daTabela.length > 0, `${tabela} sem política`);
    for (const { corpo } of daTabela) {
      assert.match(corpo, /to authenticated/, `${tabela}: política sem "to authenticated"`);
      assert.match(
        corpo,
        /using \(\(?(select )?auth\.uid\(\)\)? = user_id/,
        `${tabela}: USING sem auth.uid() = user_id`,
      );
      // Políticas FOR ALL precisam de WITH CHECK, senão o INSERT/UPDATE
      // poderia gravar linhas com user_id de outra pessoa.
      assert.match(corpo, /with check \(\s*\(?(select )?auth\.uid\(\)\)? = user_id/, tabela);
    }
  }
});

test("RLS: nenhuma política ou concessão aberta a anon, public ou using (true)", () => {
  for (const { tabela, corpo } of politicas) {
    assert.doesNotMatch(corpo, /to (anon|public)\b/, tabela);
    assert.doesNotMatch(corpo, /using \(\s*true\s*\)/, tabela);
    assert.doesNotMatch(corpo, /with check \(\s*true\s*\)/, tabela);
  }
  assert.doesNotMatch(sql, /grant [^;]* to (anon|public)\b/);
});

test("RLS: candidatos de imagem só podem apontar para produtos do próprio usuário", () => {
  const politica = politicas.find((p) => p.tabela === "image_candidates");
  assert.ok(politica);
  assert.match(
    politica.corpo,
    /exists \( select 1 from public\.products p where p\.id = product_id and p\.user_id = auth\.uid\(\)/,
  );
});

/**
 * Únicas funções SECURITY DEFINER permitidas: leem só `private.*` (a lista de
 * acesso), que nenhum papel da API alcança, e não tocam tabelas do app.
 */
const DEFINER_PERMITIDAS = new Set(["nodus_usuario_autorizado", "bloquear_novas_contas"]);

test("funções: nenhuma usa SECURITY DEFINER fora do acesso restrito", () => {
  assert.ok(funcoes.length >= 4, "esperava encontrar as funções das migrações");
  const definer = [
    ...sql.matchAll(
      /create (?:or replace )?function (?:public|private)\.(\w+)\s*\([^;]*?as \$\w*\$/g,
    ),
  ].filter(([bloco]) => /security definer/.test(bloco));
  assert.equal(definer.length, sql.match(/security definer/g)?.length ?? 0);
  for (const [bloco, nome] of definer) {
    assert.ok(DEFINER_PERMITIDAS.has(nome!), `${nome} usa SECURITY DEFINER`);
    assert.match(bloco, /set search_path = ''/, `${nome} sem search_path vazio`);
    assert.doesNotMatch(bloco, /public\.(products|offer_runs)/);
  }
});

test("funções: todas fixam search_path", () => {
  for (const { nome, bloco } of funcoes) {
    assert.match(bloco, /set search_path (to|=)/, `${nome} sem search_path`);
  }
});

/**
 * Só leitura, com RLS e filtro pelo próprio usuário: sem sessão, auth.uid() é
 * nulo e nenhuma linha volta. Funções que gravam precisam recusar com erro.
 */
const LEITURAS_DO_PROPRIO_USUARIO = new Set(["resumo_categorias_catalogo", "conflitos_catalogo"]);

test("funções: RPCs não recebem o id do usuário e conferem auth.uid()", () => {
  for (const { nome, parametros, bloco } of funcoes) {
    if (nome === "update_updated_at_column" || nome === "catalog_product_match_key") continue;
    // Sem sessão, auth.uid() é nulo e a função responde false (nega o acesso).
    if (nome === "nodus_usuario_autorizado") {
      assert.match(bloco, /where a\.user_id = \(select auth\.uid\(\)\)/);
      continue;
    }
    if (LEITURAS_DO_PROPRIO_USUARIO.has(nome)) {
      assert.equal(parametros.trim(), "", `${nome} não deveria receber parâmetros`);
      assert.match(bloco, /\bstable\s+security invoker\b/, `${nome} precisa ser só leitura`);
      assert.match(bloco, /from public\.products p\s+where p\.user_id = \(select auth\.uid\(\)\)/);
      continue;
    }
    assert.doesNotMatch(parametros, /user_id|usuario|owner/, `${nome} aceita id de usuário`);
    assert.match(bloco, /auth\.uid\(\)/, `${nome} não confere a sessão`);
    assert.match(bloco, /is null then\s+raise exception/, `${nome} não recusa sessão anônima`);
  }
});

test("funções: RPCs expostas a authenticated foram retiradas de public e anon", () => {
  const concedidas = [
    ...sql.matchAll(/grant execute on function public\.(\w+)\(([^)]*)\)\s+to authenticated/g),
  ].map(([, nome]) => nome!);
  assert.ok(concedidas.length >= 4);
  for (const nome of new Set(concedidas)) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${nome}\\(`), `${nome}/public`);
    assert.match(
      sql,
      new RegExp(`revoke execute on function public\\.${nome}\\([^)]*\\) from anon`),
      `${nome} ainda executável por anon`,
    );
  }
});
