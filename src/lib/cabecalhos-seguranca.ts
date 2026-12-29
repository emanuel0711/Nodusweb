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
 * - `Content-Security-Policy-Report-Only`: só relata no console do navegador o
 *   que uma CSP restritiva bloquearia; nada é bloqueado. É o único que muda a
 *   cada requisição, por causa do nonce.
 *
 * Cabeçalhos já definidos pela resposta são mantidos.
 */
const CABECALHOS_SEGURANCA: Readonly<Record<string, string>> = {
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

function origemHttp(endereco: string): string | null {
  if (!URL.canParse(endereco)) return null;
  const { protocol, origin } = new URL(endereco);
  return protocol === "https:" || protocol === "http:" ? origin : null;
}

/** Nonce da CSP: 128 bits aleatórios em base64, um por requisição. */
export function gerarNonceCsp(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/**
 * Prepara os cabeçalhos uma vez, na subida do servidor, e devolve a função que
 * os completa com o nonce de cada requisição.
 *
 * - `style-src 'unsafe-inline'`: Sonner e react-remove-scroll inserem `<style>`
 *   e o React grava atributos `style`, sem nonce.
 * - `img-src https: data:`: as imagens do catálogo vêm de muitos sites.
 * - `connect-src`: o app não usa o realtime do Supabase; se passar a usar, falta
 *   a origem `wss:`.
 * - `frame-ancestors` fica só na CSP aplicada: os navegadores a ignoram aqui.
 * - `previaVercel`: libera a barra de ferramentas que a Vercel injeta nas prévias.
 */
export function prepararCabecalhosSeguranca(
  enderecoSupabase: string,
  previaVercel: boolean,
): (nonce: string) => Readonly<Record<string, string>> {
  const origemSupabase = origemHttp(enderecoSupabase);
  // Não derruba as respostas: sem a origem, os acessos ao Supabase aparecem como violação.
  if (!origemSupabase)
    console.error("[Segurança] VITE_SUPABASE_URL inválida: Supabase fora do connect-src da CSP");
  const naPrevia = (...origens: string[]) => (previaVercel ? origens : []);

  return (nonce) => ({
    ...CABECALHOS_SEGURANCA,
    "Content-Security-Policy-Report-Only": [
      ["default-src", "'self'"],
      ["script-src", "'self'", `'nonce-${nonce}'`, ...naPrevia("https://vercel.live")],
      ["style-src", "'self'", "'unsafe-inline'", ...naPrevia("https://vercel.live")],
      [
        "connect-src",
        "'self'",
        ...(origemSupabase ? [origemSupabase] : []),
        ...naPrevia("https://vercel.live", "wss://ws-us3.pusher.com"),
      ],
      ["img-src", "'self'", "https:", "data:", ...naPrevia("blob:")],
      ["font-src", "'self'", ...naPrevia("https://vercel.live", "https://assets.vercel.com")],
      ["frame-src", previaVercel ? "https://vercel.live" : "'none'"],
      ["form-action", "'self'"],
      ["object-src", "'none'"],
      ["base-uri", "'self'"],
    ]
      .map((diretiva) => diretiva.join(" "))
      .join("; "),
  });
}

/** Devolve uma resposta com os cabeçalhos de segurança, sem sobrescrever os existentes. */
export function aplicarCabecalhosSeguranca(
  resposta: Response,
  cabecalhos: Readonly<Record<string, string>>,
): Response {
  const faltando = Object.entries(cabecalhos).filter(([nome]) => !resposta.headers.has(nome));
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
