import { normalizarTexto } from "@/shared/texto";
import { ABREVIACOES_IMAGEM, expandirDescricaoImagem } from "./consulta-imagem";

/**
 * Marcas conhecidas, tiradas do próprio catálogo. No ERP a descrição segue
 * "TIPO ... MARCA MEDIDA ..." ("MOLHO PRONTO ODERICH 340G"): a palavra logo
 * antes da medida costuma ser a marca. Uma palavra entra no léxico quando
 * ocupa essa posição em pelo menos dois produtos e não é o início
 * (o tipo) de vários cadastros.
 */
export type LexicoMarcas = ReadonlySet<string>;

const MEDIDA = /\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt)\b/;

/** Palavras que aparecem antes da medida mas descrevem, não identificam. */
const PALAVRAS_GENERICAS = new Set([
  ...Object.keys(ABREVIACOES_IMAGEM),
  ...Object.values(ABREVIACOES_IMAGEM),
  "assado",
  "azul",
  "baby",
  "bag",
  "banho",
  "box",
  "branca",
  "branco",
  "cereais",
  "chips",
  "classic",
  "com",
  "copos",
  "cor",
  "crem",
  "cremosa",
  "cremoso",
  "cristal",
  "da",
  "de",
  "do",
  "drink",
  "fit",
  "flor",
  "flores",
  "fresh",
  "fruta",
  "gelado",
  "gold",
  "gourmet",
  "grande",
  "hair",
  "ice",
  "in",
  "inox",
  "inset",
  "it",
  "kids",
  "lactea",
  "leve",
  "light",
  "lixo",
  "luxo",
  "magro",
  "mais",
  "max",
  "men",
  "menina",
  "milk",
  "moda",
  "negro",
  "no",
  "novo",
  "nude",
  "off",
  "one",
  "only",
  "original",
  "perfume",
  "plastico",
  "plus",
  "power",
  "prata",
  "preto",
  "prime",
  "protein",
  "pura",
  "ref",
  "sabor",
  "sem",
  "soft",
  "spice",
  "spices",
  "suave",
  "top",
  "ultra",
  "up",
  "vidro",
  "way",
  "zero",
]);

function palavraDeMarca(token: string): boolean {
  return token.length >= 2 && !/^\d/.test(token) && !PALAVRAS_GENERICAS.has(token);
}

function antesDaMedida(texto: string): string[] {
  const medida = MEDIDA.exec(texto);
  const prefixo = medida ? texto.slice(0, medida.index) : texto;
  return prefixo.split(" ").filter(Boolean);
}

export function construirLexicoMarcas(
  descricoes: Iterable<string>,
  opcoes: { minimoProdutos?: number; minimoTipo?: number } = {},
): Set<string> {
  const minimoProdutos = opcoes.minimoProdutos ?? 2;
  const minimoTipo = opcoes.minimoTipo ?? 3;
  const tipos = new Map<string, number>();
  const posicaoDeMarca = new Map<string, number>();

  for (const descricao of descricoes) {
    const texto = normalizarTexto(descricao);
    const primeira = texto.split(" ")[0];
    if (primeira) tipos.set(primeira, (tipos.get(primeira) ?? 0) + 1);
    if (!MEDIDA.test(texto)) continue;
    const prefixo = antesDaMedida(texto);
    const ultima = prefixo.length >= 2 ? prefixo[prefixo.length - 1]! : null;
    if (ultima) posicaoDeMarca.set(ultima, (posicaoDeMarca.get(ultima) ?? 0) + 1);
  }

  const lexico = new Set<string>();
  for (const [token, vezes] of posicaoDeMarca) {
    if (vezes < minimoProdutos) continue;
    if ((tipos.get(token) ?? 0) >= minimoTipo) continue;
    if (palavraDeMarca(token)) lexico.add(token);
  }
  return lexico;
}

/**
 * Marca do produto segundo o léxico: palavras conhecidas da descrição,
 * fora a primeira (o tipo). Prefere as que vêm antes da medida.
 */
export function marcaDoProduto(descricao: string, lexico: LexicoMarcas): string[] {
  if (!lexico.size) return [];
  const texto = expandirDescricaoImagem(descricao);
  const conhecidas = (palavras: string[]) =>
    [...new Set(palavras.slice(1).filter((token) => lexico.has(token)))].slice(0, 3);
  const antes = conhecidas(antesDaMedida(texto));
  return antes.length ? antes : conhecidas(texto.split(" ").filter(Boolean));
}
