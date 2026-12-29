/**
 * Aba Conflitos (auditoria de 28/12/2026, M11): o banco devolve só os grupos
 * candidatos e a regra exata continua no app. O resultado é o mesmo de
 * agrupar o catálogo inteiro.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { Produto } from "../src/modules/catalogo/catalogo";

let candidatos: Produto[] = [];
let falha = false;
let pedidos: URL[] = [];

async function responder(entrada: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(entrada));
  pedidos.push(url);
  if (falha) return new Response(JSON.stringify({ message: "fora do ar" }), { status: 500 });
  const inicio = Number(url.searchParams.get("offset"));
  const pagina = candidatos.slice(inicio, inicio + Number(url.searchParams.get("limit")));
  return new Response(JSON.stringify(pagina), {
    headers: {
      "content-type": "application/json",
      "content-range": `${inicio}-${inicio + pagina.length - 1}/${candidatos.length}`,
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
const { agruparConflitos, carregarConflitosCatalogo } =
  await import("../src/modules/catalogo/conflitos-catalogo");

const produto = (id: string, description: string, extra: Partial<Produto> = {}): Produto => ({
  id,
  internal_code: null,
  promotion_code: null,
  ean: id,
  description,
  unit: "UN",
  unit_price: 10,
  cost: 5,
  category: "BAZAR",
  image_url: null,
  stock_quantity: 1,
  ...extra,
});
const idsPorGrupo = (grupos: Array<{ produtos: Produto[] }>) =>
  grupos.map((grupo) => grupo.produtos.map(({ id }) => id));

beforeEach(() => {
  candidatos = [];
  falha = false;
  pedidos = [];
});

test("agrupa sem acento, caixa e pontuação, na ordem recebida", () => {
  const grupos = agruparConflitos([
    produto("2", "Café Teste 500g", { unit_price: 12 }),
    produto("9", "COPO"),
    produto("1", "CAFE  TESTE-500G"),
  ]);
  assert.deepEqual(idsPorGrupo(grupos), [["2", "1"]]);
  assert.equal(grupos[0]!.chave, "BAZAR\u0000cafe teste 500g");
  assert.equal(grupos[0]!.description, "Café Teste 500g");
  assert.equal(grupos[0]!.category, "BAZAR");
});

test("cada campo comparado forma conflito; os outros não", () => {
  for (const diferenca of [
    { internal_code: "7" },
    { unit: "CX" },
    { unit_price: null },
    { cost: 6 },
    { stock_quantity: 0 },
  ] satisfies Partial<Produto>[])
    assert.equal(
      agruparConflitos([produto("1", "VELA"), produto("2", "VELA", diferenca)]).length,
      1,
      JSON.stringify(diferenca),
    );
  assert.deepEqual(
    agruparConflitos([
      produto("1", "VELA"),
      produto("2", "VELA", { image_url: "https://x.test/a" }),
    ]),
    [],
  );
});

test("categorias diferentes não se misturam e a nula forma grupo", () => {
  const grupos = agruparConflitos([
    produto("1", "VELA", { unit_price: 1 }),
    produto("2", "VELA", { category: null, cost: 1 }),
    produto("3", "VELA", { category: null, cost: 2 }),
  ]);
  assert.deepEqual(idsPorGrupo(grupos), [["2", "3"]]);
  assert.equal(grupos[0]!.category, null);
});

test("usa a função do banco e descarta o que ela juntou a mais", async () => {
  const catalogo = [
    produto("5", "BALDE 5 L", { unit_price: 2 }),
    produto("4", "BALDE 5L", { unit_price: 1 }),
    produto("1", "CAFE", { unit_price: 1 }),
    produto("2", "CAFÉ", { unit_price: 2 }),
    produto("8", "UNICO"),
  ];
  candidatos = catalogo.slice(0, 4);
  const grupos = await carregarConflitosCatalogo();
  assert.deepEqual(idsPorGrupo(grupos), [["1", "2"]]);
  assert.deepEqual(grupos, agruparConflitos(catalogo));
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0]!.pathname, "/rest/v1/rpc/conflitos_catalogo");
  assert.equal(pedidos[0]!.searchParams.get("order"), "description.asc,id.asc");
});

test("mais de uma página de candidatos volta inteira", async () => {
  candidatos = Array.from({ length: 2_400 }, (_, i) =>
    produto(String(i), `ITEM ${Math.floor(i / 2)}`, { cost: i }),
  );
  assert.equal((await carregarConflitosCatalogo()).length, 1_200);
  assert.equal(pedidos.length, 3);
});

test("sem conflitos devolve vazio e a falha chega à tela", async () => {
  assert.deepEqual(await carregarConflitosCatalogo(), []);
  falha = true;
  await assert.rejects(carregarConflitosCatalogo(), { message: "fora do ar" });
});
