/**
 * Nome editável na aba Ofertas: o nome digitado aparece na tabela e vai para o
 * arquivo do Clube, mas o cruzamento com o catálogo, fardos, unidade, limite e
 * revisões continuam usando o nome da planilha.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import {
  alterarAgrupamentoOfertas,
  aplicarFardoManual,
  nomeExibido,
  ofertaParaExportar,
  processarLinhasOfertas,
  renomearOferta,
  TAMANHO_MAXIMO_NOME,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { gerarPlanilhaDoClube } from "../src/modules/planilhas/planilha.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, ean: string): Produto {
  return {
    id: ean,
    description,
    ean,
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
  produto("REFRIG COCA COLA 200ML", "78908901"),
  produto("REFRIG COCA COLA 200ML ZERO PET F LISO", "7894900702217"),
  produto("REFRIG PEPSI 2L PET", "7892840800000"),
];

function oferta(nome: string, limite = "LIMITE DE 05 FARDOS POR CPF"): Oferta {
  const [primeira] = processarLinhasOfertas(
    [{ PRODUTO: nome, OFERTA: 7.99, CLUBE: 6.99, LIMITE: limite }],
    catalogo,
  );
  return primeira!;
}

test("renomear grava o nome editado e não mexe em códigos, preço, limite, fardo nem revisão", () => {
  const original = oferta("REFRIGERANTE PEPSI 2L");
  const renomeada = renomearOferta(original, "  Pepsi   2 litros  ")!;
  assert.equal(renomeada.nomeManual, "Pepsi 2 litros");
  assert.equal(renomeada.nome, "REFRIGERANTE PEPSI 2L");
  assert.equal(nomeExibido(renomeada), "Pepsi 2 litros");
  const { nomeManual: _nomeManual, ...resto } = renomeada;
  assert.deepEqual(resto, original);
  assert.equal(renomeada.limite, 40);
  assert.equal(renomeada.fardo?.unidadesPorFardo, 8);
});

test("nome vazio ou só com espaços é recusado", () => {
  const original = oferta("REFRIGERANTE PEPSI 2L");
  assert.equal(renomearOferta(original, ""), null);
  assert.equal(renomearOferta(original, "   \n "), null);
});

test("voltar ao nome da planilha remove o nome editado; nomes longos são cortados", () => {
  const original = oferta("REFRIGERANTE PEPSI 2L");
  const renomeada = renomearOferta(original, "Pepsi 2 litros")!;
  const restaurada = renomearOferta(renomeada, "REFRIGERANTE PEPSI 2L")!;
  assert.equal(restaurada.nomeManual, undefined);
  assert.deepEqual(restaurada, original);
  assert.equal(renomearOferta(original, "x".repeat(400))!.nomeManual!.length, TAMANHO_MAXIMO_NOME);
});

test("escolher o fardo manualmente mantém o nome editado e o cruzamento pelo nome da planilha", () => {
  const renomeada = renomearOferta(oferta("REFRIGERANTE PEPSI 2L"), "Pepsi 2 litros")!;
  const comFardo = aplicarFardoManual(renomeada, { modo: "avulso", unidades: 6 }, catalogo);
  assert.equal(comFardo.nomeManual, "Pepsi 2 litros");
  assert.equal(comFardo.nome, "REFRIGERANTE PEPSI 2L");
  assert.deepEqual(comFardo.codigos, ["7892840800000"]);
  assert.equal(comFardo.limite, 30);
});

test("reagrupar em uma oferta mantém o nome editado; separar volta ao nome de cada produto", () => {
  const separadas = processarLinhasOfertas(
    [
      {
        PRODUTO: "REFRIG COCA COLA 200ML TRAD E ZERO",
        OFERTA: 2.19,
        CLUBE: 1.99,
        LIMITE: "5 FARDOS",
      },
    ],
    catalogo,
  );
  assert.equal(separadas.length, 2);
  const renomeada = renomearOferta(separadas[0]!, "Coca 200ml")!;
  const lista = [renomeada, separadas[1]!];

  const agrupada = alterarAgrupamentoOfertas(lista, renomeada, "grouped", catalogo);
  assert.equal(agrupada.novas.length, 1);
  assert.equal(agrupada.novas[0]!.nomeManual, "Coca 200ml");
  assert.equal(agrupada.novas[0]!.codigos.length, 2);

  const unica = renomearOferta(agrupada.novas[0]!, "Coca-Cola 200ml tradicional e zero")!;
  const deNovoSeparadas = alterarAgrupamentoOfertas([unica], unica, "split", catalogo);
  assert.equal(deNovoSeparadas.novas.length, 2);
  assert.ok(deNovoSeparadas.novas.every((o) => o.nomeManual === undefined));
});

test("o nome editado sobrevive ao rascunho (JSON) e é o nome exportado para o Clube", () => {
  const renomeada = renomearOferta(oferta("REFRIGERANTE PEPSI 2L"), "Pepsi 2 litros")!;
  const reaberta = JSON.parse(JSON.stringify(renomeada)) as Oferta;
  assert.equal(nomeExibido(reaberta), "Pepsi 2 litros");

  const linha = ofertaParaExportar(reaberta);
  assert.equal(linha.name, "Pepsi 2 litros");
  assert.equal(linha.code, "7892840800000");
  assert.equal(linha.limit, 40);

  const arquivo = gerarPlanilhaDoClube([linha], {
    carrossel: "Ofertas",
    ativarEm: "2026-12-08",
    inativarEm: "2026-12-15",
  });
  const aba = XLSX.read(arquivo, { type: "array" });
  const [exportada] = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    aba.Sheets[aba.SheetNames[0]!]!,
  );
  assert.equal(exportada!["Nome"], "Pepsi 2 litros");
});

test("sem edição, o nome exportado é o da planilha", () => {
  assert.equal(ofertaParaExportar(oferta("REFRIGERANTE PEPSI 2L")).name, "REFRIGERANTE PEPSI 2L");
});
