import assert from "node:assert/strict";
import test from "node:test";
import {
  linhaParaProdutos,
  prepararItensImportacao,
  serializarItensImportacao,
} from "../src/modules/catalogo/catalogo";

const base = { Descricao: "REFRIGERANTE MARCA 2L", EAN: "7891234567895", Unidade: "UN" };
function payload(linha: Record<string, unknown>) {
  const convertidos = linhaParaProdutos(linha, "BEBIDAS");
  return serializarItensImportacao(prepararItensImportacao(convertidos, []).itens)[0]!;
}
test("coluna Código 2 ausente omite campo para preservar banco", () => {
  assert.equal(Object.hasOwn(payload(base), "additional_eans"), false);
});
test("coluna Código 2 vazia envia array vazio para limpar banco", () => {
  assert.deepEqual(payload({ ...base, "Código 2": "" }).additional_eans, []);
});
test("coluna Código 2 mantém todos os códigos no payload único", () => {
  assert.deepEqual(
    payload({ ...base, "Código 2": "7891234567896;7891234567897" }).additional_eans,
    ["7891234567896", "7891234567897"],
  );
});
