/**
 * Aba Reativação num fim de semana real e completo: SEXTA E SÁBADO
 * 11.12-12.12 contra o lote de campanhas do Clube de 10.12 a 13.12 que
 * estava valendo nos mesmos dias (frios, bebidas, arroz/óleo/açúcar/leite,
 * erva/doce/pet, loja, carne).
 *
 * Fixa o resultado de cada item da sexta: o status, o item da campanha e o
 * preço Clube que volta depois do sábado. Uma mudança de regra que altere
 * qualquer linha deste fim de semana precisa aparecer aqui, de propósito.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { gerarPlanilhaDoClube } from "../src/modules/planilhas/planilha.ts";
import { registrosDoLote } from "../src/modules/reactivation/ler-campanhas.ts";
import {
  DECISOES_VAZIAS,
  contarStatus,
  escolherRegistro,
  montarReativacao,
} from "../src/modules/reactivation/montar-reativacao.ts";
import {
  linhaExportavel,
  linhaParaExportar,
  motivoBloqueioReativacao,
} from "../src/modules/reactivation/exportar-reativacao.ts";
import type { LinhaReativacao } from "../src/modules/reactivation/tipos.ts";
import { itensDaSexta, lerFimDeSemanaGravado, loteDeCampanhas } from "./reativacao-apoio.ts";

const FIM_DE_SEMANA = lerFimDeSemanaGravado(
  "fim-de-semana-11-12-dez.json",
  "SEXTA E SÁBADO 11.12-12.12.xlsx",
);

/** Período de exportação válido, só para liberar a geração do arquivo. */
const CAMPOS_EXPORTACAO = {
  carrossel: "Ofertas",
  ativarEm: "2026-12-13T00:00",
  inativarEm: "2026-12-13T23:59",
};

async function linhasDoFimDeSemana(decisoes = DECISOES_VAZIAS) {
  const registros = registrosDoLote(await loteDeCampanhas(FIM_DE_SEMANA));
  const itens = await itensDaSexta(FIM_DE_SEMANA);
  return { itens, registros, linhas: montarReativacao(itens, registros, decisoes) };
}

function acharLinha(linhas: readonly LinhaReativacao[], nome: string): LinhaReativacao {
  const linha = linhas.find((candidata) => candidata.item.nome.trim() === nome);
  assert.ok(linha, `"${nome}" não está entre os itens da sexta`);
  return linha;
}

test("lê o lote completo de 10.12 a 13.12, todos os arquivos com produtos", async () => {
  const arquivos = await loteDeCampanhas(FIM_DE_SEMANA);
  assert.deepEqual(
    arquivos.map((arquivo) => [arquivo.nomeArquivo, arquivo.situacao, arquivo.registros.length]),
    [
      ["CLUBE FRIOS 10.12-13.12.xlsx", "lido", 15],
      ["CLUBE BEBIDAS 10.12-13.12.xlsx", "lido", 22],
      ["ARROZ, OLEO, AUCAR E LEITE 10.12-06.12.xlsx", "lido", 4],
      ["ERVA,DOCE E PET 10.12-13.12.xlsx", "lido", 5],
      ["CLUBE LOJA 10.12-13.12.xlsx", "lido", 27],
      ["CLUBE CARNE 10.12-13.12.xlsx", "lido", 11],
    ],
  );
});

