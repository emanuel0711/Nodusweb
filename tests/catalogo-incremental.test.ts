/**
 * Atualização do catálogo por categoria (auditoria de 28/12/2026, M9 e M10).
 *
 * Antes, passado um minuto ou depois de qualquer gravação, o catálogo inteiro
 * era baixado de novo. Agora o resumo por categoria diz o que mudou. Aqui o
 * módulo real conversa, pelo cliente real do Supabase, com um banco falso.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { beforeEach, mock, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { Produto } from "../src/modules/catalogo/catalogo";

interface Pedido {
  tipo: "resumo" | "produtos";
  categoria: string | undefined;
  inicio: number;
}

let tabela: Produto[] = [];
let pedidos: Pedido[] = [];
/** Roda antes de cada resposta: grava no meio da carga, ou segura o pedido. */
let aoResponder: (pedido: Pedido) => void | Promise<void> = () => undefined;
let tipoComFalha: Pedido["tipo"] | null = null;

function resumir() {
  const categorias = [...new Set(tabela.map((p) => p.category))].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : a < b ? -1 : 1,
  );
  return categorias.map((categoria) => {
    const linhas = tabela.filter((p) => p.category === categoria).map((p) => JSON.stringify(p));
    const assinatura = createHash("sha256").update(linhas.sort().join("\n")).digest("hex");
    return { categoria, total: linhas.length, assinatura };
  });
}

async function responder(entrada: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(entrada));
  const resumo = url.pathname.endsWith("/rpc/resumo_categorias_catalogo");
  if (!resumo) assert.equal(url.pathname, "/rest/v1/products");
  const inicio = Number(url.searchParams.get("offset") ?? 0);
  const filtro = url.searchParams.get("category") ?? undefined;
  const pedido: Pedido = { tipo: resumo ? "resumo" : "produtos", categoria: filtro, inicio };
  pedidos.push(pedido);
  await aoResponder(pedido);
  if (pedido.tipo === tipoComFalha)
    return new Response(JSON.stringify({ message: `queda em ${pedido.tipo}` }), { status: 500 });
  if (!resumo) assert.equal(url.searchParams.get("order"), "id.asc");
  const linhas = resumo
    ? resumir()
    : tabela
        .filter(
          (p) =>
            filtro === undefined ||
            (filtro === "is.null" ? p.category === null : filtro === `eq.${p.category}`),
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1));
  const limite = Math.min(Number(url.searchParams.get("limit")), 1000);
  const pagina = linhas.slice(inicio, inicio + limite);
  return new Response(JSON.stringify(pagina), {
    headers: {
      "content-type": "application/json",
      "content-range": `${inicio}-${inicio + pagina.length - 1}/${linhas.length}`,
    },
  });
}

(globalThis as Record<string, unknown>)["supabaseDoTeste"] = createClient(
  "http://supabase.teste",
  "chave-ficticia",
  { global: { fetch: responder }, auth: { persistSession: false, autoRefreshToken: false } },
);
registerHooks({
  resolve(destino, contexto, seguir) {
    if (destino !== "@/integrations/supabase/client") return seguir(destino, contexto);
    const codigo = "export const supabase = globalThis.supabaseDoTeste;";
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});
const { carregarTodosProdutos, definirUsuarioDoCatalogo, invalidarCacheCatalogo } =
  await import("../src/modules/catalogo/catalogo");
const { carregarCategorias } = await import("../src/modules/catalogo/use-catalogo");

const idDe = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const produto = (n: number, category: string | null, extra: Partial<Produto> = {}): Produto => ({
  id: idDe(n),
  updated_at: "2026-12-01T00:00:00Z",
  internal_code: null,
  promotion_code: null,
  ean: String(7_890_000_000_000 + n),
  additional_eans: [],
  description: `PRODUTO FICTICIO ${n}`,
  unit: "UN",
  unit_price: 10,
  cost: 5,
  category,
  image_url: null,
  stock_quantity: 1,
  stock_updated_at: null,
  ...extra,
});
const alterar = (n: number, mudanca: Partial<Produto>) => {
  tabela = tabela.map((p) => (p.id === idDe(n) ? { ...p, ...mudanca } : p));
};
const remover = (n: number) => {
  tabela = tabela.filter((p) => p.id !== idDe(n));
};
const acharTodos = (catalogo: Produto[], n: number) => catalogo.filter((p) => p.id === idDe(n));
const resumos = () => pedidos.filter((p) => p.tipo === "resumo").length;
const categoriasLidas = () =>
  pedidos.filter((p) => p.tipo === "produtos").map((p) => p.categoria ?? "tudo");

let contas = 0;
/** Outra conta e de volta: descarta a cópia, então a próxima carga é completa. */
function esvaziarCache() {
  definirUsuarioDoCatalogo(null);
  definirUsuarioDoCatalogo(`conta-${++contas}`);
}

/** Confere o resultado com o de uma carga completa: mesmo conteúdo e mesma ordem. */
async function assertIgualCargaCompleta(catalogo: Produto[]) {
  aoResponder = () => undefined;
  esvaziarCache();
  assert.deepEqual(catalogo, await carregarTodosProdutos());
}

function segurar() {
  let soltar!: () => void;
  const espera = new Promise<void>((resolver) => (soltar = resolver));
  return { espera, soltar };
}

const passar = (ms: number) => mock.timers.tick(ms);

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
  aoResponder = () => undefined;
  tipoComFalha = null;
  // Categorias intercaladas por id, uma delas nula, e um produto com vários EANs.
  const categorias = ["A", "B", "C", "D", null];
  tabela = Array.from({ length: 50 }, (_, i) => produto(i, categorias[i % 5]!));
  alterar(11, { additional_eans: ["222", "111"] });
  esvaziarCache();
  pedidos = [];
});

