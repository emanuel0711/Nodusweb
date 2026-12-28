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
 * - `Content-Security-Policy-Report-Only` (`montarCspRelatorio`): só relata no
 *   console do navegador o que uma CSP restritiva bloquearia; nada é bloqueado.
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

/**
 * Política em modo de relatório. `frame-ancestors` fica só na CSP aplicada,
 * porque os navegadores a ignoram aqui. O app não usa o realtime do Supabase;
 * se passar a usar, `connect-src` também precisa da origem `wss:`.
 */
export function montarCspRelatorio(enderecoSupabase: string): string {
  const origemSupabase = origemHttp(enderecoSupabase);
  // Não derruba as respostas: sem a origem, os acessos ao Supabase aparecem como violação.
  if (!origemSupabase)
    console.error("[Segurança] VITE_SUPABASE_URL inválida: Supabase fora do connect-src da CSP");
  return [
    ["connect-src", "'self'", origemSupabase],
    ["img-src", "'self'", "https:", "data:"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
  ]
    .map((diretiva) => diretiva.filter(Boolean).join(" "))
    .join("; ");
}

export function montarCabecalhosSeguranca(
  enderecoSupabase: string,
): Readonly<Record<string, string>> {
  return {
    ...CABECALHOS_SEGURANCA,
    "Content-Security-Policy-Report-Only": montarCspRelatorio(enderecoSupabase),
  };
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
