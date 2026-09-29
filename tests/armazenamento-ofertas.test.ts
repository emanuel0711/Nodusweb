import assert from "node:assert/strict";
import test from "node:test";
import { criarEscopoOfertas, tokenDoUsuario } from "../src/shared/armazenamento-ofertas";

function storage() {
  const dados = new Map<string, string>();
  return {
    getItem: (chave: string) => dados.get(chave) ?? null,
    setItem: (chave: string, valor: string) => {
      dados.set(chave, valor);
    },
    removeItem: (chave: string) => {
      dados.delete(chave);
    },
  };
}
test("contas não compartilham rascunhos, memórias ou exclusões", () => {
  const local = storage();
  const sessao = storage();
  const a = criarEscopoOfertas("a", local, sessao);
  const b = criarEscopoOfertas("b", local, sessao);
  a.local.setItem("nodus:rascunho-ofertas", "A");
  assert.equal(b.local.getItem("nodus:rascunho-ofertas"), null);
  b.local.setItem("nodus:rascunho-ofertas", "B");
  a.local.removeItem("nodus:rascunho-ofertas");
  assert.equal(b.local.getItem("nodus:rascunho-ofertas"), "B");
  a.sessao.setItem("nodus:memoria-eans", "EAN A");
  assert.equal(b.sessao.getItem("nodus:memoria-eans"), null);
  assert.equal(criarEscopoOfertas("b", local, sessao).local.getItem("nodus:rascunho-ofertas"), "B");
});
test("legado sem dono fica preservado sem ser exibido a outra conta", () => {
  const local = storage();
  local.setItem("nodus:memoria-eans", "LEGADO");
  const escopo = criarEscopoOfertas("novo", local, storage());
  assert.equal(escopo.local.getItem("nodus:memoria-eans"), null);
  escopo.local.removeItem("nodus:memoria-eans");
  assert.equal(local.getItem("nodus:memoria-eans"), "LEGADO");
});
test("operação antiga mantém seu escopo mesmo após abrir outra conta", async () => {
  const local = storage();
  const a = criarEscopoOfertas("a", local, storage());
  const b = criarEscopoOfertas("b", local, storage());
  await Promise.resolve();
  a.local.setItem("nodus:memoria-eans", "resposta antiga");
  assert.equal(b.local.getItem("nodus:memoria-eans"), null);
});
test("sincronização rejeita sessão ausente ou de outra conta", () => {
  assert.throws(() => tokenDoUsuario("a", null), /sessão mudou/);
  assert.throws(
    () => tokenDoUsuario("a", { user: { id: "b" }, access_token: "B" }),
    /sessão mudou/,
  );
  assert.equal(tokenDoUsuario("a", { user: { id: "a" }, access_token: "A" }), "A");
});