test("primeira carga: o resumo é respondido antes da primeira página", async () => {
  tabela = Array.from({ length: 2_500 }, (_, i) => produto(i, i % 2 ? "A" : "B"));
  const { espera, soltar } = segurar();
  aoResponder = (pedido) => (pedido.tipo === "resumo" ? espera : undefined);
  const carga = carregarTodosProdutos();
  await new Promise((resolver) => setTimeout(resolver, 20));
  assert.deepEqual(
    pedidos.map((p) => p.tipo),
    ["resumo"],
  );
  soltar();
  assert.equal((await carga).length, 2_500);
  assert.equal(pedidos.length, 1 + 3);
});

test("sem mudança: um pedido, a mesma lista e mais um minuto de validade", async () => {
  const primeira = await carregarTodosProdutos();
  passar(59_999);
  pedidos = [];
  assert.equal(await carregarTodosProdutos(), primeira);
  assert.equal(pedidos.length, 0);
  passar(1);
  assert.equal(await carregarTodosProdutos(), primeira);
  assert.deepEqual(
    pedidos.map((p) => p.tipo),
    ["resumo"],
  );
  passar(59_999);
  assert.equal(await carregarTodosProdutos(), primeira);
  assert.equal(pedidos.length, 1);
  invalidarCacheCatalogo();
  assert.equal(await carregarTodosProdutos(), primeira);
  assert.equal(pedidos.length, 2);
});

test("produto alterado: só a categoria dele, e os outros objetos continuam os mesmos", async () => {
  const antes = await carregarTodosProdutos();
  alterar(6, { unit_price: 99, additional_eans: ["999", "888"] });
  invalidarCacheCatalogo();
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.equal(resumos(), 1);
  assert.deepEqual(categoriasLidas(), ["eq.B"]);
  assert.deepEqual(
    acharTodos(depois, 6).map((p) => [p.ean, p.unit_price]),
    [
      ["7890000000006", 99],
      ["999", 99],
      ["888", 99],
    ],
  );
  assert.equal(acharTodos(depois, 7)[0], acharTodos(antes, 7)[0]);
  assert.notEqual(depois, antes);
  assert.equal(acharTodos(antes, 6)[0]!.unit_price, 10, "a lista antiga não muda");
  await assertIgualCargaCompleta(depois);
});

