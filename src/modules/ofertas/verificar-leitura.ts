/**
 * Conferência de cada linha lida da planilha ("Verificar leitura").
 *
 * Não muda preço, código nem cruzamento: só aponta leituras que parecem
 * erradas (coluna trocada, preço ou limite no nome, preço em centavos, limite estranho) para o
 * usuário conferir. Não bloqueia a exportação; "Revisado manualmente" tira o
 * aviso.
 */
import { temLimiteRepetido } from "@/modules/planilhas/ingestao/tipos";
import { situacaoPrecoClube } from "./precos";
import type { Oferta } from "./processar-ofertas";

/** Clube abaixo desta fração do normal costuma ser coluna trocada (ex.: economia). */
export const FRACAO_MINIMA_CLUBE = 0.3;
/** Maior limite por cliente que ainda parece de verdade (fardos já convertidos). */
const LIMITE_MAXIMO_PLAUSIVEL = 300;

/** Valor com cara de preço ("19,99", "R$ 5"); "1,150G" e "2,01KG" são tamanho. */
const PRECO_NO_NOME = /(?<![\d.,])\d{1,5},\d{2}(?![\d.,a-z])|r\s*\$/i;

/** "LIM 6", "LIMITE 3UND", "6 UND POR CPF" escritos no nome: o motor não lê limite dali. */
const LIMITE_NO_NOME =
  /\b(?:lim|limite)\b\.?\s*:?\s*(?:de\s+)?\d|\b(?:por|p\/)\s*(?:cpf|cliente)\b|\bcpf\b/i;

/** Preço inteiro a partir deste valor costuma ser centavos sem a vírgula (1899 = 18,99). */
const INTEIRO_SUSPEITO = 100;

export type ItemLeitura = Pick<
  Oferta,
  | "nome"
  | "nomeManual"
  | "preco"
  | "precoClube"
  | "limite"
  | "limiteBruto"
  | "porQuilo"
  | "linhaOrigem"
>;

export function motivosLeitura(item: ItemLeitura): string[] {
  const motivos: string[] = [];
  const { preco, precoClube } = item;
  if (precoClube != null && precoClube > 0 && preco != null && preco > 0) {
    if (situacaoPrecoClube(item) === "maior") motivos.push("Clube maior que o preço normal.");
    else if (precoClube < FRACAO_MINIMA_CLUBE * preco)
      motivos.push("Clube abaixo de 30% do preço normal.");
  }
  const precos = [preco, precoClube].filter((valor) => valor != null);
  if (
    precos.length &&
    precos.every((valor) => Number.isInteger(valor) && valor >= INTEIRO_SUSPEITO)
  )
    motivos.push("Preço sem centavos: confira se falta a vírgula.");
  const nome = (item.nomeManual ?? item.nome).trim();
  if (nome.split(/\s+/).filter(Boolean).length < 2) motivos.push("Nome com uma palavra só.");
  if (PRECO_NO_NOME.test(nome)) motivos.push("Nome com preço dentro.");
  if (LIMITE_NO_NOME.test(nome)) motivos.push("Nome com limite dentro.");
  if (/[\r\n]/.test(nome)) motivos.push("Nome com quebra de linha: pode ter mais de um produto.");
  if (temLimiteRepetido(item.linhaOrigem))
    motivos.push("Limite de célula mesclada: confira se vale para cada item.");
  const limite = item.limite;
  if (limite == null) {
    if (/\d/.test(item.limiteBruto ?? "")) motivos.push("Limite não lido.");
  } else if (
    !(limite > 0) ||
    limite > LIMITE_MAXIMO_PLAUSIVEL ||
    (!item.porQuilo && !Number.isInteger(limite))
  )
    motivos.push("Limite fora do comum.");
  return motivos;
}

export function precisaVerificarLeitura(item: ItemLeitura): boolean {
  return motivosLeitura(item).length > 0;
}

/** Resumo da importação: quantas linhas, o que ficou de fora e o que conferir. */
export interface ResumoLeitura {
  /** Linhas da planilha que viraram oferta (antes de separar variantes). */
  linhasLidas: number;
  /** Títulos de seção tirados antes do cruzamento. */
  secoes: string[];
  /** Linhas com número na célula de preço que não virou preço. */
  precosIlegiveis: number;
  /** Ofertas com algum motivo de "Verificar leitura". */
  duvidosas: number;
}

export function textoResumoLeitura(resumo: ResumoLeitura): string {
  const partes = [`${resumo.linhasLidas} linha(s) lida(s)`];
  if (resumo.secoes.length) partes.push(`${resumo.secoes.length} título(s) de seção ignorado(s)`);
  if (resumo.precosIlegiveis) partes.push(`${resumo.precosIlegiveis} com preço ilegível`);
  if (resumo.duvidosas) partes.push(`${resumo.duvidosas} para verificar a leitura`);
  return partes.join(" · ");
}

export function resumoTemAviso(resumo: ResumoLeitura): boolean {
  return Boolean(resumo.secoes.length || resumo.precosIlegiveis || resumo.duvidosas);
}
