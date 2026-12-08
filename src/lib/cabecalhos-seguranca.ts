/**
 * Cabeçalhos HTTP de segurança aplicados a toda resposta do servidor (SSR e
 * server functions), em `src/server.ts`.
 *
 * - `X-Frame-Options` + `frame-ancestors`: impedem que o app seja aberto num
 *   iframe de outro site (clickjacking sobre login, importação ou exclusão).
 * - `X-Content-Type-Options: nosniff`: o navegador não "adivinha" o tipo de
 *   um arquivo, evitando executar como script algo servido como texto/imagem.
 * - `Referrer-Policy`: não vaza caminho e query string (que podem conter
 *   `?aceite=` ou `?reset=1`) para sites externos.
 * - `Permissions-Policy`: o app não usa câmera, microfone nem localização.
 *
 * Uma CSP completa (`script-src`, `img-src`) não é aplicada aqui: as imagens
 * vêm de domínios arbitrários e o Supabase usa hosts configuráveis, então uma
 * política restritiva precisa ser desenhada e testada no navegador à parte.
 * Cabeçalhos já definidos pela resposta são mantidos.
 */
export const CABECALHOS_SEGURANCA: Readonly<Record<string, string>> = {
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

/** Devolve uma resposta com os cabeçalhos de segurança, sem sobrescrever os existentes. */
export function aplicarCabecalhosSeguranca(resposta: Response): Response {
  const faltando = Object.entries(CABECALHOS_SEGURANCA).filter(
    ([nome]) => !resposta.headers.has(nome),
  );
  if (!faltando.length) return resposta;
  try {
    for (const [nome, valor] of faltando) resposta.headers.set(nome, valor);
    return resposta;
  } catch {
    // Cabeçalhos imutáveis (ex.: resposta vinda de fetch): copia a resposta.
    const headers = new Headers(resposta.headers);
    for (const [nome, valor] of faltando) headers.set(nome, valor);
    return new Response(resposta.body, {
      status: resposta.status,
      statusText: resposta.statusText,
      headers,
    });
  }
}