test("categoria nova, categoria que sumiu e categoria nula", async () => {
  await carregarTodosProdutos();
  tabela = tabela.filter((p) => p.category !== "C");
  tabela.push(produto(500, 'NOVA, (COM) "SINAIS"'));
  alterar(4, { description: "SEM CATEGORIA ALTERADO" });
  passar(60_000);
  pedidos = [];
  // Três categorias pequenas custariam mais pedidos que a página única.
  await assertIgualCargaCompleta(await carregarTodosProdutos());

  await carregarTodosProdutos();
  alterar(9, { cost: 1 });
  passar(60_000);
  pedidos = [];
  const semCategoria = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["is.null"]);
  await assertIgualCargaCompleta(semCategoria);

  await carregarTodosProdutos();
  tabela.push(produto(501, "OUTRA, (NOVA)"));
  passar(60_000);
  pedidos = [];
  const comNova = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["eq.OUTRA, (NOVA)"]);
  await assertIgualCargaCompleta(comNova);

  await carregarTodosProdutos();
  tabela = tabela.filter((p) => p.category !== "D");
  passar(60_000);
  pedidos = [];
  const semD = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), [], "categoria removida não pede produtos");
  await assertIgualCargaCompleta(semD);

  await carregarTodosProdutos();
  tabela = [];
  passar(60_000);
  assert.deepEqual(await carregarTodosProdutos(), []);
});

test("várias categorias de um catálogo grande: ordem igual à da carga completa", async () => {
  const categorias = ["A", "B", "C", "D", "E", "F", "G", "H"];
  tabela = Array.from({ length: 4_000 }, (_, i) => produto(i, categorias[i % 8]!));
  await carregarTodosProdutos();
  alterar(0, { additional_eans: ["20", "10"] });
  remover(9);
  tabela.push(produto(5_000, "C"));
  invalidarCacheCatalogo();
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas().sort(), ["eq.A", "eq.B", "eq.C"]);
  assert.deepEqual(
    acharTodos(depois, 0).map((p) => p.ean),
    ["7890000000000", "20", "10"],
  );
  await assertIgualCargaCompleta(depois);
});

test("produto que muda de categoria aparece uma vez", async () => {
  tabela = Array.from({ length: 3_000 }, (_, i) => produto(i, `CAT ${i % 6}`));
  await carregarTodosProdutos();
  alterar(1, { category: "CAT 4" });
  invalidarCacheCatalogo();
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas().sort(), ["eq.CAT 1", "eq.CAT 4"]);
  assert.deepEqual(
    acharTodos(depois, 1).map((p) => p.category),
    ["CAT 4"],
  );
  await assertIgualCargaCompleta(depois);
});

test("produto movido durante a recarga aparece uma vez e é conferido de novo", async () => {
  await carregarTodosProdutos();
  alterar(0, { unit_price: 20 });
  invalidarCacheCatalogo();
  // B não mudou no resumo; o produto 1 sai dela antes de A ser lida.
  aoResponder = (pedido) => {
    if (pedido.tipo === "produtos") alterar(1, { category: "A" });
  };
  const durante = await carregarTodosProdutos();
  assert.deepEqual(
    acharTodos(durante, 1).map((p) => p.category),
    ["A"],
  );
  aoResponder = () => undefined;
  passar(60_000);
  await assertIgualCargaCompleta(await carregarTodosProdutos());
});

test("desfazer importação com as datas antigas restaura os dados", async () => {
  const original = await carregarTodosProdutos();
  const antes = tabela;
  alterar(2, { unit_price: 77, updated_at: "2026-12-29T12:00:00Z" });
  tabela.push(produto(700, "C", { updated_at: "2026-12-29T12:00:00Z" }));
  invalidarCacheCatalogo();
  assert.equal(acharTodos(await carregarTodosProdutos(), 2)[0]!.unit_price, 77);
  tabela = antes;
  remover(700);
  invalidarCacheCatalogo();
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["eq.C"]);
  assert.deepEqual(depois, original);
});

test("muitas mudanças: uma carga completa em vez de recarregar por categoria", async () => {
  await carregarTodosProdutos();
  for (const n of [0, 1, 2]) alterar(n, { cost: 7 });
  invalidarCacheCatalogo();
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["tudo"]);
  await assertIgualCargaCompleta(depois);
});

test("gravação de outro computador durante a carga é percebida na conferência seguinte", async () => {
  aoResponder = (pedido) => {
    if (pedido.tipo === "produtos") alterar(3, { unit_price: 33 });
  };
  await carregarTodosProdutos();
  aoResponder = () => undefined;
  passar(60_000);
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["eq.D"], "no pior caso, uma recarga a mais");
  assert.equal(acharTodos(depois, 3)[0]!.unit_price, 33);
});

