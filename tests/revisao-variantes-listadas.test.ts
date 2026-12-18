/**
 * Ofertas que listam variantes com "E" ("ÁGUA E SAL E MARIA", "COM E SEM SAL")
 * ficam em revisão manual (decisão do emanuel, 2026-12-09) e nunca são
 * separadas automaticamente. A revisão precisa mostrar TODAS as variantes do
 * catálogo citadas na linha, para a escolha manual.
 *
 * Descrições reais do catálogo; códigos e estoque fictícios (repo público).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import { aplicarEscolhaManual, motivosVisiveis } from "../src/modules/ofertas/decisoes-manuais.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, codigo: string): Produto {
  return {
    id: codigo,
    description,
    ean: codigo,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: 10,
  };
}

const catalogo = [
  produto("BISC ORQUIDEA 665G AGUA E SAL", "1"),
  produto("BISC ORQUIDEA 665G MARIA", "2"),
  produto("BISC ORQUIDEA 665G MAIZENA", "3"),
  produto("BISC ORQUIDEA 320G MARIA", "4"),
  produto("BISC ORQUIDEA 400G MARIA CHOCOLATE", "5"),
];

test("ÁGUA E SAL E MARIA mostra as duas variantes para escolha manual, sem marcar nenhuma", () => {
  const r = selecionarCodigosOferta("BISCOITO ORQUIDEA 665G ÁGUA E SAL E MARIA", catalogo, false);
  assert.deepEqual(r.codigos, []);
  assert.deepEqual((r.candidatos ?? []).map((p) => p.ean).sort(), ["1", "2"]);
  assert.match(r.motivo ?? "", /mais de uma variante/);
});

test("cada variante sozinha continua encontrada automaticamente", () => {
  assert.deepEqual(
    selecionarCodigosOferta("BISCOITO ORQUIDEA 665G MARIA", catalogo, false).codigos,
    ["2"],
  );
  assert.deepEqual(
    selecionarCodigosOferta("BISCOITO ORQUIDEA 665G ÁGUA E SAL", catalogo, false).codigos,
    ["1"],
  );
});

test("outras linhas com variantes listadas também mostram cada variante", () => {
  const outros = [
    produto("BISC RECH NESTLE PASSATEMPO 90G PRESTIGIO", "11"),
    produto("BISC RECH NESTLE PASSATEMPO 90G GALAK", "12"),
    produto("BISC RECH NESTLE PASSATEMPO 90G ALPINO", "13"),
    produto("MASSA FRESCA BRESSIANI 400G PASTEL DG", "21"),
    produto("MASSA FRESCA BRESSIANI 400G PASTEL DL", "22"),
    produto("MASSA FRESCA BRESSIANI 400G TALHARIM", "23"),
  ];
  const ver = (oferta: string) => {
    const r = selecionarCodigosOferta(oferta, outros, false);
    assert.deepEqual(r.codigos, []);
    return (r.candidatos ?? []).map((p) => p.ean).sort();
  };
  assert.deepEqual(ver("BISC PASSATEMPO NESTLE 90G PRESTIGIO E GALAK"), ["11", "12"]);
  assert.deepEqual(ver("MASSA PASTEL BRESSIANI 400G DG E DL"), ["21", "22"]);
});

test("sem marca antes da lista, nada muda: COXA E SOBRECOXA", () => {
  const r = selecionarCodigosOferta(
    "COXA E SOBRECOXA CONG KG",
    [produto("COXA E SOBRECOXA CONG KG", "31")],
    true,
  );
  assert.doesNotMatch(r.motivo ?? "", /mais de uma variante/);
});

const pendente = {
  "1": {
    nome: "BISC ORQUIDEA 665G AGUA E SAL",
    status: "descartado" as const,
    motivos: ["correspondência aproximada; aguardando escolha manual", "estoque disponível: 10"],
  },
  "2": {
    nome: "BISC ORQUIDEA 665G MARIA",
    status: "descartado" as const,
    motivos: ["correspondência aproximada; aguardando escolha manual", "estoque disponível: 10"],
  },
};

test("marcar um item só rotula o item escolhido", () => {
  const d = aplicarEscolhaManual(pendente, ["1"]);
  assert.equal(d["1"]!.status, "incluido");
  assert.deepEqual(motivosVisiveis(d["1"]!), [
    "correspondência aproximada",
    "escolhido manualmente",
  ]);
  assert.equal(d["2"]!.status, "descartado");
  assert.deepEqual(motivosVisiveis(d["2"]!), [
    "correspondência aproximada; aguardando escolha manual",
  ]);
});

test("desmarcar volta ao estado pendente, sem 'decisão manual salva'", () => {
  const d = aplicarEscolhaManual(aplicarEscolhaManual(pendente, ["1"]), []);
  assert.deepEqual(motivosVisiveis(d["1"]!), [
    "correspondência aproximada; aguardando escolha manual",
  ]);
});

test("remover um item que o sistema tinha incluído fica registrado", () => {
  const auto = {
    "9": { nome: "X", status: "incluido" as const, motivos: ["identidade exata"] },
  };
  const d = aplicarEscolhaManual(auto, []);
  assert.deepEqual(motivosVisiveis(d["9"]!), ["identidade exata", "removido manualmente"]);
  assert.deepEqual(motivosVisiveis(aplicarEscolhaManual(d, ["9"])["9"]!), ["identidade exata"]);
});

test("rascunhos antigos com 'decisão manual salva' não mostram o rótulo antigo", () => {
  assert.deepEqual(
    motivosVisiveis({ nome: "X", status: "descartado", motivos: ["a", "decisão manual salva"] }),
    ["a"],
  );
});

test("botão do cabeçalho do modal tem texto, não só uma seta", async () => {
  const pagina = await readFile(
    new URL("../src/components/ofertas/DialogRevisaoOferta.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(pagina, /"decisão manual salva"/);
  assert.doesNotMatch(pagina, /size="icon"\s+aria-label=\{selecaoExpandida/);
  assert.match(pagina, /Ver códigos compatíveis/);
  assert.match(pagina, /aplicarEscolhaManual\(/);
  assert.match(pagina, /motivosVisiveis\(/);
});
