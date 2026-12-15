import { normalizarTexto } from "@/shared/texto";

/**
 * Leitor estrito de nome e preços escritos na mesma célula, como
 * "CAFÉ IGUAÇU 500G PROMOÇÃO 21,99 CLUBE 19,99".
 *
 * Só aceita pares "<palavra de preço> <valor>", com o valor sempre no
 * formato 21,99. Na dúvida devolve `null` e a linha segue como hoje: nunca
 * adivinha preço sem rótulo, leve-pague, "2 POR 10,00", "A CADA 100G" ou
 * número que é tamanho ("500G", "1,5L", "12UN", "C/6").
 */
export interface PrecosRotulados {
  /** Texto antes do primeiro rótulo; vazio quando a célula só tem preços. */
  nome: string;
  precoNormal: number | null;
  precoClube: number;
}

type Tipo = "clube" | "por" | "promocao" | "normal";

const ROTULOS: Record<string, Tipo> = {
  clube: "clube",
  club: "clube",
  por: "por",
  promocao: "promocao",
  de: "normal",
  venda: "normal",
  normal: "normal",
  antes: "normal",
  tabela: "normal",
  socio: "clube",
  cartao: "clube",
  fidelidade: "clube",
  app: "clube",
  agora: "clube",
};

/** Rótulo, ":" opcional, "R$" opcional e o valor com duas casas, sem nada colado depois. */
const PAR =
  /(?<![a-z0-9])(clube|club|socio|cartao|fidelidade|app|agora|por|promocao|de|venda|normal|antes|tabela)\s*:?\s*(?:r\s*\$\s*)?(\d{1,5},\d{2})(?![\d.,a-z])/g;
/** Qualquer valor no formato de preço, para achar os que ficaram sem rótulo. */
const VALOR = /(?<![\d.,])\d{1,5},\d{2}(?![\d.,a-z])/g;
/** Promoções de quantidade e preço por fração: outra regra cuida, ou é revisão manual. */
const QUANTIDADE =
  /(?<![\d.,])\d+\s*(?:por|x)\s*(?:r\s*\$\s*)?\d|\bleve\s+\d+\s+pague\b|\ba\s+cada\s+\d/;
/** O que pode vir depois do último preço: só a unidade do preço. */
const SOBRA_ACEITA = /^(?:\/?\s*(?:kg|un|und|unid|unidade))?$/;

function paraNumero(valor: string): number {
  return Number(valor.replace(",", "."));
}

export function lerPrecosRotulados(valor: unknown): PrecosRotulados | null {
  if (typeof valor !== "string") return null;
  const original = valor.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!original) return null;
  // Sem acento e minúsculo, mas com vírgula e "$": a posição de cada
  // caractere continua a mesma do texto original.
  const texto = original.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (texto.length !== original.length || QUANTIDADE.test(texto)) return null;

  const pares = [...texto.matchAll(PAR)];
  if (!pares.length) return null;
  // Todo valor com cara de preço precisa ter um rótulo.
  if ((texto.match(VALOR) ?? []).length !== pares.length) return null;

  const porTipo = new Map<Tipo, number>();
  for (const par of pares) {
    const tipo = ROTULOS[par[1]!]!;
    if (porTipo.has(tipo)) return null;
    porTipo.set(tipo, paraNumero(par[2]!));
  }

  // Entre o primeiro e o último par só pode haver outros pares e separadores.
  const primeiro = pares[0]!.index!;
  const ultimo = pares[pares.length - 1]!;
  const fim = ultimo.index! + ultimo[0].length;
  let meio = texto.slice(primeiro, fim);
  for (const par of pares) meio = meio.replace(par[0], " ");
  if (/[a-z0-9]/.test(meio.replace(/\/|\b(?:kg|un|und|unid|unidade)\b/g, " "))) return null;
  if (
    !SOBRA_ACEITA.test(
      texto
        .slice(fim)
        .replace(/[\s.;,|-]+$/, "")
        .trim(),
    )
  )
    return null;

  const clube = porTipo.get("clube") ?? porTipo.get("por") ?? null;
  const promocao = porTipo.get("promocao") ?? null;
  const normal = porTipo.get("normal") ?? null;
  // Com Clube (ou Por) na célula, "promoção" é o preço de quem não é do Clube.
  if (clube !== null && promocao !== null && normal !== null) return null;
  const precoClube = clube ?? promocao;
  if (precoClube === null || !(precoClube > 0)) return null;
  // "De" e "Venda" sozinhos não dizem qual é o preço Clube.
  const precoNormal = clube !== null ? (normal ?? promocao) : normal;

  const nome = original
    .slice(0, primeiro)
    .replace(/[\s:;|–—-]+$/, "")
    .trim();
  if (nome && !/[a-zà-ÿ]{2,}/i.test(nome)) return null;
  return { nome, precoNormal, precoClube };
}

/** Célula com nome e preços que o leitor estrito entende, e com um nome de produto. */
export function temNomeEPrecosRotulados(valor: unknown): boolean {
  const lido = lerPrecosRotulados(valor);
  return lido !== null && normalizarTexto(lido.nome).length > 0;
}
