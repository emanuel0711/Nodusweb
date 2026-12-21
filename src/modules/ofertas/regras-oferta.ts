/** Regras de negócio das ofertas: unidade, limite e conversão de fardos. */
import { normalizarTexto } from "@/shared/texto";

/** Extrai o primeiro número do limite sem perder casas decimais de Kg. */
export function extrairNumeroLimite(valor: unknown): number | null {
  if (valor == null || valor === "") return null;
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  const texto = String(valor).trim();
  if (!texto || /segunda\s+unidade|segunda\s+un|na\s+segunda/.test(normalizarTexto(texto)))
    return null;
  const numero = texto
    .replace(/\s/g, "")
    .replace(/,(?=\d)/, ".")
    .match(/\d+(?:\.\d+)?/)?.[0];
  const resultado = Number(numero);
  return Number.isFinite(resultado) ? resultado : null;
}

/**
 * Multiplicador padrão de um fardo aberto, em unidades avulsas.
 *
 * - Powerade: 6
 * - Cerveja 330ml (long neck): 24 (decisão de 2026-12-21, só para cerveja)
 * - Cerveja 473ml (latão): 12 (decisão do QA, só para cerveja: energético 473ml segue 6)
 * - Água 500ml: 12 (decisão do QA)
 * - Chopp 1L: 6
 * - Energético 473ml: 6
 * - Refri 3L: 6
 * - Refri 2L: 8
 * - Refri 1,5L: 6
 * - Refri 200ml: 12
 * - Latas (269ml, 350ml, 473ml...): 12
 * - Demais bebidas: 12
 */
export function unidadesPorFardo(nome: string): number {
  const texto = normalizarTexto(nome);
  if (/\bpowerade\b/.test(texto)) return 6;
  const ehCerveja = /\b(?:cerveja|cerv)\b/.test(texto);
  if (ehCerveja && /\b330\s?ml\b/.test(texto)) return 24;
  if (ehCerveja && /\b473\s?ml\b/.test(texto)) return 12;
  if (/\bagua\b/.test(texto) && /\b500\s?ml\b/.test(texto)) return 12;
  if (/\b(?:chopp|chope)\b/.test(texto) && /\b1\s?l\b|\b1000\s?ml\b/.test(texto)) return 6;
  if (
    /\benergetico\b|\bred horse\b|\bmonster\b|\bred bull\b/.test(texto) &&
    /\b473(?:\s?ml)?\b/.test(texto)
  )
    return 6;
  if (/\b3\s?l\b|\b3000\s?ml\b/.test(texto)) return 6;
  if (/\b2\s?l\b|\b2000\s?ml\b/.test(texto)) return 8;
  if (/\b1\s5\s?l\b|\b1500\s?ml\b/.test(texto)) return 6;
  if (/\b200\s?ml\b/.test(texto)) return 12;
  if (/\b(?:lata|latas|lt)\b|\b(?:269|310|330|350|355|473)\s?ml\b/.test(texto)) return 12;
  return 12;
}

/** Decide Kg primeiro pela unidade cadastrada e só depois por heurística. */
export function ehPorQuilo(
  nome: string,
  limiteTexto: string,
  codigoInterno: string,
  ean: string,
  unidadeCatalogo = "",
): boolean {
  const unidade = normalizarTexto(unidadeCatalogo);
  const texto = normalizarTexto(`${limiteTexto} ${nome}`);
  if (/^kg$|\bkg\b|quilograma|quilo|kilo/.test(unidade)) return true;
  if (
    /^un$|^und$|^unidade$|\bunidade\b|\bund\b|\bfardo\b|\bfd\b|\bcaixa\b|\bcx\b|\bpct\b/.test(
      unidade,
    )
  )
    return false;
  // "5 kg" é o peso da embalagem, não a unidade de venda.
  const nomeSemPeso = nome.replace(/\d+(?:[.,]\d+)?\s*(kg|g|ml|l)\b/gi, " ");
  if (
    /\bkg\b|\bkilo\b|\bquilo\b|\bquilograma\b|\bgranel\b|\bpeso\b/.test(
      normalizarTexto(nomeSemPeso),
    )
  )
    return true;
  if (/\d+(?:[.,]\d+)?\s*(kg|g|ml|l)\b/i.test(nome)) return false;
  // "LIMITE DE 06KG POR": o KG costuma vir colado ao número e o texto pode vir cortado.
  if (/(?:\b|\d)(?:kg|kilo|quilo|quilograma)s?\b/.test(normalizarTexto(limiteTexto))) return true;
  if (
    /\bfardo\b|\bfardos\b|\bfd\b|\bund\b|\bunidade\b|\bun\b|\bcx\b|\bcaixa\b|\bpct\b|\bpcte\b/.test(
      texto,
    )
  )
    return false;
  const interno = String(codigoInterno ?? "").trim();
  const barras = String(ean ?? "").replace(/\D/g, "");
  return !barras && /^\d{1,7}$/.test(interno);
}

