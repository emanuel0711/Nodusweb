/** Preços da oferta como aparecem na tabela (preço normal e preço Clube). */
import type { Oferta } from "./processar-ofertas";

const REAIS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "R$ 4,09"; traço quando a planilha não trouxe o preço. */
export function formatarPreco(valor: number | null | undefined): string {
  return valor != null && Number.isFinite(valor) ? REAIS.format(valor) : "—";
}

/**
 * Preço Clube igual ou maior que o normal: a oferta não dá desconto, quase
 * sempre erro de digitação ou colunas trocadas na planilha. Só sinaliza; não
 * bloqueia a exportação. Sem um dos preços não há comparação (a falta do preço
 * Clube já é tratada por `semPrecoClube`).
 */
export function clubeSemDesconto(oferta: Pick<Oferta, "preco" | "precoClube">): boolean {
  const { preco, precoClube } = oferta;
  return preco != null && precoClube != null && preco > 0 && precoClube > 0 && precoClube >= preco;
}
