/** Identificadores permanecem texto para preservar zeros à esquerda. */
export function limparEan(valor: unknown): string {
  return String(valor ?? "").replace(/\D/g, "");
}
export function limparCodigo(valor: unknown): string {
  return String(valor ?? "")
    .trim()
    .replace(/\.0+$/, "");
}
/**
 * Lê um código de produto da planilha do ERP (coluna "Código" ou "Código 2").
 * Aceita qualquer quantidade de dígitos (PLU, EAN-8, UPC-12, EAN-13, DUN-14)
 * e preserva zeros à esquerda. Marcas do ERP antes ou depois do número
 * ("-789...", "AD789...", "789... H") e ".0" saem, como antes.
 * Devolve vazio para o que não é um código confiável:
 * - notação científica ("7,89284E+12"): o Excel já perdeu dígitos;
 * - letras no meio dos dígitos ("210201PBA063102"): referência, não código;
 * - texto sem dígitos ("SACOLA POSTO VA").
 */
export function lerCodigoProduto(valor: unknown): string {
  if (typeof valor === "number")
    return Number.isSafeInteger(valor) && valor >= 0 ? String(valor) : "";
  const texto = String(valor ?? "")
    .trim()
    .replace(/\.0+$/, "");
  if (/\d[.,]?\d*e[+-]?\d/i.test(texto)) return "";
  if (/\d[^\d]*[a-z][^\d]*\d/i.test(texto)) return "";
  return limparEan(texto);
}

/** Separa uma célula com vários códigos ("A; B") e descarta os inválidos. */
export function lerCodigosProduto(valor: unknown): string[] {
  if (typeof valor === "number") return [lerCodigoProduto(valor)].filter(Boolean);
  return [
    ...new Set(
      String(valor ?? "")
        // "7,89284E+12" não pode virar "7" e "89284E+12" na separação por vírgula.
        .replace(/\d+(?:[.,]\d+)?e[+-]?\d+/gi, ";")
        .split(/[;,|\n]+/)
        .map(lerCodigoProduto)
        .filter(Boolean),
    ),
  ];
}

/** GTIN com dígito verificador correto (EAN-8, UPC-12, EAN-13, DUN-14). */
export function gtinValido(codigo: string): boolean {
  if (![8, 12, 13, 14].includes(codigo.length) || !/^\d+$/.test(codigo)) return false;
  const digitos = codigo.split("").map(Number);
  const verificador = digitos.pop();
  let soma = 0;
  let peso = 3;
  for (let indice = digitos.length - 1; indice >= 0; indice -= 1) {
    soma += digitos[indice]! * peso;
    peso = peso === 3 ? 1 : 3;
  }
  return (10 - (soma % 10)) % 10 === verificador;
}

/**
 * Código usado na busca de imagem por GTIN: o principal quando ele é um GTIN
 * público; senão o primeiro do "Código 2" que seja (ex.: PLU na coluna B e
 * EAN-13 no "Código 2"). EAN-13 com prefixo 2 é de uso interno (balança).
 */
export function codigoParaBuscaImagem(ean: string | null, adicionais: string[] = []): string {
  const codigos = [ean ?? "", ...adicionais].map(limparEan);
  return codigos.find((c) => gtinValido(c) && !/^2\d{12}$/.test(c)) ?? codigos[0] ?? "";
}
