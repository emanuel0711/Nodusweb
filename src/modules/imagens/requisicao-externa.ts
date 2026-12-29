import { buscarComDnsConferido } from "./conexao-segura";
import { baixarRespostaLimitada, type ResultadoDownloadLimitado } from "./download-limitado";
import { urlExternaPermitida } from "@/shared/url-externa";
import type { MedidorBuscaImagem } from "./observabilidade-imagens";

/**
 * Requisições a sites externos da busca de imagens: no máximo
 * `MAX_POR_HOST` downloads simultâneos por site (nesta instância do servidor)
 * e uma nova tentativa curta quando o site responde 429 ou 503. Esperas longas
 * ficam com a fila (`ritmo-varejista.ts`), que pausa o lote inteiro.
 */

export const MAX_POR_HOST = 2;
const TENTATIVAS_PADRAO = 2;
const ESPERA_BASE_PADRAO_MS = 600;
const ESPERA_MAXIMA_MS = 4_000;
const STATUS_LIMITE = new Set([429, 503]);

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

/** O site pediu para diminuir o ritmo: vale tentar de novo depois de esperar. */
export function statusDeLimite(status: number | null | undefined): boolean {
  return status != null && STATUS_LIMITE.has(status);
}

/**
 * O site não respondeu à pergunta (recusa, limite ou erro dele). Não prova que
 * a imagem não existe, ao contrário do 404.
 */
export function statusTemporario(status: number): boolean {
  return status === 403 || status === 408 || status === 429 || status >= 500;
}

/** `Retry-After` em milissegundos: segundos ou data HTTP. `null` se ausente ou inválido. */
export function lerRetryAfter(valor: string | null, agora = Date.now()): number | null {
  const texto = valor?.trim();
  if (!texto) return null;
  if (/^\d+$/.test(texto)) return Number(texto) * 1000;
  // Data HTTP começa pelo dia da semana. Sem isso, "-1" viraria uma data antiga.
  const data = /^[a-z]{3}/i.test(texto) ? Date.parse(texto) : NaN;
  return Number.isNaN(data) ? null : Math.max(0, data - agora);
}

/** Espera antes da tentativa `tentativa` (1 = primeira repetição). */
export function esperaAntesDaTentativa(
  tentativa: number,
  esperaBaseMs: number,
  retryAfterMs: number | null,
): number {
  return retryAfterMs ?? Math.min(ESPERA_MAXIMA_MS, esperaBaseMs * 2 ** (tentativa - 1));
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

/** Limite de acesso (429/503) que continuou depois das tentativas. */
export type LimiteSite = {
  /** Espera pedida pelo site; `null` quando ele não informou. */
  esperaMs: number | null;
};

export type RespostaExterna = {
  resposta: Response | null;
  /** Falha temporária (rede, tempo, 403, 408, 429, 5xx): não quer dizer "sem resultado". */
  transitoria: boolean;
  limite: LimiteSite | null;
};

/**
 * Download limitado (tempo, bytes, SSRF) com limite por host e nova tentativa
 * em 429/503. A vaga do host fica livre durante a espera.
 */
export async function requisitarExterno(
  url: string,
  opcoes: OpcoesRequisicaoExterna,
): Promise<RespostaExterna> {
  const tentativas = Math.max(1, opcoes.tentativas ?? TENTATIVAS_PADRAO);
  const esperaBaseMs = opcoes.esperaBaseMs ?? ESPERA_BASE_PADRAO_MS;
  const signal = opcoes.init?.signal;

  for (let tentativa = 1; ; tentativa += 1) {
    let estado = "erro" as ResultadoDownloadLimitado["estado"];
    const resposta = await comLimitePorHost(url, () => {
      const observar = opcoes.medidor?.observarDownload(url, opcoes.fonte);
      return baixarRespostaLimitada(
        url,
        opcoes.timeoutMs,
        opcoes.maxBytes,
        opcoes.init,
        (resultado) => {
          estado = resultado.estado;
          observar?.(resultado);
        },
        // SSRF: recusa destinos internos, inclusive após redirecionamento ou pelo DNS.
        { validarUrl: urlExternaPermitida, buscar: buscarComDnsConferido },
      );
    });
    if (!resposta) {
      // Destino bloqueado, arquivo grande demais e cancelamento dariam no mesmo depois.
      return { resposta, transitoria: estado === "timeout" || estado === "erro", limite: null };
    }
    if (!statusDeLimite(resposta.status)) {
      return { resposta, transitoria: statusTemporario(resposta.status), limite: null };
    }
    const esperaMs = lerRetryAfter(resposta.headers.get("retry-after"));
    // Repetir antes do prazo pedido pelo site só prolonga o bloqueio.
    const prazoLongo = esperaMs !== null && esperaMs > ESPERA_MAXIMA_MS;
    if (tentativa >= tentativas || prazoLongo || signal?.aborted) {
      return { resposta, transitoria: true, limite: { esperaMs } };
    }
    await esperar(esperaAntesDaTentativa(tentativa, esperaBaseMs, esperaMs), signal);
  }
}
