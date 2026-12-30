import { normalizarTexto } from "@/shared/texto";
import type { LinhaPlanilha } from "../campos";
import { notaDoCabecalho } from "./sinonimos";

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
 * Cabeçalho repetido no meio dos dados ("PRODUTO | PREÇO | CLUBE" de novo a cada
 * página): duas ou mais células são nomes exatos de campos diferentes. Num
 * produto, no lugar desses nomes há números.
 */
function ehCabecalhoRepetido(valores: readonly unknown[]): boolean {
  const campos = (["nome", "precoNormal", "precoClube", "limite"] as const).filter((campo) =>
    valores.some((valor) => notaDoCabecalho(valor, campo) === 1),
  );
  return campos.length >= 2;
}

/** Palavras de aviso de encarte; nenhuma aparece em nome de produto com este sentido. */
const AVISO =
  /\b(?:enquanto durar(?:em)?|(?:oferta|ofertas|promocao|promocoes|precos?) (?:valid|disponive)[a-z]*|valid[ao]s? (?:ate|de|somente|para|enquanto)|imagens? (?:meramente )?ilustrativas?|sujeit[ao]s? a|nao acumulativ[ao]|reservamo nos)\b|^obs(?:ervacao|ervacoes)?\b|^limite por (?:cpf|cliente)\b/;

/** Linha de rodapé: só um aviso ("Ofertas válidas até 12/12") ou a palavra "TOTAL". */
function ehRodape(valores: readonly unknown[]): boolean {
  const [primeiro, ...outros] = valores.filter(temTexto).map((valor) => String(valor));
  if (primeiro === undefined) return false;
  const normalizado = normalizarTexto(primeiro);
  if (/^(?:sub ?)?total(?: geral)?$/.test(normalizado)) return true;
  // Com preço na célula é uma oferta em texto livre, mesmo que cite a validade.
  return !outros.length && !/\d,\d{2}(?!\d)/.test(primeiro) && AVISO.test(normalizado);
}

/**
 * Tira os títulos de seção, os cabeçalhos repetidos e os avisos de rodapé antes
 * do cruzamento e devolve quais foram tirados,
 * para o resumo da importação mostrar. Se metade ou mais das linhas parecem
 * título de seção, a planilha não tem esse formato: os títulos ficam.
 */
export function separarCabecalhosDeSecao(linhas: readonly LinhaPlanilha[]): {
  linhas: LinhaPlanilha[];
  secoes: string[];
} {
  const secoes: string[] = [];
  const avisos: string[] = [];
  const semAvisos: LinhaPlanilha[] = [];
  const restantes: LinhaPlanilha[] = [];
  for (const linha of linhas) {
    const valores = Object.values(linha);
    if (ehCabecalhoRepetido(valores) || ehRodape(valores)) {
      avisos.push(
        valores
          .filter(temTexto)
          .map((valor) => String(valor).trim())
          .join(" | "),
      );
      continue;
    }
    semAvisos.push(linha);
    const secao = ehCabecalhoDeSecao(linha);
    if (secao) secoes.push(secao);
    else restantes.push(linha);
  }
  if (!secoes.length || secoes.length * 2 >= semAvisos.length)
    return { linhas: semAvisos, secoes: avisos };
  return { linhas: restantes, secoes: [...secoes, ...avisos] };
}
