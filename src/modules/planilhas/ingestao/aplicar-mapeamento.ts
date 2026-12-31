import type { LinhaPlanilha } from "../campos";
import { interpretarTextoDeOfertas, type LinhaDeTexto } from "./interpretar-texto";
import { lerPrecosRotulados } from "./precos-rotulados";
import {
  avisarLimiteRepetido,
  CAMPOS_OBRIGATORIOS,
  type CampoOferta,
  type LeituraParaIngestao,
  type MapeamentoColunas,
} from "./tipos";

/**
 * Chave de cada campo na linha que o motor de ofertas recebe. São as mesmas
 * que os recálculos (`aplicarFardoManual`, `atualizarComCatalogo`) e o
 * rascunho antigo já usam, e as primeiras que `cruzarOferta` procura. A ordem
 * é fixa porque a busca de limite em texto livre segue a ordem das colunas.
 */
export const CHAVES_CANONICAS: readonly (readonly [CampoOferta, string])[] = [
  ["nome", "PRODUTO"],
  ["precoNormal", "OFERTA"],
  ["precoClube", "CLUBE"],
  ["limite", "LIMITE"],
  ["ean", "EAN"],
  ["codigoInterno", "Código Interno"],
  ["observacao", "OBSERVACAO"],
];

const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";

/** O que uma célula de texto com preços diz da oferta. */
export interface TextoDaCelula {
  /** Vazio quando a célula só tem preços. */
  nome: string;
  precoNormal: number | null;
  /** `null` só quando há um preço sem rótulo: ele é o normal, como nas digitadas. */
  precoClube: number | null;
  /** Limite escrito na célula ("LIM 6 CPF"), ou vazio. */
  limite: string;
}

/**
 * O leitor de texto livre só lê ofertas completas. Nestes dois casos a célula
 * traz só uma parte, e a outra entra com um valor fixo, que nunca sai daqui.
 */
const NOME_DE_APOIO = "PRODUTO SEM NOME";
const PRECOS_DE_APOIO = "normal 2,00 clube 1,00";

/**
 * Linha lida pelo mesmo leitor das ofertas digitadas, ou `null` na dúvida: a
 * planilha não tem prévia para mostrar o motivo de "conferir". Um preço só,
 * sem outra dúvida, passa: a falta do Clube já aparece na tabela.
 */
function interpretarSemDuvida(texto: string): LinhaDeTexto | null {
  // Quebra de linha dentro da célula não separa ofertas; dois produtos juntos
  // têm preços demais e ficam na dúvida.
  const [lida, ...outras] = interpretarTextoDeOfertas(texto.replace(/\s+/g, " "));
  if (!lida?.linha || outras.length) return null;
  const umPrecoSo = lida.linha.CLUBE === null && lida.linha.OFERTA !== null;
  return lida.motivos.length === (umPrecoSo ? 1 : 0) ? lida.linha : null;
}

/**
 * Nome, preços e limite escritos na mesma célula. O que o leitor estrito já
 * entendia continua igual; o resto passa pelo leitor de texto livre.
 */
export function lerTextoDaCelula(celula: unknown): TextoDaCelula | null {
  const rotulados = lerPrecosRotulados(celula);
  if (rotulados) return { ...rotulados, limite: "" };
  if (typeof celula !== "string") return null;
  const completa = interpretarSemDuvida(celula);
  const linha = completa ?? interpretarSemDuvida(`${NOME_DE_APOIO} ${celula}`);
  if (!linha || (!completa && linha.PRODUTO !== NOME_DE_APOIO)) return null;
  return {
    nome: completa ? linha.PRODUTO : "",
    precoNormal: linha.OFERTA,
    precoClube: linha.CLUBE,
    limite: linha.LIMITE,
  };
}

/** Nome e limite de "ARROZ 5KG LIM 6 CPF", ou `null` sem um limite claro no nome. */
export function separarLimiteDoNome(nome: unknown): { nome: string; limite: string } | null {
  if (typeof nome !== "string") return null;
  const linha = interpretarSemDuvida(`${nome} ${PRECOS_DE_APOIO}`);
  return linha?.LIMITE ? { nome: linha.PRODUTO, limite: linha.LIMITE } : null;
}

/** A maioria das células de texto com preços entendidas não tem nome antes dos preços. */
function textoSemNome(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  indiceCabecalho: number,
  coluna: number,
): boolean {
  let lidas = 0,
    semNome = 0;
  for (const linha of leitura.matriz.slice(indiceCabecalho + 1)) {
    const lido = lerTextoDaCelula(linha[coluna]);
    if (!lido) continue;
    lidas++;
    if (!lido.nome) semNome++;
  }
  return lidas > 0 && semNome * 2 >= lidas;
}

