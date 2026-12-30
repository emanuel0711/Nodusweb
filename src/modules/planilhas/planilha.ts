/** Leitura e geração das planilhas usadas pelo sistema. */
import * as XLSX from "xlsx";
import { baixarPlanilha } from "@/shared/baixar-planilha";
import { normalizarTexto } from "@/shared/texto";

import type { LinhaPlanilha } from "./campos";
import { prepararMatriz, temTabelaDeOfertas, type Mescla } from "./ingestao/preparar-matriz";
import { avisarLimiteRepetido, type LeituraParaIngestao } from "./ingestao/tipos";
export { valorDoCampo, categoriaPeloNomeDoArquivo } from "./campos";

function decodificarCsv(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes).replace(/^\uFEFF/, "");
  }
}

function descobrirSeparador(texto: string): string {
  const linhas = texto
    .split(/\r?\n/)
    .filter((linha) => linha.trim())
    .slice(0, 10);
  const contar = (s: string) => linhas.reduce((n, linha) => n + linha.split(s).length - 1, 0);
  return (
    [";", "\t", ","]
      .map((separador) => ({ separador, total: contar(separador) }))
      .sort((a, b) => b.total - a.total)[0]?.separador || ";"
  );
}

const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";

function acharLinhaDoCabecalho(matriz: readonly (readonly unknown[])[]): number {
  for (let i = 0; i < Math.min(matriz.length, 25); i++) {
    const nomes = (matriz[i] ?? []).map((c) => normalizarTexto(String(c ?? "")));
    if (nomes.some((n) => /^(produto|nome|nome do produto|descricao|mercadoria)$/.test(n)))
      return i;
  }
  for (let i = 0; i < Math.min(matriz.length, 25); i++) {
    const linha = matriz[i] ?? [];
    const preenchidas = linha.filter(temTexto);
    if (preenchidas.length >= 2 && preenchidas.some((c) => /[a-zA-ZÀ-ÿ]/.test(String(c)))) return i;
  }
  return 0;
}

/**
 * Limites de leitura: os maiores arquivos reais têm menos de 1 MB e alguns
 * milhares de linhas. Acima disso o navegador travaria lendo o arquivo.
 */
export const LIMITE_BYTES_PLANILHA = 15 * 1024 * 1024;
export const LIMITE_LINHAS_PLANILHA = 50_000;
/** Colunas além desta são ignoradas: um intervalo "A1:XFD2" não cria 16 mil colunas vazias. */
const LIMITE_COLUNAS_PLANILHA = 256;
/** O cabeçalho é procurado nas 25 primeiras linhas. */
const LINHAS_ANTES_DOS_DADOS = 25;
/** Uma linha além do limite, só para saber que ele foi passado. */
const LINHAS_LIDAS = LIMITE_LINHAS_PLANILHA + LINHAS_ANTES_DOS_DADOS + 2;

export type LeituraPlanilha = LeituraParaIngestao;

interface OpcoesLeitura {
  preservarColunaA?: boolean;
}

/** Lê CSV/XLSX e ignora a coluna A do CSV, conforme a regra do projeto. Usado pelo catálogo. */
export async function lerPlanilha(
  arquivo: File,
  opcoes: OpcoesLeitura = {},
): Promise<LinhaPlanilha[]> {
  const { abas, ehCsv } = await abrirArquivo(arquivo);
  const matriz = abas[0] ? matrizDaAba(abas[0], arquivo) : [];
  const cabecalho = acharLinhaDoCabecalho(matriz);
  return montarLinhas(matriz, cabecalho, ehCsv && !opcoes.preservarColunaA, arquivo);
}

/**
 * Leitura das planilhas de oferta: a matriz já arrumada (`preparar-matriz.ts`),
 * a linha do cabeçalho e as linhas montadas. Numa planilha comum, `linhas` é
 * igual ao que `lerPlanilha` devolve. Com várias abas, vale a primeira que tem
 * uma tabela de ofertas.
 */
export async function lerMatrizPlanilha(
  arquivo: File,
  opcoes: OpcoesLeitura = {},
): Promise<LeituraPlanilha> {
  const { abas, ehCsv } = await abrirArquivo(arquivo, true);
  let escolhida: ReturnType<typeof prepararAba> | undefined;
  for (const aba of abas) {
    const preparada = prepararAba(aba, arquivo);
    escolhida ??= preparada;
    if (abas.length === 1) break;
    if (!temTabelaDeOfertas(preparada)) continue;
    escolhida = preparada;
    break;
  }
  if (!escolhida) return { matriz: [], indiceCabecalho: 0, linhas: [] };
  const { matriz, cabecalhoCriado, limitesRepetidos, primeiraColuna } = escolhida;
  const indiceCabecalho = cabecalhoCriado ?? acharLinhaDoCabecalho(matriz);
  return {
    matriz,
    indiceCabecalho,
    linhas: montarLinhas(
      matriz,
      indiceCabecalho,
      ehCsv && !opcoes.preservarColunaA,
      arquivo,
      limitesRepetidos,
    ),
    primeiraColuna,
    ...(cabecalhoCriado === undefined ? {} : { cabecalhoCriado }),
    ...(limitesRepetidos ? { limitesRepetidos } : {}),
  };
}