test("carga que incluiu produtos já desfeitos não passa por atual", async () => {
  const antes = tabela;
  // O resumo sai antes da importação e o banco volta ao mesmo resumo depois.
  aoResponder = (pedido) => {
    if (pedido.tipo === "produtos")
      tabela = [...antes, produto(800, "A"), produto(801, "SO DURANTE A CARGA")];
  };
  assert.equal(acharTodos(await carregarTodosProdutos(), 801).length, 1);
  tabela = antes;
  passar(60_000);
  aoResponder = () => undefined;
  const depois = await carregarTodosProdutos();
  assert.equal(acharTodos(depois, 800).length + acharTodos(depois, 801).length, 0);
  await assertIgualCargaCompleta(depois);
});

test("carga em andamento na hora da gravação não vale como atual", async () => {
  const base = await carregarTodosProdutos();
  const { espera, soltar } = segurar();
  alterar(0, { unit_price: 1 });
  invalidarCacheCatalogo();
  aoResponder = (pedido) => (pedido.tipo === "produtos" ? espera : undefined);
  const emAndamento = carregarTodosProdutos();
  while (!categoriasLidas().includes("eq.A")) await new Promise((r) => setImmediate(r));
  alterar(1, { unit_price: 2 });
  invalidarCacheCatalogo();
  soltar();
  await emAndamento;
  aoResponder = () => undefined;
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.equal(resumos(), 1);
  assert.notEqual(depois, base);
  assert.equal(acharTodos(depois, 1)[0]!.unit_price, 2);
  await assertIgualCargaCompleta(depois);
});

test("troca de conta no meio da carga: a cópia anterior nunca vira a base", async () => {
  const { espera, soltar } = segurar();
  aoResponder = (pedido) => (pedido.tipo === "produtos" ? espera : undefined);
  const daAnterior = carregarTodosProdutos();
  while (!categoriasLidas().length) await new Promise((r) => setImmediate(r));
  assert.equal(definirUsuarioDoCatalogo("outra-conta"), true);
  soltar();
  await daAnterior;
  aoResponder = () => undefined;
  tabela = [produto(900, "A")];
  pedidos = [];
  const daNova = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["tudo"]);
  assert.deepEqual(
    daNova.map((p) => p.id),
    [idDe(900)],
  );
  // A mesma conta não descarta nada; sair descarta mesmo sem mudança nos dados.
  assert.equal(definirUsuarioDoCatalogo("outra-conta"), false);
  assert.equal(await carregarTodosProdutos(), daNova);
  definirUsuarioDoCatalogo(null);
  pedidos = [];
  await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["tudo"]);
});

test("falha no resumo ou na categoria rejeita e a tentativa seguinte usa a mesma base", async () => {
  await carregarTodosProdutos();
  alterar(0, { unit_price: 44 });
  for (const tipo of ["resumo", "produtos"] as const) {
    passar(60_000);
    tipoComFalha = tipo;
    await assert.rejects(carregarTodosProdutos(), { message: `queda em ${tipo}` });
  }
  tipoComFalha = null;
  pedidos = [];
  const depois = await carregarTodosProdutos();
  assert.deepEqual(categoriasLidas(), ["eq.A"]);
  assert.equal(acharTodos(depois, 0)[0]!.unit_price, 44);
});

test("chamadas simultâneas dividem o mesmo pedido", async () => {
  const primeira = await carregarTodosProdutos();
  passar(60_000);
  pedidos = [];
  const listas = await Promise.all(Array.from({ length: 5 }, () => carregarTodosProdutos()));
  assert.ok(listas.every((lista) => lista === primeira));
  assert.equal(pedidos.length, 1);
});

test("nomes dos arquivos vêm do resumo, com Sem categoria primeiro", async () => {
  tabela = ["Zebra", "Água", null, "Bazar", "Água"].map((c, i) => produto(i, c));
  assert.deepEqual(await carregarCategorias(), ["__uncategorized__", "Água", "Bazar", "Zebra"]);
  assert.deepEqual(
    pedidos.map((p) => p.tipo),
    ["resumo"],
  );
  tabela = [produto(1, "Bazar")];
  assert.deepEqual(await carregarCategorias(), ["Bazar"]);
  tabela = [];
  assert.deepEqual(await carregarCategorias(), []);
});
