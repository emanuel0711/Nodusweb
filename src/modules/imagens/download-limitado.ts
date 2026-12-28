export type ResultadoDownloadLimitado = {
  estado: "sucesso" | "timeout" | "cancelado" | "limite" | "bloqueado" | "erro";
  duracaoMs: number;
  bytesRecebidos: number;
  statusHttp: number | null;
};

/** Lançado por `buscar` quando o destino da conexão não é permitido. */
export class DestinoRecusadoError extends Error {
  constructor() {
    super("O endereço resolve para uma rede interna.");
    this.name = "DestinoRecusadoError";
  }
}

/** Opções de segurança do download. */
export type OpcoesDownloadLimitado = {
  /**
   * Validação aplicada à URL inicial e a cada destino de redirecionamento.
   * Quando informada, os redirecionamentos passam a ser seguidos manualmente
   * para que um 302 não leve o servidor a um endereço interno (SSRF).
   * Retornar `false` interrompe o download com estado `"bloqueado"`.
   */
  validarUrl?: (url: string) => boolean;
  /** Máximo de redirecionamentos seguidos quando `validarUrl` está ativo. Padrão: 5. */
  maxRedirecionamentos?: number;
  /**
   * Faz cada requisição quando `validarUrl` está ativo. Padrão: `fetch`.
   * URLs de terceiros usam `buscarComDnsConferido`, que confere o IP na conexão.
   */
  buscar?: (url: string, init: RequestInit) => Promise<Response>;
};

const STATUS_REDIRECIONAMENTO = new Set([301, 302, 303, 307, 308]);

/**
 * Faz o fetch seguindo redirecionamentos manualmente e validando cada destino.
 * Retorna `null` quando algum destino é recusado ou há redirecionamentos demais.
 */
async function buscarComRedirecionamentoValidado(
  url: string,
  init: RequestInit,
  validarUrl: (url: string) => boolean,
  maxRedirecionamentos: number,
  buscar: NonNullable<OpcoesDownloadLimitado["buscar"]>,
): Promise<Response | null> {
  let atual = url;
  for (let salto = 0; salto <= maxRedirecionamentos; salto++) {
    if (!validarUrl(atual)) return null;
    const resposta = await buscar(atual, { ...init, redirect: "manual" });
    const destino = resposta.headers.get("location");
    if (!STATUS_REDIRECIONAMENTO.has(resposta.status) || !destino) return resposta;
    await resposta.body?.cancel();
    atual = new URL(destino, atual).href;
  }
  return null;
}

/**
 * Limita tempo e memória durante todo o download, inclusive após os cabeçalhos.
 *
 * Retorna `null` (e informa o motivo em `observar`) quando o download expira,
 * é cancelado, passa de `maxBytes`, falha na rede ou, com `opcoes.validarUrl`,
 * quando a URL, um redirecionamento ou o DNS aponta para um destino recusado.
 */
export async function baixarRespostaLimitada(
  url: string,
  timeoutMs: number,
  maxBytes: number,
  init?: RequestInit,
  observar?: (resultado: ResultadoDownloadLimitado) => void,
  opcoes: OpcoesDownloadLimitado = {},
): Promise<Response | null> {
  const inicio = globalThis.performance?.now() ?? Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const signal = init?.signal
    ? AbortSignal.any([controller.signal, init.signal])
    : controller.signal;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let estado: ResultadoDownloadLimitado["estado"] = "erro";
  let bytesRecebidos = 0;
  let statusHttp: number | null = null;
  try {
    const resposta = opcoes.validarUrl
      ? await buscarComRedirecionamentoValidado(
          url,
          { ...init, signal },
          opcoes.validarUrl,
          opcoes.maxRedirecionamentos ?? 5,
          opcoes.buscar ?? fetch,
        )
      : await fetch(url, { ...init, signal, redirect: "follow" });
    if (!resposta) {
      estado = "bloqueado";
      return null;
    }
    statusHttp = resposta.status;
    if (Number(resposta.headers.get("content-length")) > maxBytes) {
      await resposta.body?.cancel();
      estado = "limite";
      return null;
    }
    reader = resposta.body?.getReader();
    const partes: Uint8Array[] = [];
    let tamanho = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        tamanho += value.byteLength;
        bytesRecebidos = tamanho;
        if (tamanho > maxBytes) {
          await reader.cancel();
          estado = "limite";
          return null;
        }
        partes.push(value);
      }
    }
    if (signal.aborted) {
      estado = init?.signal?.aborted ? "cancelado" : "timeout";
      return null;
    }
    const corpo = new Uint8Array(tamanho);
    let posicao = 0;
    for (const parte of partes) {
      corpo.set(parte, posicao);
      posicao += parte.byteLength;
    }
    estado = "sucesso";
    return new Response(resposta.body === null ? null : corpo, {
      status: resposta.status,
      statusText: resposta.statusText,
      headers: resposta.headers,
    });
  } catch (erro) {
    if (init?.signal?.aborted) estado = "cancelado";
    else if (controller.signal.aborted) estado = "timeout";
    else estado = erro instanceof DestinoRecusadoError ? "bloqueado" : "erro";
    return null;
  } finally {
    reader?.releaseLock();
    clearTimeout(timeout);
    observar?.({
      estado,
      duracaoMs: Math.max(0, Math.round((globalThis.performance?.now() ?? Date.now()) - inicio)),
      bytesRecebidos,
      statusHttp,
    });
  }
}
