/**
 * Regressão com uma planilha real de ofertas (CLUBE DO HORTI 08.12-09.12.xlsx,
 * modelo de cartaz: REFERENCIA = limite, EAN = aviso de vigência) cruzada com
 * um recorte do catálogo real exportado em CSV (ponto e vírgula, Latin-1).
 *
 * O recorte em tests/fixtures/planilhas/catalogo traz só descrição, códigos,
 * unidade, estoque e preço de venda dos produtos parecidos com as ofertas;
 * custo e fornecedor ficaram de fora. Com ele, o cruzamento dá o mesmo
 * resultado que com o catálogo completo (23.241 produtos), exceto o aviso de
 * custo acima do preço, que depende do custo.
 *
 * Linhas cuja regra ainda está em aberto no relatório de QA ficam como `todo`
 * até a decisão; não se fixa aqui um comportamento que pode estar errado.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { categoriaPeloNomeDoArquivo, lerPlanilha } from "../src/modules/planilhas/planilha.ts";
import { linhaParaProdutos, type Produto } from "../src/modules/catalogo/catalogo.ts";
import { processarLinhasOfertas, type Oferta } from "../src/modules/ofertas/processar-ofertas.ts";

const PASTA = new URL("./fixtures/planilhas/", import.meta.url);
const ARQUIVO_OFERTAS = "CLUBE DO HORTI 08.12-09.12.xlsx";

function arquivo(nome: string, url: URL): File {
  return new File([readFileSync(url)], nome);
}

async function lerOfertas() {
  return lerPlanilha(arquivo(ARQUIVO_OFERTAS, new URL(ARQUIVO_OFERTAS, PASTA)), {
    preservarColunaA: true,
  });
}

async function lerCatalogo(): Promise<{ produtos: Produto[]; linhasSemProduto: number }> {
  const pasta = new URL("catalogo/", PASTA);
  const produtos: Produto[] = [];
  let linhasSemProduto = 0;
  for (const nome of readdirSync(pasta).sort()) {
    const linhas = await lerPlanilha(arquivo(nome, new URL(encodeURIComponent(nome), pasta)));
    for (const linha of linhas) {
      const convertidos = linhaParaProdutos(linha, categoriaPeloNomeDoArquivo(nome), "2026-12-08");
      if (!convertidos.length) linhasSemProduto++;
      for (const p of convertidos)
        produtos.push({ ...p, id: `${nome}-${produtos.length}`, image_url: p.image_url ?? "" });
    }
  }
  return { produtos, linhasSemProduto };
}

let cache: Promise<Map<number, Oferta[]>> | null = null;
/** Ofertas por linha da planilha (linha 1 = cabeçalho), cruzadas linha a linha. */
function ofertasPorLinha() {
  cache ??= (async () => {
    const [linhas, { produtos }] = await Promise.all([lerOfertas(), lerCatalogo()]);
    return new Map(linhas.map((linha, i) => [i + 2, processarLinhasOfertas([linha], produtos)]));
  })();
  return cache;
}

test("planilha do Clube do Horti: lê as 38 linhas de produto, sem perder nenhuma", async () => {
  const linhas = await lerOfertas();
  assert.equal(linhas.length, 38);
  assert.deepEqual(Object.keys(linhas[0]!).slice(0, 5), [
    "DESCRICAO",
    "REFERENCIA",
    "EAN",
    "PRECO NORMAL",
    "PRECO PROMOCIONAL",
  ]);
  const ofertas = processarLinhasOfertas(linhas, []);
  // Leite (3 tipos) e Coca 200ml (2 sabores) viram variantes separadas.
  assert.equal(ofertas.length, 41);
  assert.ok(ofertas.every((o) => o.nome && o.preco != null));
});

test("catálogo em CSV Latin-1 com R$ e vírgula decimal importa sem linhas perdidas", async () => {
  const { produtos, linhasSemProduto } = await lerCatalogo();
  assert.equal(linhasSemProduto, 0);
  assert.ok(produtos.length > 2800);
  const alho = produtos.find((p) => p.description === "ALHO KG");
  assert.equal(alho?.internal_code, "802");
  assert.equal(alho?.unit, "KG");
  assert.ok(produtos.some((p) => p.description === "ACUCAR ALTO ALEGRE 1KG REFINADO"));
});

