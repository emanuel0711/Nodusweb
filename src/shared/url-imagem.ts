/**
 * Endereço de imagem aceito no catálogo: só http(s) absoluto. Outros esquemas
 * (javascript:, data:, file:) nunca são gravados nem exportados.
 */
export function urlImagemSegura(valor: unknown): string | null {
  const texto = String(valor ?? "").trim();
  if (!/^https?:\/\//i.test(texto)) return null;
  try {
    const url = new URL(texto);
    return url.protocol === "http:" || url.protocol === "https:" ? texto : null;
  } catch {
    return null;
  }
}
