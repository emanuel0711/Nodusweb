import assert from "node:assert/strict";
import test from "node:test";
import { createSupabaseFetch } from "../src/integrations/supabase/fetch";

test("fetch comum preserva token de usuário e combina cabeçalhos sem mutar Request", async () => {
  const original = globalThis.fetch;
  let recebidos = new Headers();
  globalThis.fetch = async (_input, init) => {
    recebidos = new Headers(init?.headers);
    return new Response("{}");
  };
  try {
    const request = new Request("https://example.test", {
      headers: { Authorization: "Bearer usuario", "X-Base": "base" },
    });
    await createSupabaseFetch("sb_publishable_teste")(request, { headers: { "X-Extra": "extra" } });
    assert.equal(recebidos.get("authorization"), "Bearer usuario");
    assert.equal(recebidos.get("apikey"), "sb_publishable_teste");
    assert.equal(recebidos.get("x-base"), "base");
    assert.equal(recebidos.get("x-extra"), "extra");
    assert.equal(request.headers.get("apikey"), null);
  } finally {
    globalThis.fetch = original;
  }
});
test("chave moderna não vira Bearer, enquanto chave JWT legada é preservada", async () => {
  const original = globalThis.fetch;
  const headers: Headers[] = [];
  globalThis.fetch = async (_input, init) => {
    headers.push(new Headers(init?.headers));
    return new Response("{}");
  };
  try {
    for (const key of ["sb_publishable_teste", "sb_secret_teste", "legacy.jwt.key"])
      await createSupabaseFetch(key)("https://example.test", {
        headers: { Authorization: `Bearer ${key}` },
      });
    assert.equal(headers[0]!.get("authorization"), null);
    assert.equal(headers[1]!.get("authorization"), null);
    assert.equal(headers[2]!.get("authorization"), "Bearer legacy.jwt.key");
  } finally {
    globalThis.fetch = original;
  }
});
