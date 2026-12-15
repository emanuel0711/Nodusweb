/**
 * Aba Reativação com planilhas reais: SEXTA E SÁBADO 20.11-21.11 contra as
 * seis campanhas do Clube de 10.12 a 13.12 (frios, bebidas, arroz/óleo,
 * erva/doce/pet, loja, carne). As datas não são do mesmo fim de semana, mas
 * vários itens da sexta estão nas campanhas, como no uso real.
 *
 * As planilhas passam pelo mesmo caminho da tela (`lerArquivoCampanha`) e a
 * fixture guarda só DESCRICAO, REFERENCIA, EAN e os dois preços.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { separarVariantesOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import { gerarPlanilhaDoClube } from "../src/modules/planilhas/planilha.ts";
import {
  MOTIVO_LAYOUT_NAO_RECONHECIDO,
  MOTIVO_SEM_PRODUTOS,
  lerArquivoCampanha,
  registrosDoLote,
} from "../src/modules/reactivation/ler-campanhas.ts";
import {
  DECISOES_VAZIAS,
  contarStatus,
  montarReativacao,
} from "../src/modules/reactivation/montar-reativacao.ts";
import {
  gerarRelatorioReativacao,
  limiteDaCampanha,
  linhaExportavel,
  linhaParaExportar,
  motivoBloqueioReativacao,
} from "../src/modules/reactivation/exportar-reativacao.ts";
import { xlsx } from "./ingestao-apoio.ts";
import { itemSexta } from "./reativacao-apoio.ts";

const PLANILHAS = JSON.parse(
  readFileSync(new URL("./fixtures/reativacao/planilhas-reais.json", import.meta.url), "utf8"),
) as Record<string, unknown[][]>;
const SEXTA = "SEXTA E SÁBADO 20.11-21.11.xlsx";

async function loteDeCampanhas() {
  const arquivos = [];
  for (const [nome, matriz] of Object.entries(PLANILHAS))
    if (nome !== SEXTA) arquivos.push(await lerArquivoCampanha(xlsx(matriz, nome)));
  return arquivos;
}

/** Itens da sexta como a aba Ofertas os deixa: uma linha por variante listada. */
async function itensDaSexta() {
  const sexta = await lerArquivoCampanha(xlsx(PLANILHAS[SEXTA]!, SEXTA));
  return sexta.registros.flatMap((linha) =>
    separarVariantesOferta(linha.descricao).map((nome) =>
      itemSexta(nome, {
        preco: linha.precoNormal,
        precoClube: linha.precoClube,
        limiteBruto: linha.limiteBruto,
      }),
    ),
  );
}

test("lê as seis campanhas reais pelo caminho da tela, sem ler a coluna EAN", async () => {
  const arquivos = await loteDeCampanhas();
  assert.deepEqual(
    arquivos.map((a) => [a.nomeArquivo, a.situacao, a.registros.length]),
    [
      ["CLUBE FRIOS 10.12-13.12.xlsx", "lido", 15],
      ["CLUBE BEBIDAS 10.12-13.12.xlsx", "lido", 22],
      ["ARROZ, OLEO, ACUCAR E LEITE 10.12-13.12.xlsx", "lido", 4],
      ["ERVA, DOCE E PET 10.12-13.12.xlsx", "lido", 5],
      ["CLUBE LOJA 10.12-13.12.xlsx", "lido", 27],
      ["CLUBE CARNE 10.12-12.12.xlsx", "lido", 11],
    ],
  );
  const heineken = registrosDoLote(arquivos).find((r) =>
    r.descricao.startsWith("CERVEJA HEINEKEN 473ML"),
  );
  assert.deepEqual(heineken && [heineken.precoNormal, heineken.precoClube, heineken.limiteBruto], [
    5.79,
    5.19,
    "LIMITE 10 FARDO POR CPF",
  ]);
  assert.ok(registrosDoLote(arquivos).every((r) => !/OFERTA DISPONIVEL/.test(r.descricao)));
});

test("cada item da sexta real termina com um status explícito", async () => {
  const registros = registrosDoLote(await loteDeCampanhas());
  const linhas = montarReativacao(await itensDaSexta(), registros, DECISOES_VAZIAS);
  const resumo = linhas.map((l) => [l.item.nome.trim(), l.status, l.registro?.precoClube ?? null]);
  assert.deepEqual(resumo, [
    ["PALETA SUINA COM PELE RESF KG", "pronto", 9.99],
    ["PERNIL SUINO COM PELE RESF KG", "pronto", 11.99],
    ["COSTELA SUINO COM PELE RESF KG", "pronto", 21.99],
    ["CARRE SUINO COM PELE RESF KG", "pronto", 13.99],
    ["LEITE DALIA 1L integral", "pronto", 3.99],
    ["LEITE DALIA 1L semidesnatado", "pronto", 3.99],
    ["LEITE DALIA 1L desnatado", "pronto", 3.99],
    ["ÓLEO DE SOJA COAMO 900ML", "pronto", 7.29],
    ["ARROZ NAMORADO 5KG PARBO", "so_sexta", null],
    ["ARROZ NAMORADO 5KG BRANCO", "so_sexta", null],
    ["ÁGUA VALLE DO CAÍ 500ML COM GÁS", "pronto", 0.79],
    ["ÁGUA VALLE DO CAÍ 500ML SEM GÁS", "pronto", 0.69],
    ["ENERGÉTICO MONSTER 473ML", "pronto", 8.29],
    ["REFRIGERANTE PEPSI 2L tradicional", "so_sexta", null],
    ["REFRIGERANTE PEPSI 2L zero", "so_sexta", null],
    ["REFRIGERANTE CHARRUA 3L GUARANÁ", "pronto", 7.99],
    ["CERVEJA HEINEKEN 473ML", "pronto", 5.19],
    ["CERVEJA SCHIN 473ML", "pronto", 3.09],
    ["SALSICHA NOBRE 3KG", "pronto", 19.99],
    ["BATATA CONG UAI 2KG", "so_sexta", null],
    ["PAPEL HIGIEN DUETTO 20M 12RL FL DP NEUTRO LMPM", "so_sexta", null],
    ["BANDEJA DE OVOS COM 20 UNDS", "so_sexta", null],
    ["NATA TIROL 300G", "so_sexta", null],
  ]);
  assert.deepEqual(contarStatus(linhas), {
    pronto: 15,
    ambiguo: 0,
    preco_invalido: 0,
    sem_codigo: 0,
    so_sexta: 8,
  });
});

