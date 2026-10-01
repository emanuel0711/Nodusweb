export type ResultadoDownloadLimitado = {
  estado: "sucesso" | "timeout" | "cancelado" | "limite" | "erro";
  duracaoMs: number;
  bytesRecebidos: number;
  statusHttp: number | null;
};

/** Limita tempo e memória durante todo o download, inclusive após os cabeçalhos. */
export async function baixarRespostaLimitada(
  url: string,
  timeoutMs: number,
  maxBytes: number,
  init?: RequestInit,
  observar?: (resultado: ResultadoDownloadLimitado) => void,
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
    const resposta = await fetch(url, { ...init, signal, redirect: "follow" });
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
  } catch {
    estado = init?.signal?.aborted ? "cancelado" : controller.signal.aborted ? "timeout" : "erro";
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
