import test from "node:test";
import assert from "node:assert/strict";
import { iniciarAceiteOAuth, concluirAceiteOAuth } from "../src/shared/aceite-oauth";
function storage() {
  const dados = new Map<string, string>();
  return {
    getItem: (key: string) => dados.get(key) ?? null,
    setItem: (key: string, value: string) => {
      dados.set(key, value);
    },
    removeItem: (key: string) => {
      dados.delete(key);
    },
  };
}
test("aceite global legado não autoriza outra conta ou fluxo", async () => {
  const s = storage();
  s.setItem("nodus:legal-accepted:2026-09-04", "accepted");
  assert.equal(
    await concluirAceiteOAuth(s, "", async () => {
      assert.fail();
    }),
    false,
  );
});
test("aceite precisa de nonce correspondente, não pode estar expirado nem ter erro OAuth", async () => {
  const s = storage();
  iniciarAceiteOAuth(s, "fluxo-a", 1000);
  for (const [query, now] of [
    ["?aceite=outro", 1001],
    ["?aceite=fluxo-a", 999999],
    ["?aceite=fluxo-a&error=access_denied", 1001],
  ] as const) {
    assert.equal(
      await concluirAceiteOAuth(
        s,
        query,
        async () => {
          assert.fail();
        },
        now,
      ),
      false,
    );
  }
});
test("aceite bem-sucedido é consumido uma vez", async () => {
  const s = storage();
  iniciarAceiteOAuth(s, "fluxo-a", 1000);
  let registros = 0;
  const registrar = async () => {
    registros++;
  };
  assert.equal(await concluirAceiteOAuth(s, "?aceite=fluxo-a", registrar, 1001), true);
  assert.equal(await concluirAceiteOAuth(s, "?aceite=fluxo-a", registrar, 1002), false);
  assert.equal(registros, 1);
});
test("falha de rede preserva o aceite para uma tentativa posterior", async () => {
  const s = storage();
  iniciarAceiteOAuth(s, "fluxo-a", 1000);
  await assert.rejects(
    concluirAceiteOAuth(
      s,
      "?aceite=fluxo-a",
      async () => {
        throw new Error("offline");
      },
      1001,
    ),
  );
  assert.equal(await concluirAceiteOAuth(s, "?aceite=fluxo-a", async () => {}, 1002), true);
});