test("exporta só as linhas prontas, com preços e limite da campanha e códigos da sexta", async () => {
  const registros = registrosDoLote(await loteDeCampanhas());
  const linhas = montarReativacao(await itensDaSexta(), registros, DECISOES_VAZIAS);
  const heineken = linhas.find((l) => l.item.nome === "CERVEJA HEINEKEN 473ML")!;
  // "LIMITE 10 FARDO POR CPF" vira unidades pela regra de fardos de Ofertas (latão = 12).
  assert.equal(limiteDaCampanha(heineken), 120);
  const exportada = linhaParaExportar(heineken);
  assert.deepEqual(
    [exportada.price, exportada.promotionalPrice, exportada.limit, exportada.code],
    [5.79, 5.19, 120, heineken.item.codigos[0]],
  );
  const campos = {
    carrossel: "Ofertas",
    ativarEm: "2026-11-22T00:00",
    inativarEm: "2026-11-23T23:59",
  };
  assert.equal(motivoBloqueioReativacao(linhas, campos), null);
  const exportaveis = linhas.filter(linhaExportavel);
  assert.equal(exportaveis.length, 15);
  assert.throws(() => linhaParaExportar(linhas.find((l) => l.status === "so_sexta")!));

  const arquivo = XLSX.read(gerarPlanilhaDoClube(exportaveis.map(linhaParaExportar), campos));
  const linhasClube = XLSX.utils.sheet_to_json<Record<string, unknown>>(arquivo.Sheets.Descontos!);
  assert.equal(linhasClube.length, 15);
  assert.ok(linhasClube.every((linha) => Number(linha["Preço promocional"]) > 0));

  const relatorio = XLSX.read(gerarRelatorioReativacao(linhas));
  const linhasRelatorio = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    relatorio.Sheets["Reativação"]!,
  );
  assert.equal(linhasRelatorio.length, linhas.length);
  assert.equal(linhasRelatorio.filter((l) => l.Status === "Só sexta").length, 8);
});

test("exportação bloqueada sem itens prontos, sem campos ou com período inválido", async () => {
  const campos = {
    carrossel: "Ofertas",
    ativarEm: "2026-11-22T00:00",
    inativarEm: "2026-11-23T23:59",
  };
  assert.match(motivoBloqueioReativacao([], campos)!, /Nenhum item pronto/);
  const registros = registrosDoLote(await loteDeCampanhas());
  const linhas = montarReativacao(await itensDaSexta(), registros, DECISOES_VAZIAS);
  assert.match(motivoBloqueioReativacao(linhas, { ...campos, carrossel: " " })!, /Preencha/);
  assert.ok(motivoBloqueioReativacao(linhas, { ...campos, inativarEm: "2026-11-21T00:00" }));
});

test("arquivo vazio ou com colunas irreconhecíveis fica não lido, com o motivo", async () => {
  const vazio = await lerArquivoCampanha(
    xlsx([["DESCRICAO", "PRECO NORMAL", "PRECO PROMOCIONAL"]], "VAZIO.xlsx"),
  );
  assert.deepEqual([vazio.situacao, vazio.motivo], ["nao_lido", MOTIVO_SEM_PRODUTOS]);
  const estranho = await lerArquivoCampanha(
    xlsx(
      [
        ["A", "B", "C"],
        ["7", "12", "abc"],
        ["8", "13", "def"],
      ],
      "ESTRANHO.xlsx",
    ),
  );
  assert.deepEqual(
    [estranho.situacao, estranho.motivo],
    ["nao_lido", MOTIVO_LAYOUT_NAO_RECONHECIDO],
  );
});

test("layout diferente reconhecido pela ingestão de Ofertas é lido igual", async () => {
  const arquivo = await lerArquivoCampanha(
    xlsx(
      [
        ["Produto", "Coluna X", "Coluna Y"],
        ["ARROZ 5KG", "19,99", "17,99"],
        ["FEIJAO 1KG", "8,99", "7,99"],
      ],
      "DE-POR.xlsx",
    ),
  );
  assert.equal(arquivo.situacao, "lido");
  assert.deepEqual(
    arquivo.registros.map((r) => [r.descricao, r.precoNormal, r.precoClube]),
    [
      ["ARROZ 5KG", 19.99, 17.99],
      ["FEIJAO 1KG", 8.99, 7.99],
    ],
  );
});
