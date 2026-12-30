import type { LinhaPlanilha } from "../campos";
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

/** A maioria das células de texto com preços entendidas não tem nome antes dos preços. */
function textoSemNome(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  indiceCabecalho: number,
  coluna: number,
): boolean {
  let lidas = 0,
    semNome = 0;
  for (const linha of leitura.matriz.slice(indiceCabecalho + 1)) {
    const lido = lerPrecosRotulados(linha[coluna]);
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
 * à parte sempre vence. Célula que o leitor estrito não entende vira só nome
 * (sem preço): a linha fica sem preço Clube, como antes, e é contada em
 * `contarTextosSemPreco`.
 */
function valoresDoTexto(
  celula: unknown,
  colunas: MapeamentoColunas["colunas"],
): Partial<Record<CampoOferta, unknown>> {
  const lido = lerPrecosRotulados(celula);
  const valores: Partial<Record<CampoOferta, unknown>> = {};
  if (colunas.nome === undefined) valores.nome = lido ? lido.nome : (celula ?? "");
  if (!lido) return valores;
  if (colunas.precoNormal === undefined && lido.precoNormal !== null)
    valores.precoNormal = lido.precoNormal;
  if (colunas.precoClube === undefined) valores.precoClube = lido.precoClube;
  return valores;
}

/** Linhas de dados cuja célula de texto com preços não foi entendida. */
export function contarTextosSemPreco(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  mapeamento: MapeamentoColunas,
): number {
  const coluna = mapeamento.colunas.textoComPrecos;
  if (coluna === undefined) return 0;
  return leitura.matriz
    .slice(mapeamento.indiceCabecalho + 1)
    .filter((linha) => linha.some(temTexto) && temTexto(linha[coluna]))
    .filter((linha) => !lerPrecosRotulados(linha[coluna])).length;
}

/**
 * Converte as linhas de dados para as chaves canônicas. Só os campos mapeados
 * entram: coluna não mapeada fica de fora, para não virar limite ou exceção
 * por acaso. O valor da célula vai sem conversão; preço, limite e códigos
 * continuam sendo lidos pelo motor de ofertas. A coluna de texto com preços
 * é separada em nome, preço normal e preço Clube antes.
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
    for (const [campo, chave] of CHAVES_CANONICAS) {
      const indice = mapeamento.colunas[campo];
      if (indice !== undefined) registro[chave] = linha[indice] ?? "";
      else if (campo in doTexto) registro[chave] = doTexto[campo];
    }
    if (mapeamento.colunas.limite !== undefined && leitura.limitesRepetidos?.has(linha))
      avisarLimiteRepetido(registro);
    linhas.push(registro);
  }
  return linhas;
}