/** Matriz arrumada de uma aba e a posição da primeira coluna dela na planilha. */
function prepararAba(aba: XLSX.WorkSheet, arquivo: File) {
  const inicio = aba["!ref"] ? XLSX.utils.decode_range(aba["!ref"]).s : { r: 0, c: 0 };
  const mesclas: Mescla[] = (aba["!merges"] ?? []).map(({ s, e }) => ({
    s: { r: s.r - inicio.r, c: s.c - inicio.c },
    e: { r: e.r - inicio.r, c: e.c - inicio.c },
  }));
  return {
    ...prepararMatriz(matrizDaAba(aba, arquivo, mesclas.length > 0), mesclas),
    primeiraColuna: inicio.c,
  };
}

function erroDeLinhas(arquivo: File): Error {
  return new Error(
    `O arquivo ${arquivo.name} passa de ${LIMITE_LINHAS_PLANILHA.toLocaleString("pt-BR")} linhas. Divida a planilha antes de importar.`,
  );
}

/** Abre o arquivo. Só a primeira aba, a não ser que `todasAsAbas` peça as outras visíveis. */
async function abrirArquivo(
  arquivo: File,
  todasAsAbas = false,
): Promise<{ abas: XLSX.WorkSheet[]; ehCsv: boolean }> {
  if (arquivo.size > LIMITE_BYTES_PLANILHA)
    throw new Error(
      `O arquivo ${arquivo.name} tem ${(arquivo.size / 1024 / 1024).toFixed(1)} MB. O limite é ${LIMITE_BYTES_PLANILHA / 1024 / 1024} MB.`,
    );
  const buffer = await arquivo.arrayBuffer();
  const ehCsv = /\.csv$/i.test(arquivo.name);
  const textoCsv = ehCsv ? decodificarCsv(buffer) : "";
  let workbook = ehCsv
    ? XLSX.read(textoCsv, {
        type: "string",
        raw: true,
        FS: descobrirSeparador(textoCsv),
        sheetRows: LINHAS_LIDAS,
      })
    : // Só a primeira aba: montar as outras à toa gastaria memória (vale para .xlsx; o leitor de
      // .xls ignora a opção).
      XLSX.read(buffer, { type: "array", sheetRows: LINHAS_LIDAS, sheets: 0 });
  if (todasAsAbas && workbook.SheetNames.length > 1)
    workbook = XLSX.read(buffer, { type: "array", sheetRows: LINHAS_LIDAS });
  const abas = workbook.SheetNames.slice(0, todasAsAbas ? undefined : 1)
    .filter((_, indice) => indice === 0 || !workbook.Workbook?.Sheets?.[indice]?.Hidden)
    .flatMap((nome) => workbook.Sheets[nome] ?? []);
  return { abas, ehCsv };
}

function matrizDaAba(aba: XLSX.WorkSheet, arquivo: File, comLinhasVazias = false): unknown[][] {
  // "!fullref" só existe quando a leitura parou em sheetRows.
  const completo = aba["!fullref"] ? XLSX.utils.decode_range(aba["!fullref"]) : null;
  if (completo && completo.e.r - completo.s.r + 1 > LINHAS_LIDAS) throw erroDeLinhas(arquivo);
  const intervalo = aba["!ref"] ? XLSX.utils.decode_range(aba["!ref"]) : null;
  if (intervalo)
    intervalo.e.c = Math.min(intervalo.e.c, intervalo.s.c + LIMITE_COLUNAS_PLANILHA - 1);

  return XLSX.utils.sheet_to_json<unknown[]>(aba, {
    header: 1,
    defval: "",
    raw: true,
    blankrows: comLinhasVazias,
    ...(intervalo ? { range: intervalo } : {}),
  });
}

/** Uma linha por produto, com o nome da coluna como chave. */
function montarLinhas(
  matriz: readonly (readonly unknown[])[],
  cabecalho: number,
  semColunaA: boolean,
  arquivo: File,
  limitesRepetidos?: LeituraParaIngestao["limitesRepetidos"],
): LinhaPlanilha[] {
  if (matriz.length - cabecalho - 1 > LIMITE_LINHAS_PLANILHA) throw erroDeLinhas(arquivo);
  const usados = new Set<string>();
  const colunas = (matriz[cabecalho] ?? []).map((celula, indice) => {
    let nome = String(celula ?? "").trim() || `Coluna ${indice + 1}`;
    while (usados.has(nome)) nome = `${nome} (${indice + 1})`;
    usados.add(nome);
    return nome;
  });

  const indicesAtivos = colunas
    .map((_, indice) => indice)
    .filter((indice) => !(semColunaA && indice === 0));
  return matriz
    .slice(cabecalho + 1)
    .filter((linha) => linha.some(temTexto))
    .map((linha) => {
      const registro: LinhaPlanilha = {};
      indicesAtivos.forEach((indice) => {
        // defineProperty, e não atribuição: um cabeçalho como "__proto__" ou
        // "constructor" vindo da planilha vira coluna comum, sem trocar o
        // protótipo do registro nem sumir silenciosamente.
        Object.defineProperty(registro, colunas[indice]!, {
          value: linha[indice] ?? "",
          enumerable: true,
          writable: true,
          configurable: true,
        });
      });
      Object.defineProperty(registro, "__valoresAtivos", {
        value: indicesAtivos.map((indice) => linha[indice] ?? ""),
        enumerable: false,
      });
      if (limitesRepetidos?.has(linha)) avisarLimiteRepetido(registro);
      return registro;
    });
}

