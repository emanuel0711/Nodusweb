/** Preços da oferta como aparecem na tabela (preço normal e preço Clube). */
import { lerPreco } from "@/shared/texto";

const REAIS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "R$ 4,09"; traço quando a planilha não trouxe o preço. */
export function formatarPreco(valor: number | null | undefined): string {
  return valor != null && Number.isFinite(valor) ? REAIS.format(valor) : "—";
}

/** Como o preço Clube se compara ao da oferta quando não há desconto. */
export type SituacaoPrecoClube = "igual" | "maior";

/** Textos do aviso: curto para a coluna estreita da tabela, completo para o modal. */
export const AVISOS_PRECO_CLUBE: Record<SituacaoPrecoClube, { curto: string; completo: string }> = {
  igual: { curto: "Clube = oferta", completo: "Igual ao preço da oferta" },
  maior: { curto: "Clube > oferta", completo: "Maior que o preço da oferta" },
};

/** Preço em centavos inteiros, para a comparação não depender de casas binárias. */
function emCentavos(valor: unknown): number | null {
  const preco = lerPreco(valor);
  return preco == null ? null : Math.round(preco * 100);
}

/**
 * Preço Clube igual ou maior que o da oferta: não há desconto, quase sempre
 * erro de digitação ou colunas trocadas na planilha. Só sinaliza; não bloqueia
 * a exportação. Sem um dos preços (ausente ou zerado) não há comparação: a
 * falta do preço Clube já é tratada por `semPrecoClube`.
 */
export function situacaoPrecoClube(oferta: {
  preco?: number | string | null;
  precoClube?: number | string | null;
}): SituacaoPrecoClube | null {
  const preco = emCentavos(oferta.preco);
  const precoClube = emCentavos(oferta.precoClube);
  if (preco == null || precoClube == null || preco <= 0 || precoClube <= 0) return null;
  if (precoClube === preco) return "igual";
  return precoClube > preco ? "maior" : null;
}