/**
 * Ofertas "A CADA 100G" (também "CADA 100 G", "POR 100G"): a planilha pode trazer
 * o preço dessa fração, mas a exportação para o Clube precisa do preço por Kg.
 */
const FRACAO_DO_PRECO = /\b(?:a\s+)?(?:cada|por)\s+(\d{2,3})\s*(?:g|gr|grs|gramas)\b/i;

/** Gramas da fração de preço declarada no nome (100 em "A CADA 100G"), ou null. */
export function gramasDaFracaoDePreco(nome: string): number | null {
  const gramas = Number(normalizarTexto(nome).match(FRACAO_DO_PRECO)?.[1]);
  return Number.isInteger(gramas) && gramas > 0 && gramas < 1000 ? gramas : null;
}

/** Tira "A CADA 100G" do nome para o cruzamento: 100g é a fração do preço, não o tamanho. */
export function semFracaoDePreco(nome: string): string {
  return gramasDaFracaoDePreco(nome)
    ? normalizarTexto(nome).replace(FRACAO_DO_PRECO, " ").replace(/\s+/g, " ").trim()
    : nome;
}

/**
 * Decide se o preço de uma oferta "A CADA 100G" já é por Kg ou é da fração.
 *
 * Regra global (QA Clube do Horti, item 2): compara o preço com o preço por Kg
 * do catálogo e fica com a leitura mais próxima dele, em razão (log). Ex.: alho
 * a R$ 38,99/kg no catálogo: R$ 22,90 fica como está (já é por Kg); R$ 2,29
 * vira 2,29 x 10 = R$ 22,90/kg. O fator é 1000 / gramas e o resultado é
 * arredondado para centavos (Math.round), sem somar 0,09. Sem preço de
 * referência, mantém o valor e pede conferência (`duvida`).
 */
export function lerPrecoPorKg(
  preco: number | null,
  gramas: number,
  referenciaKg: number | null | undefined,
): { porFracao: boolean; duvida: boolean } {
  if (preco == null || preco <= 0) return { porFracao: false, duvida: false };
  if (referenciaKg == null || !(referenciaKg > 0)) return { porFracao: false, duvida: true };
  const fator = 1000 / gramas;
  const distancia = (valor: number) => Math.abs(Math.log(valor / referenciaKg));
  return { porFracao: distancia(preco * fator) < distancia(preco), duvida: false };
}

/** Converte o preço de uma fração (ex.: 100 g) para Kg, em centavos exatos. */
export function converterParaKg(preco: number | null, gramas: number): number | null {
  return preco == null ? null : Math.round(preco * (1000 / gramas) * 100) / 100;
}

export interface RegraOferta {
  porQuilo: boolean;
  unidade: "Kg" | "Unidade";
  limite: number | null;
}

/**
 * Aplica todas as regras de unidade e limite em um único ponto do sistema.
 * Um limite em fardos ("2 fardos", "1 cx") é convertido em unidades pelo
 * multiplicador do fardo; no fardo fechado (`unidadesFardo = 1`) não há conversão.
 */
export function aplicarRegras(
  nome: string,
  limiteBruto: unknown,
  codigoInterno: string,
  ean: string,
  unidadeCatalogo = "",
  /** Unidades do sistema por fardo; 1 quando o SKU é o fardo fechado. */
  unidadesFardo?: number,
): RegraOferta {
  const limiteTexto = String(limiteBruto ?? "").trim();
  const porQuilo = ehPorQuilo(nome, limiteTexto, codigoInterno, ean, unidadeCatalogo);
  const numero = extrairNumeroLimite(limiteTexto);
  if (numero == null) return { porQuilo, unidade: porQuilo ? "Kg" : "Unidade", limite: null };
  const normalizado = normalizarTexto(limiteTexto);
  const ehFardo = /\bfardo\b|\bfardos\b|\bfd\b|\bcaixa\b|\bcx\b/.test(normalizado);
  const limite = ehFardo ? numero * (unidadesFardo ?? unidadesPorFardo(nome)) : numero;
  return {
    porQuilo,
    unidade: porQuilo ? "Kg" : "Unidade",
    limite: porQuilo ? limite : Math.round(limite),
  };
}
