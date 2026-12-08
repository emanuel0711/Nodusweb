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
  if (/\b(?:chopp|chope)\b/.test(texto) && /\b1\s?l\b|\b1000\s?ml\b/.test(texto)) return 6;
  if (/\benergetico\b|\bred horse\b|\bmonster\b|\bred bull\b/.test(texto) && /\b473\b/.test(texto))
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
  if (/\bkg\b|\bkilo\b|\bquilo\b|\bquilograma\b/.test(normalizarTexto(limiteTexto))) return true;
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
