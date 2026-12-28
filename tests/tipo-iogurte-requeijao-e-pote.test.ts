/**
 * Oferta que começa por IOGURTE ou REQUEIJÃO só aceita cadastro desse tipo, e
 * "PT" = "POTE" vale só nas sugestões desmarcadas (decisão do emanuel,
 * 2026-12-28).
 *
 * Descrições reais do catálogo; códigos e estoque fictícios (repo público).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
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

const itens = [
  produto("IOGURTE FRIMESA 450G ABACAXI C/ COCO POTE", "1"),
  produto("IOGURTE FRIMESA 450G MORANGO POTE", "2"),
  produto("IOGURTE FRIMESA 450G PESSEGO PT", "3"),
  produto("BANHA FRIMESA 450G POTE", "4"),
  produto("REQUEIJAO VIGOR 200G CREMOSO TRADICIONAL", "5"),
  produto("FONDUE VIGOR 400G QUEIJO", "6"),
  produto("MANTEIGA ELEGE 200G C/SAL PT", "7"),
  produto("MANTEIGA ELEGE 200G C/SAL BARRA", "8"),
  produto("BISC MARCA 100G IOGURTE", "9"),
];
// A partir de 300 itens a busca usa o índice: as regras valem nos dois caminhos.
const catalogos = {
  "sem índice": itens,
  "com índice": [
    ...itens,
    ...Array.from({ length: 300 }, (_, i) => produto(`PRODUTO GENERICO ${i}`, `9${i + 1000}`)),
  ],
};

for (const [caminho, catalogo] of Object.entries(catalogos)) {
  const selecionar = (oferta: string) => {
    const r = selecionarCodigosOferta(oferta, catalogo, false);
    return {
      marcados: [...r.codigos].sort(),
      visiveis: (r.candidatos ?? r.produtos).map((p) => p.ean).sort(),
      decisoes: r.decisoesPorCodigo ?? {},
    };
  };

  test(`${caminho}: FRUTAS POTE sugere o pêssego PT desmarcado, sem a banha`, () => {
    const r = selecionar("IOGURTE FRIMESA 450G FRUTAS POTE");
    assert.deepEqual(r.marcados, []);
    assert.deepEqual(r.visiveis, ["1", "2", "3"]);
    assert.equal(r.decisoes["3"]?.status, "descartado");
  });

  test(`${caminho}: SABORES POTE não marca a banha nem o PT`, () => {
    const r = selecionar("IOGURTE FRIMESA 450G SABORES POTE");
    assert.deepEqual(r.marcados, ["1", "2"]);
    assert.deepEqual(r.visiveis, ["1", "2", "3"]);
    assert.equal(r.decisoes["3"]?.status, "descartado");
  });

  test(`${caminho}: PT na oferta também sugere o POTE, sem marcar`, () => {
    const r = selecionar("IOGURTE FRIMESA 450G MORANGO PT");
    assert.deepEqual(r.marcados, []);
    assert.deepEqual(r.visiveis, ["1", "2", "3"]);
  });

  test(`${caminho}: REQUEIJÃO VIGOR 400G não traz o fondue`, () => {
    for (const nome of ["REQUEIJÃO VIGOR 400G TRADIC", "REQUEIJAO VIGOR 400G SABORES"]) {
      const r = selecionar(nome);
      assert.deepEqual(r.marcados, []);
      assert.ok(!r.visiveis.includes("6"), nome);
    }
  });

  test(`${caminho}: iogurte como sabor e manteiga em barra seguem como antes`, () => {
    assert.deepEqual(selecionar("BISC MARCA 100G IOGURTE").marcados, ["9"]);
    assert.deepEqual(selecionar("MANTEIGA ELEGE 200G TABLETE COM SAL").marcados, ["8"]);
  });
}