export interface OfertaParaExportar {
  name: string;
  price: number | null;
  promotionalPrice: number | null;
  limit: number | null;
  imageUrl: string;
  code: string;
  codeType: "Interno" | "EAN";
  unidade: "Kg" | "Unidade";
}
export interface OpcoesExportacaoClube {
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

/** Gera uma URL quadrada com contain para o app não cortar o produto. */
function imagemQuadrada(url: string): string {
  const valor = String(url ?? "").trim();
  return valor
    ? `https://wsrv.nl/?url=${encodeURIComponent(valor)}&w=500&h=500&fit=contain&bg=white&output=webp`
    : "";
}

/**
 * Coluna P ("Sobrescrever lojas") vai sempre como "Sim", em todas as linhas,
 * por decisão do emanuel (2026-12-08; grafia "Sim" em 2026-12-11). Antes era "Não".
 */
const SOBRESCREVER_LOJAS_CLUBE = "Sim";

export const COLUNAS_DO_CLUBE = [
  "Nome",
  "Carrossel",
  "Check-In",
  "Preço",
  "Preço promocional",
  "Limite por cliente",
  "Dias para Resgate após ativação",
  "Unidade",
  "Não exigir ativação no App",
  "Ativar em",
  "Inativar em",
  "URL da imagem",
  "Tipo do código",
  "Códigos dos produtos",
  "Tipo Promocional",
  "Sobrescrever lojas",
  "Lojas",
];

function normalizarCodigosParaExportacao(codigos: string): string {
  return String(codigos ?? "")
    .split(/[;,|\n]+/)
    .map((codigo) => codigo.trim())
    .filter(Boolean)
    .join(";");
}
function carrosselParaExportacao(valor: string): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function formatarMoedaPlanilha(celula: XLSX.CellObject | undefined) {
  if (celula) celula.z = '"R$"\\ #,##0.00';
}

/** Exporta exatamente o formato esperado pelo Clube. */
export function gerarPlanilhaDoClube(
  ofertas: OfertaParaExportar[],
  opcoes: OpcoesExportacaoClube,
): ArrayBuffer {
  const dados = ofertas.map((oferta) => ({
    Nome: oferta.name,
    Carrossel: carrosselParaExportacao(opcoes.carrossel),
    "Check-In": "Não",
    Preço: oferta.price ?? 0,
    "Preço promocional": oferta.promotionalPrice ?? 0,
    "Limite por cliente": oferta.limit ?? 0,
    "Dias para Resgate após ativação": 1,
    Unidade: oferta.unidade === "Kg" ? "Quilograma" : "Unidade",
    "Não exigir ativação no App": "Ativação automática",
    "Ativar em": opcoes.ativarEm,
    "Inativar em": opcoes.inativarEm,
    "URL da imagem": imagemQuadrada(oferta.imageUrl),
    "Tipo do código": oferta.codeType,
    "Códigos dos produtos": normalizarCodigosParaExportacao(oferta.code),
    "Tipo Promocional": "De / por",
    "Sobrescrever lojas": SOBRESCREVER_LOJAS_CLUBE,
    Lojas: "",
  }));
  const aba = XLSX.utils.json_to_sheet(dados, { header: COLUNAS_DO_CLUBE });
  aba["!freeze"] = { xSplit: 0, ySplit: 1 };
  aba["!autofilter"] = { ref: `A1:Q${Math.max(1, dados.length + 1)}` };
  aba["!cols"] = COLUNAS_DO_CLUBE.map((c) => ({ wch: Math.min(38, Math.max(14, c.length + 2)) }));
  for (let linha = 2; linha <= dados.length + 1; linha++) {
    formatarMoedaPlanilha(aba[`D${linha}`]);
    formatarMoedaPlanilha(aba[`E${linha}`]);
  }
  const arquivo = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(arquivo, aba, "Descontos");
  const conteudo = XLSX.write(arquivo, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return conteudo;
}

export function exportarModeloDoClube(
  ofertas: OfertaParaExportar[],
  opcoes: OpcoesExportacaoClube,
  nomeArquivo = "modelo para o clube.xlsx",
): string {
  baixarPlanilha(gerarPlanilhaDoClube(ofertas, opcoes), nomeArquivo);
  return nomeArquivo;
}
