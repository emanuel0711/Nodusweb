import test from "node:test";
import assert from "node:assert/strict";
import { criarClienteOperacao } from "../src/integrations/supabase/cliente-operacao";

test("clientes de operações mantêm tokens separados e cancelamento impede requisições tardias", async () => {
  const original = globalThis.fetch;
  const tokens: Array<string | null> = [];
  globalThis.fetch = async (_url, init) => {
    tokens.push(new Headers(init?.headers).get("authorization"));
    return new Response("[]", { headers: { "Content-Type": "application/json" } });
  };
  try {
    const a = new AbortController(),
      b = new AbortController();
    const ca = criarClienteOperacao(
      "https://example.supabase.co",
      "public-test",
      "conta-a",
      a.signal,
    );
    const cb = criarClienteOperacao(
      "https://example.supabase.co",
      "public-test",
      "conta-b",
      b.signal,
    );
    await ca.from("products").select("id");
    await cb.from("products").select("id");
    await ca.from("products").select("id");
    assert.deepEqual(tokens, ["Bearer conta-a", "Bearer conta-b", "Bearer conta-a"]);
    a.abort();
    const resposta = await ca.from("products").update({ description: "não enviar" }).eq("id", "a");
    assert.ok(resposta.error);
    assert.equal(tokens.length, 3);
  } finally {
    globalThis.fetch = original;
  }
});

test("RPC mutável não é reenviada automaticamente após erro de rede", async () => {
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas++;
    throw new TypeError("network");
  };
  try {
    const cliente = criarClienteOperacao(
      "https://example.supabase.co",
      "public-test",
      "a",
      new AbortController().signal,
    );
    const resposta = await cliente.rpc("import_catalog", {
      p_file_name: "x.csv",
      p_category: "TESTE",
      p_products: [],
    });
    assert.ok(resposta.error);
    assert.equal(chamadas, 1);
  } finally {
    globalThis.fetch = original;
  }
});
