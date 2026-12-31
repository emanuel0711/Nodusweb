/**
 * Variantes (sabores, aromas, versões) dos produtos do catálogo vinculados a
 * uma oferta. Só apoia a edição do nome na aba Ofertas: nada aqui participa do
 * cruzamento com o catálogo, e o nome composto vira apenas o `nomeManual`.
 */
import type { Produto } from "@/modules/catalogo/catalogo";
import { codigoProduto } from "./codigos-oferta";
import { TAMANHO_MAXIMO_NOME, type Oferta } from "./processar-ofertas";

/** Embalagem no fim da descrição não é variante ("UVA PET" -> "UVA"). */
const SUFIXO_EMBALAGEM = /\s+(PET|GARRAFA|LATA|LT)$/i;

/** Mínimo de palavras em comum para tratar o começo como o "produto base". */
const MINIMO_PALAVRAS_EM_COMUM = 2;

interface VarianteVinculada {
  /** Códigos vinculados que têm esta descrição (o catálogo repete por EAN). */
  codigos: string[];
  /** Descrição completa do produto no catálogo. */
  descricao: string;
  /** Parte que distingue este produto dos outros vinculados (sabor, aroma...). */
  variante: string;
}

function mesmaPalavra(a: string, b: string): boolean {
  return a.localeCompare(b, "pt-BR", { sensitivity: "base" }) === 0;
}

/**
 * Para descrições distintas, devolve o que sobra de cada uma depois das palavras
 * iniciais em comum ("REFRIG FANTA 2L UVA" / "REFRIG FANTA 2L LARANJA" ->
 * "UVA" / "LARANJA"). Com menos de duas palavras em comum não há base
 * confiável, então devolve `null` e cada descrição vale por inteiro.
 */
export function variedadesDasDescricoes(descricoes: string[]): string[] | null {
  if (descricoes.length < 2) return null;
  const palavras = descricoes.map((descricao) => descricao.split(/\s+/));
  let emComum = 0;
  while (
    palavras.every(
      (partes) => partes[emComum] && mesmaPalavra(partes[emComum]!, palavras[0]![emComum]!),
    )
  ) {
    emComum++;
  }
  if (emComum < MINIMO_PALAVRAS_EM_COMUM) return null;
  return palavras.map((partes, indice) => {
    const variedade = partes.slice(emComum).join(" ").replace(SUFIXO_EMBALAGEM, "").trim();
    return variedade || descricoes[indice]!;
  });
}

/** Resumo curto de vários produtos encontrados, como mostrado na tabela. */
export function resumirProdutosEncontrados(nomes: string[]): string {
  const unicos = [...new Set(nomes.map((nome) => nome.trim()).filter(Boolean))];
  if (unicos.length <= 1) return unicos[0] || "Não encontrado";
  const variedades = variedadesDasDescricoes(unicos);
  if (!variedades) return unicos.join(" / ");
  return [...new Set(variedades)].join(" / ");
}

/** O que a oferta encontrou no catálogo, em uma linha. */
export function resumirProdutoDaOferta(
  oferta: Pick<Oferta, "codigos" | "nomesPorCodigo" | "encontrado">,
): string {
  const nomes = oferta.codigos
    .map((codigo) => oferta.nomesPorCodigo?.[codigo])
    .filter((nome): nome is string => Boolean(nome));
  return nomes.length ? resumirProdutosEncontrados(nomes) : oferta.encontrado || "Não encontrado";
}

/**
 * Produtos vinculados à oferta, um por descrição, na ordem dos códigos.
 * Códigos sem descrição conhecida no catálogo ficam de fora.
 */
export function variantesVinculadas(
  oferta: Pick<Oferta, "codigos" | "nomesPorCodigo">,
): VarianteVinculada[] {
  const porDescricao = new Map<string, string[]>();
  for (const codigo of oferta.codigos) {
    const descricao = oferta.nomesPorCodigo?.[codigo]?.trim();
    if (!descricao) continue;
    const codigos = porDescricao.get(descricao) ?? [];
    if (!codigos.includes(codigo)) codigos.push(codigo);
    porDescricao.set(descricao, codigos);
  }
  const descricoes = [...porDescricao.keys()];
  const variedades = variedadesDasDescricoes(descricoes);
  return descricoes.map((descricao, indice) => ({
    codigos: porDescricao.get(descricao)!,
    descricao,
    variante: variedades?.[indice] ?? descricao,
  }));
}

