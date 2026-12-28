import { buscarComDnsConferido } from "./conexao-segura";
import { baixarRespostaLimitada } from "./download-limitado";
import { urlExternaPermitida } from "@/shared/url-externa";
import type { MedidorBuscaImagem } from "./observabilidade-imagens";

/**
 * Requisições a sites externos da busca de imagens: no máximo
 * `MAX_POR_HOST` downloads simultâneos por site (nesta instância do servidor)
 * e nova tentativa com espera crescente quando o site responde 429 ou 503.
 */

export const MAX_POR_HOST = 2;
export const TENTATIVAS_PADRAO = 3;
const ESPERA_BASE_PADRAO_MS = 600;
const ESPERA_MAXIMA_MS = 4_000;
const STATUS_TRANSITORIOS = new Set([429, 503]);

type FilaHost = { ativos: number; aguardando: Array<() => void> };
const filas = new Map<string, FilaHost>();

function hostDe(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Executa `tarefa` respeitando o limite de requisições simultâneas do host. */
export async function comLimitePorHost<T>(url: string, tarefa: () => Promise<T>): Promise<T> {
  const host = hostDe(url);
  let fila = filas.get(host);
  if (!fila) {
    fila = { ativos: 0, aguardando: [] };
    filas.set(host, fila);
  }
  if (fila.ativos >= MAX_POR_HOST) {
    await new Promise<void>((liberar) => fila!.aguardando.push(liberar));
  } else {
    fila.ativos += 1;
  }
  try {
    return await tarefa();
  } finally {
    const proximo = fila.aguardando.shift();
    if (proximo) proximo();
    else {
      fila.ativos -= 1;
      if (fila.ativos === 0) filas.delete(host);
    }
  }
}

/** Ocupação atual do host (somente para testes e diagnóstico). */
export function ocupacaoHost(url: string): number {
  return filas.get(hostDe(url))?.ativos ?? 0;
}

export function statusTransitorio(status: number | null | undefined): boolean {
  return status != null && STATUS_TRANSITORIOS.has(status);
}

/** Espera antes da tentativa `tentativa` (1 = primeira repetição). */
export function esperaAntesDaTentativa(
  tentativa: number,
  esperaBaseMs: number,
  retryAfter: string | null,
): number {
  const segundos = Number(retryAfter);
  if (retryAfter && Number.isFinite(segundos) && segundos >= 0) {
    return Math.min(ESPERA_MAXIMA_MS, Math.round(segundos * 1000));
  }
  return Math.min(ESPERA_MAXIMA_MS, esperaBaseMs * 2 ** (tentativa - 1));
}

function esperar(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolver) => {
    if (signal?.aborted || ms <= 0) return resolver();
    const finalizar = () => {
      clearTimeout(relogio);
      signal?.removeEventListener("abort", finalizar);
      resolver();
    };
    const relogio = setTimeout(finalizar, ms);
    signal?.addEventListener("abort", finalizar, { once: true });
  });
}

export type OpcoesRequisicaoExterna = {
  timeoutMs: number;
  maxBytes: number;
  init?: RequestInit;
  medidor?: MedidorBuscaImagem | undefined;
  fonte?: string | undefined;
  tentativas?: number;
  esperaBaseMs?: number;
};

export type RespostaExterna = {
  resposta: Response | null;
  /** O site continuou respondendo 429/503 depois de todas as tentativas. */
  transitoria: boolean;
};

/**
 * Download limitado (tempo, bytes, SSRF) com limite por host e nova tentativa
 * em 429/503. Cada tentativa libera a vaga do host enquanto espera.
 */
export async function requisitarExterno(
  url: string,
  opcoes: OpcoesRequisicaoExterna,
): Promise<RespostaExterna> {
  const tentativas = Math.max(1, opcoes.tentativas ?? TENTATIVAS_PADRAO);
  const esperaBaseMs = opcoes.esperaBaseMs ?? ESPERA_BASE_PADRAO_MS;
  const signal = opcoes.init?.signal;

  for (let tentativa = 1; tentativa <= tentativas; tentativa += 1) {
    const resposta = await comLimitePorHost(url, () =>
      baixarRespostaLimitada(
        url,
        opcoes.timeoutMs,
        opcoes.maxBytes,
        opcoes.init,
        opcoes.medidor?.observarDownload(url, opcoes.fonte),
        // SSRF: recusa destinos internos, inclusive após redirecionamento ou pelo DNS.
        { validarUrl: urlExternaPermitida, buscar: buscarComDnsConferido },
      ),
    );
    if (!resposta || !statusTransitorio(resposta.status)) {
      return { resposta, transitoria: false };
    }
    if (tentativa === tentativas || signal?.aborted) {
      return { resposta, transitoria: true };
    }
    await esperar(
      esperaAntesDaTentativa(tentativa, esperaBaseMs, resposta.headers.get("retry-after")),
      signal,
    );
  }
  return { resposta: null, transitoria: false };
}
