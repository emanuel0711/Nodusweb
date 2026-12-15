/**
 * Abreviações do ERP expandidas só para a busca de imagens (consulta ao
 * varejista e comparação com o nome achado). É uma lista própria: os
 * sinônimos do cruzamento de ofertas (`codigos-oferta.ts`) não mudam.
 */
export const ABREVIACOES_IMAGEM: Readonly<Record<string, string>> = {
  achoc: "achocolatado",
  aero: "aerosol",
  amac: "amaciante",
  bco: "branco",
  beb: "bebida",
  bisc: "biscoito",
  cerv: "cerveja",
  choc: "chocolate",
  conc: "concentrado",
  cond: "condicionador",
  cong: "congelado",
  cr: "creme",
  desn: "desnatado",
  desod: "desodorante",
  fat: "fatiado",
  hamb: "hamburguer",
  inf: "infantil",
  inst: "instantaneo",
  inte: "integral",
  integ: "integral",
  ling: "linguica",
  liq: "liquido",
  mort: "mortadela",
  perf: "perfumado",
  qj: "queijo",
  rech: "recheado",
  refri: "refrigerante",
  refrig: "refrigerante",
  req: "requeijao",
  sanit: "sanitaria",
  sh: "shampoo",
  st: "santa",
  temp: "temperado",
  trad: "tradicional",
};

/** Abreviação que muda de sentido conforme a palavra anterior. */
const ABREVIACOES_EM_CONTEXTO: Array<[RegExp, string]> = [
  [/\bleite cond\b/g, "leite condensado"],
  [/\bcreme cond\b/g, "creme condicionador"],
];

/** Siglas de embalagem do ERP, trocadas pela palavra que o varejista usa. */
const EMBALAGENS_ERP: Readonly<Record<string, string>> = {
  grf: "garrafa",
  pt: "pote",
  sc: "sache",
  vd: "vidro",
};

/**
 * Palavras que valem pela mesma coisa ao comparar com o nome achado. "SC" no
 * ERP ora é sachê, ora é saco ("BEB LACTEA ... SC" = "Saco 1kg" no site).
 */
const EQUIVALENTES_IMAGEM: Readonly<Record<string, readonly string[]>> = {
  sache: ["sache", "saco", "sachet"],
  saco: ["saco", "sache", "sachet"],
  sachet: ["sachet", "sache", "saco"],
};

/** A palavra e as equivalentes dela (ela mesma quando não há). */
export function equivalentesImagem(palavra: string): readonly string[] {
  return EQUIVALENTES_IMAGEM[palavra] ?? [palavra];
}

/**
 * Sobras do cadastro que só atrapalham a consulta ao varejista: embalagem,
 * unidade, grade de fornecedor (A1, B4, PT15, T1) e conectivos.
 */
const FORA_DA_CONSULTA = new Set([
  "bandeja",
  "bdj",
  "caixa",
  "cb",
  "com",
  "cx",
  "da",
  "de",
  "dec",
  "do",
  "dos",
  "emb",
  "embalado",
  "embalada",
  "em",
  "garrafa",
  "kg",
  "lata",
  "pacote",
  "pct",
  "pet",
  "pote",
  "ret",
  "sache",
  "sem",
  "un",
  "und",
  "unidade",
  "unidades",
  "vidro",
  "aprox",
  "aproximadamente",
]);

const MEDIDA = /\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litro|litros|un|und|m|mm|cm)\b/g;
const CODIGO_GRADE = /^(?:[a-z]\d{1,2}|pt\d+|\d+)$/;
const MAX_PALAVRAS_CONSULTA = 8;

function tokens(texto: string): string[] {
  return texto.split(" ").filter(Boolean);
}

/**
 * Descrição do ERP com as abreviações por extenso, em minúsculas e sem
 * acento. Mantém medidas e números, que a comparação de identidade usa.
 */
export function expandirDescricaoImagem(descricao: string): string {
  const conectivos = (descricao ?? "").replace(/\bc\//gi, " com ").replace(/\bs\//gi, " sem ");
  // Como `normalizarTexto`, mas guarda a vírgula decimal ("1,05KG"): a
  // comparação de medidas depende dela.
  let texto = conectivos
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d)[.,](\d)/g, "$1,$2")
    .replace(/[^a-z0-9,\s]|,(?!\d)|(?<!\d),/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [padrao, troca] of ABREVIACOES_EM_CONTEXTO) texto = texto.replace(padrao, troca);
  return tokens(texto)
    .map((token) => ABREVIACOES_IMAGEM[token] ?? EMBALAGENS_ERP[token] ?? token)
    .join(" ");
}

/**
 * Até duas consultas para o catálogo do varejista, da mais completa para a
 * mais curta. A curta é o tipo do produto (duas primeiras palavras) mais a
 * marca, para quando a descrição longa não acha nada.
 */
export function consultasImagem(descricao: string, marca: readonly string[] = []): string[] {
  // A primeira palavra é o tipo do produto e fica mesmo quando é embalagem
  // ("POTE PLASUTIL 4L ...").
  const palavras = tokens(expandirDescricaoImagem(descricao).replace(MEDIDA, " ")).filter(
    (token, indice) => !CODIGO_GRADE.test(token) && (indice === 0 || !FORA_DA_CONSULTA.has(token)),
  );
  if (!palavras.length) return [];
  const completa = palavras.slice(0, MAX_PALAVRAS_CONSULTA).join(" ");
  const marcaNaDescricao = marca.filter((token) => palavras.includes(token));
  const tipo = palavras.filter((token) => !marcaNaDescricao.includes(token)).slice(0, 2);
  const curta = [...tipo, ...marcaNaDescricao].join(" ");
  const consultas = [completa];
  if (marcaNaDescricao.length && tipo.length && curta !== completa) consultas.push(curta);
  return consultas;
}
