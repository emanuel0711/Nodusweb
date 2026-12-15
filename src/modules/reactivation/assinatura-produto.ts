/**
 * Assinatura de um produto a partir da descrição escrita na planilha.
 *
 * Usa as mesmas funções do cruzamento com o catálogo (`codigos-oferta.ts`):
 * acentos, caixa, apelidos do varejo (ALIASES), "EXCETO ..." removido,
 * medidas convertidas (1L = 1000ml, 1,150G = 1150g) e variantes (ZERO,
 * COM GÁS, INTEGRAL...). Assim "Reativação" e "Ofertas" entendem a mesma
 * descrição do mesmo jeito, sem uma segunda normalização para manter.
 *
 * Só a descrição entra. A coluna EAN dessas planilhas traz o aviso de vigência
 * ("OFERTA DISPONIVEL DO DIA 10 ATÉ 13 DE DEZ"), não um código de barras, e
 * nunca é usada para comparar produtos.
 */
import { normalizarTexto } from "@/shared/texto";
import {
  medidas,
  separarVariantesOferta,
  tokensFamilia,
  variantesDoTexto,
  type Variante,
} from "@/modules/ofertas/codigos-oferta";

export interface AssinaturaProduto {
  /** Palavras que identificam o produto (tipo e marca), sem medidas nem variantes. */
  palavras: ReadonlySet<string>;
  /** Medidas em g, ml e un, normalizadas. */
  tamanhos: ReadonlySet<string>;
  /** Variantes do cruzamento com o catálogo mais os qualificadores "com X"/"sem X". */
  variantes: ReadonlySet<Variante | QualificadorComSem>;
}

/** "com_sal", "sem_lactose"...: o que o produto tem ou não tem. */
export type QualificadorComSem = `${"com" | "sem"}_${string}`;

/**
 * Palavras cujo "com"/"sem" já é variante do catálogo (COM GÁS, SEM ÁLCOOL,
 * SEM AÇÚCAR = ZERO). Repetir aqui faria "ZERO AÇÚCAR" e "SEM AÇÚCAR"
 * parecerem diferentes.
 */
const JA_SAO_VARIANTES = new Set(["gas", "alcool", "acucar"]);

/**
 * "COM SAL" e "SEM SAL" são produtos diferentes, mas "com" e "sem" ficam fora
 * das palavras do produto (`tokensFamilia` as ignora). Sem isto, a margarina
 * SEM SAL da sexta pegaria o preço da COM SAL da campanha. "COM E SEM SAL" e
 * "COM OU SEM SAL" listam os dois.
 */
export function qualificadoresComSem(descricao: string): Set<QualificadorComSem> {
  const texto = normalizarTexto(descricao).split(/\bexceto\b/)[0] ?? "";
  const resultado = new Set<QualificadorComSem>();
  const padrao = /\b(com|sem)\s+(?:(?:e|ou)\s+(com|sem)\s+)?([a-z]{3,})/g;
  for (const [, primeiro, segundo, palavra] of texto.matchAll(padrao)) {
    if (!primeiro || !palavra || JA_SAO_VARIANTES.has(palavra)) continue;
    resultado.add(`${primeiro as "com" | "sem"}_${palavra}`);
    if (segundo) resultado.add(`${segundo as "com" | "sem"}_${palavra}`);
  }
  return resultado;
}

/** "OU" liga alternativas ("PEDAÇO OU BIFE"); não é palavra do produto. */
const CONECTIVOS = new Set(["ou"]);

export function normalizarDescricaoProduto(descricao: string): AssinaturaProduto {
  return {
    palavras: new Set(tokensFamilia(descricao).filter((palavra) => !CONECTIVOS.has(palavra))),
    tamanhos: new Set(medidas(descricao)),
    variantes: new Set([...variantesDoTexto(descricao), ...qualificadoresComSem(descricao)]),
  };
}

/**
 * Formas de ler uma descrição de campanha: a descrição inteira e, quando ela
 * lista alternativas ("PEPSI 2L TRAD E ZERO", "PEDAÇO OU BIFE"), cada uma em
 * separado, com a mesma regra que a aba Ofertas usa para separar a linha da
 * sexta. Um item da sexta já separado ("PEPSI 2L zero") encontra a parte dele;
 * um item que ficou inteiro encontra a descrição inteira.
 */
export function assinaturasDaDescricao(descricao: string): AssinaturaProduto[] {
  const alternativas = separarVariantesOferta(descricao);
  const formas = alternativas.length > 1 ? [descricao, ...alternativas] : [descricao];
  return formas.map(normalizarDescricaoProduto);
}
