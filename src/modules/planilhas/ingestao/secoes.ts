import { normalizarTexto } from "@/shared/texto";
import type { LinhaPlanilha } from "../campos";

const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";

/** Palavras de unidade: "BANANA KG" é produto sem preço, não título de seção. */
const UNIDADE = /\b(kg|g|gr|un|und|unid|l|lt|ml|pct|pc|cx|bdj|bandeja|maco|duzia|dz)\b/;

/**
 * Linha que é só um título de seção ("HORTIFRUTI", "BEBIDAS GELADAS"): uma
 * célula preenchida, sem número, sem unidade e com até três palavras.
 */
export function ehCabecalhoDeSecao(linha: LinhaPlanilha): string | null {
  const preenchidas = Object.values(linha).filter(temTexto);
  if (preenchidas.length !== 1) return null;
  const texto = String(preenchidas[0]).trim();
  const normalizado = normalizarTexto(texto);
  if (!/[a-z]{3,}/.test(normalizado) || /\d/.test(texto) || UNIDADE.test(normalizado)) return null;
  return normalizado.split(" ").length <= 3 ? texto : null;
}

/**
 * Tira os títulos de seção antes do cruzamento e devolve quais foram tirados,
 * para o resumo da importação mostrar. Se metade ou mais das linhas parecem
 * título, a planilha não tem esse formato: nada é tirado.
 */
export function separarCabecalhosDeSecao(linhas: readonly LinhaPlanilha[]): {
  linhas: LinhaPlanilha[];
  secoes: string[];
} {
  const secoes: string[] = [];
  const restantes: LinhaPlanilha[] = [];
  for (const linha of linhas) {
    const secao = ehCabecalhoDeSecao(linha);
    if (secao) secoes.push(secao);
    else restantes.push(linha);
  }
  if (!secoes.length || secoes.length * 2 >= linhas.length)
    return { linhas: [...linhas], secoes: [] };
  return { linhas: restantes, secoes };
}