test("cada item da sexta 11.12-12.12 termina com o status e o preço esperados", async () => {
  const { itens, linhas } = await linhasDoFimDeSemana();
  // Nenhum item some: uma linha por item da sexta.
  assert.equal(linhas.length, itens.length);
  const resumo = linhas.map((linha) => [
    linha.item.nome.trim(),
    linha.status,
    linha.registro?.nomeArquivo ?? null,
    linha.registro?.precoClube ?? null,
  ]);
  assert.deepEqual(resumo, [
    ["COXA E SOBRECOXA TRAD KG CONG", "so_sexta", null, null],
    ["LINGUIÇA CHURRASCO LEBON 600G CONG", "so_sexta", null, null],
    ["ÓLEO DE SOJA COAMO 900 ML", "pronto", "ARROZ, OLEO, AUCAR E LEITE 10.12-06.12.xlsx", 7.29],
    ["LEITE DALIA 1L", "ambiguo", null, null],
    ["CONSERVA PRINCESA 1,8KG OVOS CODORNA", "so_sexta", null, null],
    ["LAVA ROUPAS EM PÓ BRILHANTE 800G", "ambiguo", null, null],
    ["CAFÉ MELITTA 500G A VACUO", "so_sexta", null, null],
    ["LEITE CONDENSADO FRIMESA 395G", "so_sexta", null, null],
    ["CAIXA BOMBOM NESTLE 220G ESPECIALIDADES", "pronto", "CLUBE LOJA 10.12-13.12.xlsx", 10.99],
    ["PANETTONE ITALIA MIA 400G GOTAS CHOCOLATE E FRUTAS", "so_sexta", null, null],
    ["QUEIJO MUSSARELA BAKY 300G FAT", "pronto", "CLUBE FRIOS 10.12-13.12.xlsx", 9.99],
    // Marca colada na campanha: "BATATA CONG RAPNEWBRAZ 2KG TRAD".
    ["BATATA CONG NEWBRAZ 2KG", "pronto", "CLUBE FRIOS 10.12-13.12.xlsx", 17.99],
    ["SALSICHA NOBRE 3KG", "pronto", "CLUBE FRIOS 10.12-13.12.xlsx", 19.99],
    ["STEAK DE FRANGO NOBRE 100G", "so_sexta", null, null],
    ["REFRIGERANTE PEPSI 2L TRAD", "so_sexta", null, null],
    ["REFRIGERANTE COCA COLA 2L TRAD", "pronto", "CLUBE BEBIDAS 10.12-13.12.xlsx", 9.49],
    ["ENERGETICO MONSTER 473ML", "pronto", "CLUBE BEBIDAS 10.12-13.12.xlsx", 8.29],
    ["CERVEJA AMSTEL 473ML", "so_sexta", null, null],
    ["CERVEJA HEINEKEN 473ML", "pronto", "CLUBE BEBIDAS 10.12-13.12.xlsx", 5.19],
  ]);
  assert.deepEqual(contarStatus(linhas), {
    pronto: 8,
    ambiguo: 2,
    preco_invalido: 0,
    sem_codigo: 0,
    so_sexta: 9,
  });
  // "Só sexta" nunca recebe um preço inventado.
  for (const linha of linhas.filter((candidata) => candidata.status === "so_sexta"))
    assert.equal(linha.preco, null, linha.item.nome);
});

test("ambíguos do fim de semana explicam o motivo e mostram o candidato", async () => {
  const { linhas } = await linhasDoFimDeSemana();
  // LEITE DALIA 1L sem variante x campanha INTEGRAL, SEMI E DESNATADO.
  const leite = acharLinha(linhas, "LEITE DALIA 1L");
  assert.deepEqual(
    leite.candidatos.map((candidato) => candidato.registro.descricao.trim()),
    ["LEITE DALIA 1L INTE, SEMI E DESN"],
  );
  assert.match(leite.motivos.join(" "), /cobre só parte das variantes/);
  // A campanha nomeia a linha LIMPEZA TOTAL, que a sexta não nomeia.
  const lavaRoupas = acharLinha(linhas, "LAVA ROUPAS EM PÓ BRILHANTE 800G");
  assert.deepEqual(
    lavaRoupas.candidatos.map((candidato) => candidato.registro.descricao.trim()),
    ["LAVA ROUPAS EM PÓ BRILHANTE 800G LIMPEZA TOTAL"],
  );
  assert.match(lavaRoupas.motivos.join(" "), /marca, linha ou sabor/);
});

