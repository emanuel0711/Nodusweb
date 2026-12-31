/**
 * Ofertas digitadas em texto livre dentro da lista: como reconhecê-las. Fica à
 * parte de `previa-texto.ts` para a tela não baixar o leitor de texto ao abrir.
 */
import type { Oferta } from "./processar-ofertas";

/** As linhas de planilha usam "linha-0", "linha-1"…; as digitadas nunca. */
const PREFIXO_ORIGEM = "texto-";

export function origemDigitada(lote: string, indice: number): string {
  return `${PREFIXO_ORIGEM}${lote}-${indice}`;
}

export function contarDigitadas(ofertas: readonly Pick<Oferta, "origemId">[]): number {
  return ofertas.filter(({ origemId }) => origemId?.startsWith(PREFIXO_ORIGEM)).length;
}
