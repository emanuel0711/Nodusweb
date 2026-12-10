/** Utilitários puros para normalizar textos e ler números das planilhas. */

export function normalizarTexto(valor: string): string {
  return (valor ?? "")
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lê um número escrito numa planilha ("R$ 1.234,56", "10,99 / kg", 8.49).
 * Texto com mais de um número ("2 por 10,00") não vira número: antes os
 * dígitos eram colados e o preço virava 210.
 */
export function lerNumero(valor: unknown): number | null {
  if (valor == null || valor === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  // Milhar separado por espaço ("1 234,56") continua sendo um número só.
  const texto = String(valor).replace(/(\d) (?=\d{3}(?!\d))/g, "$1");
  const numeros = texto.match(/\d[\d.,]*/g);
  if (numeros?.length !== 1) return null;
  const [numero] = numeros;
  const posicao = texto.indexOf(numero);
  // Sinal antes ("-5", "R$ -5", "- R$ 5") ou depois ("5-", como alguns ERPs).
  const negativo =
    /-\s*(?:r\$\s*)?$/i.test(texto.slice(0, posicao)) ||
    /^\s*-/.test(texto.slice(posicao + numero.length));
  const limpo = numero.replace(/\.(?=\d{3}\b)/g, "").replace(",", ".");
  const resultado = Number(limpo);
  if (!Number.isFinite(resultado)) return null;
  return negativo ? -resultado : resultado;
}

/** Preço e custo: como `lerNumero`, mas valor negativo não é preço. */
export function lerPreco(valor: unknown): number | null {
  const numero = lerNumero(valor);
  return numero != null && numero < 0 ? null : numero;
}
