import { normalizarTexto } from "@/shared/texto";
import type { CampoOferta } from "./tipos";

/**
 * Cabeçalhos conhecidos por campo, já no formato de `normalizarCabecalhoIngestao`.
 * "oferta" sozinho não está em nenhum: no modelo interno OFERTA é o preço
 * normal, mas em planilha de fornecedor costuma ser o promocional. Fica para o
 * conteúdo ou para o diálogo decidir.
 */
const SINONIMOS: Record<CampoOferta, readonly string[]> = {
  nome: [
    "produto",
    "descricao",
    "descricao do produto",
    "nome do produto",
    "nome",
    "item",
    "mercadoria",
    "artigo",
    "produtos",
  ],
  precoNormal: [
    "preco normal",
    "preco de",
    "de",
    "preco",
    "precos",
    "valor",
    "preco regular",
    "preco tabela",
    "preco varejo",
    "preco original",
    "preco sem desconto",
    "valor normal",
    "venda",
    "preco venda",
    "preco de venda",
    "normal",
    "antes",
    "preco antes",
    "preco cheio",
    "tabela",
  ],
  precoClube: [
    "clube",
    "clubes",
    "preco clube",
    "preco clubes",
    "precos clube",
    "precos clubes",
    "preco para clube",
    "preco para clubes",
    "precos para clube",
    "precos para clubes",
    "preco do clube",
    "preco promocional",
    "valor promocional",
    "preco por",
    "por",
    "promocao",
    "preco promocao",
    "club",
    "preco club",
    "socio",
    "preco socio",
    "cartao",
    "preco cartao",
    "fidelidade",
    "preco fidelidade",
    "app",
    "preco app",
    "agora",
    "preco agora",
  ],
  limite: [
    "limite",
    "limite por cpf",
    "limite por cliente",
    "limite cpf",
    "limite clube",
    "limite clubes",
    "qtd max",
    "quantidade maxima",
    "max por cliente",
    "maximo por cliente",
  ],
  ean: ["ean", "ean13", "gtin", "codigo de barras", "cod barras", "cod de barras"],
  codigoInterno: [
    "codigo interno",
    "cod interno",
    "sku",
    "plu",
    "codigo balanca",
    "codigo da balanca",
  ],
  observacao: ["obs", "observacao", "observacoes", "detalhes", "detalhe"],
  // Reconhecida pelo conteúdo (`lerPrecosRotulados`), nunca pelo nome da coluna.
  textoComPrecos: [],
};

/**
 * Normaliza um cabeçalho: sem acento, minúsculo, pontuação, espaço não
 * separável e quebra de linha viram um espaço só.
 */
export function normalizarCabecalhoIngestao(valor: unknown): string {
  return normalizarTexto(String(valor ?? ""));
}

/**
 * Abreviações comuns em cabeçalho, trocadas pela palavra inteira só para dar
 * nota ("VLR CLUBE" = "valor clube", "P. NORMAL" = "preco normal", "DESCR" =
 * "descricao"). A assinatura do layout salvo continua usando o cabeçalho sem
 * expandir, para os layouts já salvos seguirem valendo.
 */
const ABREVIACOES: Readonly<Record<string, string>> = {
  vlr: "valor",
  pr: "preco",
  p: "preco",
  desc: "descricao",
  descr: "descricao",
};

/** Cabeçalho normalizado, sem "R$" e com as abreviações por extenso. */
export function cabecalhoExpandido(cabecalho: unknown): string {
  const semMoeda = String(cabecalho ?? "").replace(/r\s*\$/gi, " ");
  const tokens = normalizarCabecalhoIngestao(semMoeda).split(" ");
  // "P" ou "PR" sozinhos não dizem preço; "P. CLUBE" diz.
  return tokens
    .map((token) => (token.length > 2 || tokens.length > 1 ? (ABREVIACOES[token] ?? token) : token))
    .join(" ");
}

/** Colunas de gestão: "PREÇO DE CUSTO" não é preço de oferta, nem "LIMITE CLUBES". */
const NAO_E_PRECO = /\b(?:custo|custos|markup|mkp|margem|lucro|limite)\b/;

/** Nota de um cabeçalho para um campo: 1 = sinônimo exato, 0,7 = contém o sinônimo. */
export function notaDoCabecalho(cabecalho: unknown, campo: CampoOferta): number {
  // Célula com valor de preço ("... NORMAL 3,49 SÓCIO 2,99") é dado, não cabeçalho.
  if (/\d,\d{2}(?!\d)/.test(String(cabecalho ?? ""))) return 0;
  const normalizado = cabecalhoExpandido(cabecalho);
  if (!normalizado) return 0;
  if ((campo === "precoNormal" || campo === "precoClube") && NAO_E_PRECO.test(normalizado))
    return 0;
  const lista = normalizado.split(" ");
  // Cabeçalho é curto; frase longa é descrição de produto com uma palavra igual.
  if (lista.length > 6) return 0;
  const tokens = new Set(lista);
  let nota = 0;
  for (const sinonimo of SINONIMOS[campo]) {
    if (normalizado === sinonimo) return 1;
    const partes = sinonimo.split(" ");
    // Sinônimo curto ("de", "por", "obs") só vale exato.
    const longo = partes.length > 1 || sinonimo.length >= 4;
    if (longo && partes.every((parte) => tokens.has(parte))) nota = 0.7;
  }
  return nota;
}
