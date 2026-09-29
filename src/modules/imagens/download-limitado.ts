/** Limita tempo e memória durante todo o download, inclusive após os cabeçalhos. */
export async function baixarRespostaLimitada(
  url: string,
  timeoutMs: number,
  maxBytes: number,
  init?: RequestInit,
): Promise<Response | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const signal = init?.signal
    ? AbortSignal.any([controller.signal, init.signal])
    : controller.signal;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const resposta = await fetch(url, { ...init, signal, redirect: "follow" });
    if (Number(resposta.headers.get("content-length")) > maxBytes) {
      await resposta.body?.cancel();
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
        if (tamanho > maxBytes) {
          await reader.cancel();
          return null;
        }
        partes.push(value);
      }
    }
    if (signal.aborted) return null;
    const corpo = new Uint8Array(tamanho);
    let posicao = 0;
    for (const parte of partes) {
      corpo.set(parte, posicao);
      posicao += parte.byteLength;
    }
    return new Response(resposta.body === null ? null : corpo, {
      status: resposta.status,
      statusText: resposta.statusText,
      headers: resposta.headers,
    });
  } catch {
    return null;
  } finally {
    reader?.releaseLock();
    clearTimeout(timeout);
  }
}