/**
 * Descrições do catálogo dos códigos pedidos, pelo mesmo código que o
 * cruzamento usa (EAN ou código interno, conforme a oferta é por quilo).
 * Serve para os códigos que a oferta guardou sem descrição (digitados à mão ou
 * vindos da memória de escolhas).
 */
export function descricoesDoCatalogo(
  catalogo: Produto[],
  codigos: string[],
  porQuilo: boolean,
): Record<string, string> {
  const procurados = new Set(codigos);
  const encontradas: Record<string, string> = {};
  for (const produto of catalogo) {
    const codigo = codigoProduto(produto, porQuilo);
    if (codigo && procurados.has(codigo) && !encontradas[codigo] && produto.description.trim())
      encontradas[codigo] = produto.description.trim();
  }
  return encontradas;
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Procura a variante como trecho inteiro do nome (sem casar "UVA" dentro de "UVAIA"). */
function padraoDaVariante(variante: string): RegExp {
  return new RegExp(`(^|[\\s/,])${escaparRegex(variante.trim())}(?=$|[\\s/,])`, "i");
}

export function nomeContemVariante(nome: string, variante: string): boolean {
  return Boolean(variante.trim()) && padraoDaVariante(variante).test(nome);
}

/** Junta espaços, tira separadores soltos nas pontas e respeita o tamanho máximo. */
function arrumarNome(nome: string): string {
  return nome
    .replace(/\s*\/\s*(\/\s*)+/g, " / ")
    .replace(/\s+/g, " ")
    .replace(/^[\s/,]+|[\s/,]+$/g, "")
    .slice(0, TAMANHO_MAXIMO_NOME);
}

/**
 * Tira a variante do nome levando junto o " / " que a ligava às outras, para
 * "UVA / LARANJA / LIMAO" sem LARANJA virar "UVA / LIMAO" e não "UVA / / LIMAO".
 */
function removerVariante(nome: string, variante: string): string {
  const trecho = escaparRegex(variante);
  const fim = "(?=$|[\\s/,])";
  const comBarraAntes = new RegExp(`\\s*/\\s*${trecho}${fim}`, "i");
  if (comBarraAntes.test(nome)) return nome.replace(comBarraAntes, "");
  const comBarraDepois = new RegExp(`(^|\\s)${trecho}\\s*/\\s*`, "i");
  if (comBarraDepois.test(nome)) return nome.replace(comBarraDepois, "$1");
  return nome.replace(padraoDaVariante(variante), "$1");
}

/**
 * Liga/desliga uma variante no nome em edição: se o nome já cita a variante,
 * ela sai; senão entra no fim, separada das outras variantes por " / " quando o
 * nome já termina com uma delas.
 */
export function alternarVarianteNoNome(
  nome: string,
  variante: string,
  todasAsVariantes: string[] = [],
): string {
  const alvo = variante.trim();
  if (!alvo) return nome;
  if (nomeContemVariante(nome, alvo)) return arrumarNome(removerVariante(nome, alvo));
  const terminaComVariante = todasAsVariantes.some(
    (outra) =>
      outra.trim() &&
      new RegExp(`(^|[\\s/,])${escaparRegex(outra.trim())}$`, "i").test(nome.trim()),
  );
  return arrumarNome(`${nome.trim()}${terminaComVariante ? " / " : " "}${alvo}`);
}

/** Acrescenta ao nome, separadas por " / ", as variantes que ele ainda não cita. */
export function comporNomeComVariantes(nome: string, variantes: string[]): string {
  return variantes.reduce(
    (atual, variante) =>
      nomeContemVariante(atual, variante)
        ? atual
        : alternarVarianteNoNome(atual, variante, variantes),
    nome,
  );
}
