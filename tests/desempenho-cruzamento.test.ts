/**
 * Desempenho do cruzamento de ofertas com o catálogo (auditoria de 10/12/2026).
 *
 * O cruzamento usa índices e caches para não varrer e renormalizar as ~24 mil
 * entradas do catálogo a cada linha da planilha. Estes testes garantem que a
 * otimização não muda nenhum resultado:
 * - a planilha real CLUBE DO HORTI dá exatamente os mesmos códigos, notas,
 *   motivos de revisão e candidatos de antes (fixture gerada no main e3e213e);
 * - os caches não devolvem valores de outro produto, de outro modo (Kg ou
 *   unidade) nem de outro catálogo;
 * - um catálogo grande não volta a ser varrido inteiro a cada linha (conta
 *   leituras, sem depender do tempo da máquina).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { categoriaPeloNomeDoArquivo, lerPlanilha } from "../src/modules/planilhas/planilha.ts";
import {
  expandirCodigosDoProduto,
  linhaParaProdutos,
  type Produto,
} from "../src/modules/catalogo/catalogo.ts";
import { codigoProduto, selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import {
  processarLinhasOfertas,
  validarCodigosNoCatalogo,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";

const PASTA = new URL("./fixtures/planilhas/", import.meta.url);
const ARQUIVO_OFERTAS = "CLUBE DO HORTI 08.12-09.12.xlsx";

async function catalogoDaFixture(): Promise<Produto[]> {
  const pasta = new URL("catalogo/", PASTA);
  const produtos: Produto[] = [];
  for (const nome of readdirSync(pasta).sort()) {
    const arquivo = new File([readFileSync(new URL(encodeURIComponent(nome), pasta))], nome);
    for (const linha of await lerPlanilha(arquivo))
      for (const p of linhaParaProdutos(linha, categoriaPeloNomeDoArquivo(nome), "2026-12-08"))
        produtos.push(
          ...expandirCodigosDoProduto({
            ...p,
            id: `${nome}-${produtos.length}`,
            image_url: p.image_url ?? "",
          } as Produto),
        );
  }
  return produtos;
}

function produto(description: string, codigo: string, porKg = false): Produto {
  return {
    id: codigo,
    description,
    ean: porKg ? null : codigo,
    internal_code: porKg ? codigo : null,
    promotion_code: null,
    unit: porKg ? "KG" : "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: 10,
  };
}

/** Catálogo sintético grande o bastante para usar os índices (>= 300 itens). */
function catalogoGrande(quantidade: number): Produto[] {
  const marcas = ["ALFA", "BETA", "GAMA", "DELTA", "OMEGA", "SIGMA", "KAPPA", "ZETA"];
  const tipos = ["BISCOITO", "SUCO", "SABAO", "MACARRAO", "ARROZ", "CAFE", "LEITE", "OLEO"];
  return Array.from({ length: quantidade }, (_, i) =>
    produto(
      `${tipos[i % tipos.length]} ${marcas[(i >> 3) % marcas.length]} ${100 + (i % 900)}G SABOR${i}`,
      String(7890000000000 + i),
    ),
  );
}

function resumo(ofertas: Oferta[]) {
  return ofertas.map((o) => ({
    nome: o.nome,
    codigos: o.codigos,
    nota: o.nota,
    motivoRevisao: o.motivoRevisao ?? null,
    candidatos: Object.keys(o.decisoesPorCodigo ?? {}).sort(),
  }));
}

test("planilha real do Clube do Horti: mesmo resultado de antes da otimização", async () => {
  const catalogo = await catalogoDaFixture();
  const linhas = await lerPlanilha(
    new File([readFileSync(new URL(ARQUIVO_OFERTAS, PASTA))], ARQUIVO_OFERTAS),
    { preservarColunaA: true },
  );
  const esperado = JSON.parse(
    readFileSync(new URL("horti-cruzamento-esperado.json", PASTA), "utf8"),
  ) as unknown;
  assert.deepEqual(resumo(processarLinhasOfertas(linhas, catalogo)), esperado);
});

test("descrição idêntica à do catálogo continua achando o item num catálogo grande", () => {
  const catalogo = [...catalogoGrande(400), produto("Café Pilão 500g Tradicional", "999")];
  assert.deepEqual(
    selecionarCodigosOferta("CAFE PILAO 500G TRADICIONAL", catalogo, false).codigos,
    ["999"],
  );
});

test("código do produto em cache separa Kg e unidade do mesmo cadastro", () => {
  const item = produto("MAMAO FORMOSA KG", "1380", true);
  assert.equal(codigoProduto(item, true), "1380");
  assert.equal(codigoProduto(item, false), "");
  assert.equal(codigoProduto(item, true), "1380");
  const outro = produto("MAMAO FORMOSA KG", "1381", true);
  assert.equal(codigoProduto(outro, true), "1381");
});

test("conferência de códigos usa o catálogo atual, nunca o de uma carga anterior", () => {
  const antigo = [
    produto("SUCO ALFA 1L", "7890000000001"),
    produto("SUCO BETA 1L", "7890000000002"),
  ];
  const oferta = { codigos: ["7890000000002"], porQuilo: false } as Oferta;
  assert.equal(validarCodigosNoCatalogo(oferta, antigo), true);
  const novo = antigo.slice(0, 1);
  assert.equal(validarCodigosNoCatalogo(oferta, novo), false);
  assert.equal(validarCodigosNoCatalogo({ ...oferta, porQuilo: true } as Oferta, antigo), false);
});

test("catálogo de 20 mil itens: cruzar 20 linhas lê menos que uma passada por linha", () => {
  // Conta leituras de `description` em vez de medir tempo: o resultado não
  // depende da máquina do CI. Antes da otimização eram ~1,86 milhão de
  // leituras (mais de 4 passadas pelo catálogo por linha); hoje, ~235 mil.
  let leituras = 0;
  const tipos = ["BISCOITO", "SUCO", "SABAO", "MACARRAO", "ARROZ", "CAFE", "LEITE", "OLEO"];
  const catalogo = Array.from({ length: 20_000 }, (_, i) => {
    const item = produto("", String(7890000000000 + i));
    const descricao = `${tipos[i % 8]} MARCA${Math.floor(i / 8)} ${100 + (i % 9) * 50}G`;
    Object.defineProperty(item, "description", {
      enumerable: true,
      get: () => {
        leituras++;
        return descricao;
      },
    });
    return item;
  });
  const linhas = Array.from({ length: 20 }, (_, i) => ({
    PRODUTO: `${tipos[i % 8]} MARCA${i * 37} ${100 + (i % 9) * 50}G`,
    OFERTA: "R$ 5,99",
    CLUBE: "R$ 4,99",
  }));
  processarLinhasOfertas(linhas.slice(0, 1), catalogo); // monta os índices
  leituras = 0;
  const ofertas = processarLinhasOfertas(linhas, catalogo);
  assert.equal(ofertas.filter((oferta) => oferta.codigos.length).length, 5);
  assert.ok(
    leituras < linhas.length * catalogo.length,
    `${leituras} leituras para ${linhas.length} linhas`,
  );
});
