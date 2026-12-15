import { normalizarTexto } from "@/shared/texto";
import type { CampoOferta } from "./tipos";

/**
 * Cabeçalhos conhecidos por campo, já no formato de `normalizarCabecalhoIngestao`.
 * "oferta" sozinho não está em nenhum: no modelo interno OFERTA é o preço
 * normal, mas em planilha de fornecedor costuma ser o promocional. Fica para o
 * conteúdo ou para o diálogo decidir.
 */
export const SINONIMOS: Record<CampoOferta, readonly string[]> = {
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
  ],
  precoClube: [
    "clube",
    "preco clube",
    "preco do clube",
    "preco promocional",
    "valor promocional",
    "preco por",
    "por",
    "promocao",
    "preco promocao",
    "club",
    "preco club",
  ],
  limite: [
    "limite",
    "limite por cpf",
    "limite por cliente",
    "limite cpf",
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

/** Nota de um cabeçalho para um campo: 1 = sinônimo exato, 0,7 = contém o sinônimo. */
export function notaDoCabecalho(cabecalho: unknown, campo: CampoOferta): number {
  const normalizado = normalizarCabecalhoIngestao(cabecalho);
  if (!normalizado) return 0;
  const tokens = new Set(normalizado.split(" "));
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