test("preço Clube da campanha e limite convertido saem no arquivo do Clube", async () => {
  const { linhas } = await linhasDoFimDeSemana();
  assert.equal(motivoBloqueioReativacao(linhas, CAMPOS_EXPORTACAO), null);
  const exportaveis = linhas.filter(linhaExportavel);
  const arquivo = XLSX.read(
    gerarPlanilhaDoClube(exportaveis.map(linhaParaExportar), CAMPOS_EXPORTACAO),
  );
  const linhasClube = XLSX.utils.sheet_to_json<Record<string, unknown>>(arquivo.Sheets.Descontos!);
  assert.deepEqual(
    linhasClube.map((linha) => [
      linha.Nome,
      linha["Preço"],
      linha["Preço promocional"],
      linha["Limite por cliente"],
    ]),
    [
      ["ÓLEO DE SOJA COAMO 900 ML", 7.49, 7.29, 20],
      // A linha da campanha não traz limite: vale o da campanha (vazio), não o da sexta.
      ["CAIXA BOMBOM NESTLE 220G ESPECIALIDADES", 12.99, 10.99, 0],
      ["QUEIJO MUSSARELA BAKY 300G FAT", 10.99, 9.99, 3],
      ["BATATA CONG NEWBRAZ 2KG", 19.99, 17.99, 4],
      ["SALSICHA NOBRE 3KG", 20.99, 19.99, 4],
      // "LIMITE DE 05 FARDOS": refrigerante 2L = 8 por fardo.
      ["REFRIGERANTE COCA COLA 2L TRAD", 9.79, 9.49, 40],
      ["ENERGETICO MONSTER 473ML", 8.99, 8.29, 6],
      // "LIMITE 10 FARDO": cerveja 473ml = 12 por fardo.
      ["CERVEJA HEINEKEN 473ML", 5.79, 5.19, 120],
    ],
  );
});

test("o preço da campanha volta mesmo quando é maior que o da sexta, sem aviso", async () => {
  const { linhas } = await linhasDoFimDeSemana();
  // Sexta 4,99 -> campanha 5,19: o relâmpago acabou e o Clube da campanha volta.
  const heineken = acharLinha(linhas, "CERVEJA HEINEKEN 473ML");
  assert.equal(heineken.item.precoClube, 4.99);
  assert.ok(heineken.preco?.valido && heineken.preco.precoClube === 5.19);
  assert.deepEqual(heineken.avisos, []);
});

test("escolher o candidato do ambíguo deixa a linha pronta com o preço daquela campanha", async () => {
  const { linhas: antes, registros } = await linhasDoFimDeSemana();
  const leite = acharLinha(antes, "LEITE DALIA 1L");
  const campanhaDoLeite = leite.candidatos[0]!.registro;
  const decisoes = escolherRegistro(DECISOES_VAZIAS, leite.item.id, campanhaDoLeite.id);
  const depois = montarReativacao(
    antes.map((linha) => linha.item),
    registros,
    decisoes,
  );
  const leiteEscolhido = acharLinha(depois, "LEITE DALIA 1L");
  assert.equal(leiteEscolhido.status, "pronto");
  assert.equal(leiteEscolhido.correspondencia, "manual");
  assert.equal(leiteEscolhido.registro?.precoClube, 3.99);
});

test("BATATA NEWBRAZ só bate lendo a marca colada, e a linha avisa a troca", async () => {
  const { linhas } = await linhasDoFimDeSemana();
  const batata = acharLinha(linhas, "BATATA CONG NEWBRAZ 2KG");
  assert.equal(batata.correspondencia, "palavra_colada");
  assert.equal(batata.registro?.descricao.trim(), "BATATA CONG RAPNEWBRAZ 2KG TRAD");
  assert.ok(batata.avisos.some((aviso) => aviso.includes("NEWBRAZ = RAPNEWBRAZ")));
});
