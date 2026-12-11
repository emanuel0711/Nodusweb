import type { LinhaPlanilha } from "../campos";
import {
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

/** Motivo para não aceitar o mapeamento, ou `null` quando ele pode ser aplicado. */
export function erroDoMapeamento(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  mapeamento: MapeamentoColunas,
): string | null {
  const cabecalho = leitura.matriz[mapeamento.indiceCabecalho];
  if (!cabecalho) return "A linha escolhida como cabeçalho não existe na planilha.";
  for (const campo of CAMPOS_OBRIGATORIOS)
    if (mapeamento.colunas[campo] === undefined)
      return campo === "nome"
        ? "Escolha a coluna com o nome do produto."
        : "Escolha a coluna com o preço Clube.";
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
 * Converte as linhas de dados para as chaves canônicas. Só os campos mapeados
 * entram: coluna não mapeada fica de fora, para não virar limite ou exceção
 * por acaso. O valor da célula vai sem conversão; preço, limite e códigos
 * continuam sendo lidos pelo motor de ofertas.
 */
export function aplicarMapeamento(
  leitura: Pick<LeituraParaIngestao, "matriz">,
  mapeamento: MapeamentoColunas,
  limite = Number.POSITIVE_INFINITY,
): LinhaPlanilha[] {
  const linhas: LinhaPlanilha[] = [];
  for (const linha of leitura.matriz.slice(mapeamento.indiceCabecalho + 1)) {
    if (linhas.length >= limite) break;
    if (!linha.some(temTexto)) continue;
    const registro: LinhaPlanilha = {};
    for (const [campo, chave] of CHAVES_CANONICAS) {
      const indice = mapeamento.colunas[campo];
      if (indice !== undefined) registro[chave] = linha[indice] ?? "";
    }
    linhas.push(registro);
  }
  return linhas;
}