test("aviso de vigência na coluna EAN não vira código de barras", async () => {
  const porLinha = await ofertasPorLinha();
  for (const ofertas of porLinha.values())
    for (const oferta of ofertas) assert.ok(!/OFERTA/i.test(oferta.ean), oferta.nome);
});

/** Linhas já resolvidas: código, limite e unidade esperados. */
const ESPERADO: [linha: number, codigos: string, limite: number | null, unidade: string][] = [
  [2, "840", 5, "Kg"], // BANANA CATURRA KG
  [3, "1380", 10, "Kg"], // MAMÃO FORMOSA KG
  [5, "1083", 10, "Kg"], // LARANJA SUCO KG: "suco" não ativa regra de fardo em item por Kg
  [7, "1458", 5, "Kg"], // MELÃO ESPANHOL KG
  [8, "1663", 5, "Unidade"], // ABACAXI PÉROLA UND
  [9, "742832316316", 4, "Unidade"], // MORANGO BANDEJA 250G, limite em bandejas
  [10, "1335", 5, "Kg"], // MAÇÃ FUGI KG: o catálogo também grafa "FUGI"
  [13, "864", 5, "Kg"], // BATATA DOCE KG
  [14, "7898943152107", 5, "Unidade"], // BANDEJA DE BRÓCOLIS, preço promocional como texto
  [15, "10399", 5, "Unidade"], // REPOLHO VERDE UND
  [16, "1007", 5, "Kg"], // CENOURA KG
  [19, "1533", 5, "Kg"], // PEPINO SALADA KG
  [20, "857", 5, "Kg"], // BATATA BRANCA KG
  [21, "5159", 5, "Kg"], // PEPINO JAPONÊS KG
  [23, "7896534621957", 5, "Unidade"], // OVOS COM 20UN: bandeja não é fardo
  [25, "7896275985318", 3, "Unidade"], // QUEIJO ... MUSSARELA FAT
  [28, "7896049962101", 10, "Unidade"], // ARROZ TOP 1KG: peso da embalagem, vendido por unidade
  [29, "7896508200034", 10, "Unidade"], // AÇUCAR ALTO ALEGRE 1KG REFINADO
  [36, "7896279600538", 20, "Unidade"], // ÓLEO DE SOJA COAMO 900ML
];

for (const [linha, codigos, limite, unidade] of ESPERADO) {
  test(`linha ${linha}: código ${codigos}, limite ${limite} ${unidade}`, async () => {
    const ofertas = (await ofertasPorLinha()).get(linha)!;
    assert.equal(ofertas.length, 1);
    const [oferta] = ofertas;
    assert.equal(oferta!.codigos.join(";"), codigos, oferta!.nome);
    assert.equal(oferta!.limite, limite);
    assert.equal(oferta!.unidade, unidade);
  });
}

test("linha 32: Pepsi 2L com limite em fardos usa 8 por fardo (2L = 8)", async () => {
  const [pepsi] = (await ofertasPorLinha()).get(32)!;
  assert.equal(pepsi!.limite, 40);
  assert.equal(pepsi!.fardo?.unidadesPorFardo, 8);
});

// Regras em aberto no relatório de QA (itens do relatório entre parênteses).
test.todo("linha 6: limite em KG para uva vendida por bandeja (item 1)");
test.todo("linha 22: alho 'a cada 100G' deve achar ALHO KG (item 2)");
test.todo("linha 17: milho sem preço promocional nem limite (itens 3 e 4)");
test.todo("linhas 11, 24, 39: ofertas sem limite (item 4)");
test.todo("linha 27: leite Dalia em 3 tipos, separado ou agrupado (itens 5 e 15)");
test.todo("linha 33: Coca 200ml em 2 sabores com limite em fardos (item 6)");
test.todo("linhas 34-35: fardo de água 500ml (item 7)");
test.todo("linhas 37-38: fardo de cerveja 473ml (itens 8 e 13)");
test.todo("linha 18: erro de digitação ABORINHA (item 9)");
test.todo("linha 26: tamanho 1.150g deve achar 1150G (item 10)");
test.todo("linha 32: kit Guaraná+Pepsi não deve entrar na oferta de Pepsi 2L (item 12)");
test.todo("linha 24: farinha sem marca casa com várias marcas (item 14)");
test.todo("linhas 4, 12, 31, 39: nomes diferentes do catálogo (item 16)");