/** Motivo para não aceitar o mapeamento, ou `null` quando ele pode ser aplicado. */
export function erroDoMapeamento(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  mapeamento: MapeamentoColunas,
): string | null {
  const cabecalho = leitura.matriz[mapeamento.indiceCabecalho];
  if (!cabecalho) return "A linha escolhida como cabeçalho não existe na planilha.";
  // A coluna de texto com preços traz o nome e o preço Clube da própria célula.
  const colunaTexto = mapeamento.colunas.textoComPrecos;
  for (const campo of CAMPOS_OBRIGATORIOS)
    if (mapeamento.colunas[campo] === undefined && colunaTexto === undefined)
      return campo === "nome"
        ? "Escolha a coluna com o nome do produto."
        : "Escolha a coluna com o preço Clube.";
  if (
    colunaTexto !== undefined &&
    mapeamento.colunas.nome === undefined &&
    textoSemNome(leitura, mapeamento.indiceCabecalho, colunaTexto)
  )
    return "O texto com preços não traz o nome do produto: escolha a coluna do nome.";
  const usadas = new Set<number>();
  for (const indice of Object.values(mapeamento.colunas)) {
    if (indice === undefined) continue;
    if (!Number.isInteger(indice) || indice < 0 || indice >= cabecalho.length)
      return "Uma das colunas escolhidas não existe nesta planilha.";
    if (usadas.has(indice)) return "A mesma coluna foi escolhida para dois campos.";
    usadas.add(indice);
  }
  return null;
}

/**
 * Valores que a coluna de texto com preços dá a uma linha. Uma coluna mapeada
 * à parte sempre vence. Célula que os leitores não entendem vira só nome
 * (sem preço): a linha fica sem preço Clube, como antes, e é contada em
 * `contarTextosSemPreco`.
 */
function valoresDoTexto(
  celula: unknown,
  colunas: MapeamentoColunas["colunas"],
): Partial<Record<CampoOferta, unknown>> {
  const lido = lerTextoDaCelula(celula);
  const valores: Partial<Record<CampoOferta, unknown>> = {};
  if (colunas.nome === undefined) valores.nome = lido ? lido.nome : (celula ?? "");
  if (!lido) return valores;
  if (colunas.precoNormal === undefined && lido.precoNormal !== null)
    valores.precoNormal = lido.precoNormal;
  if (colunas.precoClube === undefined && lido.precoClube !== null)
    valores.precoClube = lido.precoClube;
  if (lido.limite) valores.limite = lido.limite;
  return valores;
}

/** Linhas de dados que ficam sem preço Clube porque o texto com preços não o traz. */
export function contarTextosSemPreco(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  mapeamento: MapeamentoColunas,
): number {
  const coluna = mapeamento.colunas.textoComPrecos;
  if (coluna === undefined) return 0;
  return leitura.matriz
    .slice(mapeamento.indiceCabecalho + 1)
    .filter((linha) => linha.some(temTexto) && temTexto(linha[coluna]))
    .filter((linha) => {
      const lido = lerTextoDaCelula(linha[coluna]);
      return !lido || (lido.precoClube === null && mapeamento.colunas.precoClube === undefined);
    }).length;
}

/**
 * Converte as linhas de dados para as chaves canônicas. Só os campos mapeados
 * entram: coluna não mapeada fica de fora, para não virar limite ou exceção
 * por acaso. O valor da célula vai sem conversão; preço, limite e códigos
 * continuam sendo lidos pelo motor de ofertas. A coluna de texto com preços
 * é separada em nome, preços e limite antes. Limite escrito no texto ou no nome
 * só entra quando a coluna de limite não existe ou está vazia na linha.
 */
export function aplicarMapeamento(
  leitura: Pick<LeituraParaIngestao, "matriz" | "limitesRepetidos">,
  mapeamento: MapeamentoColunas,
  limite = Number.POSITIVE_INFINITY,
): LinhaPlanilha[] {
  const linhas: LinhaPlanilha[] = [];
  for (const linha of leitura.matriz.slice(mapeamento.indiceCabecalho + 1)) {
    if (linhas.length >= limite) break;
    if (!linha.some(temTexto)) continue;
    const registro: LinhaPlanilha = {};
    const texto = mapeamento.colunas.textoComPrecos;
    const doTexto = texto === undefined ? {} : valoresDoTexto(linha[texto], mapeamento.colunas);
    const valores: Partial<Record<CampoOferta, unknown>> = { ...doTexto };
    for (const [campo] of CHAVES_CANONICAS) {
      const indice = mapeamento.colunas[campo];
      if (indice === undefined) continue;
      const celula = linha[indice] ?? "";
      if (campo !== "limite" || temTexto(celula) || !(campo in doTexto)) valores[campo] = celula;
    }
    const doNome = temTexto(valores.limite) ? null : separarLimiteDoNome(valores.nome);
    if (doNome) Object.assign(valores, doNome);
    for (const [campo, chave] of CHAVES_CANONICAS)
      if (campo in valores) registro[chave] = valores[campo];
    if (mapeamento.colunas.limite !== undefined && leitura.limitesRepetidos?.has(linha))
      avisarLimiteRepetido(registro);
    linhas.push(registro);
  }
  return linhas;
}
