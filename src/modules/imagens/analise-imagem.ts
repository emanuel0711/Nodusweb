import { abrirImagemSegura, ACCEPT_IMAGEM } from "./formato-imagem";
import { requisitarExterno, type LimiteSite } from "./requisicao-externa";
import type { MedidorBuscaImagem } from "./observabilidade-imagens";

/** Menor lado aceito para um candidato aparecer (revisão manual). */
const LADO_MINIMO_CANDIDATO = 160;

export type AnaliseImagem = {
  width: number;
  height: number;
  backgroundScore: number;
};

export type ResultadoAnaliseImagem =
  | { analise: AnaliseImagem; motivo: null; transitoria: false; limite: null }
  | { analise: null; motivo: string; transitoria: boolean; limite: LimiteSite | null };

export type OpcoesAnaliseImagem = {
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal | undefined;
  medidor?: MedidorBuscaImagem | undefined;
  fonte?: string | undefined;
  esperaBaseMs?: number;
};

function rejeitar(
  motivo: string,
  transitoria = false,
  limite: LimiteSite | null = null,
): ResultadoAnaliseImagem {
  return { analise: null, motivo, transitoria, limite };
}

/**
 * Proporção de pixels quase brancos e neutros na borda (6 px numa miniatura
 * 48×48). Mede o "fundo branco" de foto de produto.
 */
function proporcaoFundoBranco(
  data: Uint8Array,
  largura: number,
  altura: number,
  canais: number,
): number {
  let borda = 0;
  let brancos = 0;
  const margem = 6;
  for (let y = 0; y < altura; y += 1) {
    for (let x = 0; x < largura; x += 1) {
      const naBorda = x < margem || x >= largura - margem || y < margem || y >= altura - margem;
      if (!naBorda) continue;
      borda += 1;
      const offset = (y * largura + x) * canais;
      const r = data[offset] ?? 0;
      const g = data[offset + 1] ?? 0;
      const b = data[offset + 2] ?? 0;
      if (r >= 238 && g >= 238 && b >= 238 && Math.max(r, g, b) - Math.min(r, g, b) <= 12) {
        brancos += 1;
      }
    }
  }
  return borda ? Number((brancos / borda).toFixed(4)) : 0;
}

/**
 * Baixa e analisa um candidato: formato seguro (JPEG/PNG/WebP, 40 MP),
 * resolução mínima e fundo. Implementação única para todas as fontes.
 */
export async function analisarImagem(
  url: string,
  opcoes: OpcoesAnaliseImagem,
): Promise<ResultadoAnaliseImagem> {
  const { resposta, transitoria, limite } = await requisitarExterno(url, {
    timeoutMs: opcoes.timeoutMs,
    maxBytes: opcoes.maxBytes,
    init: {
      headers: {
        Accept: ACCEPT_IMAGEM,
        "User-Agent": "Mozilla/5.0 (compatible; NodusImageBot/1.0)",
      },
      ...(opcoes.signal ? { signal: opcoes.signal } : {}),
    },
    medidor: opcoes.medidor,
    fonte: opcoes.fonte,
    ...(opcoes.esperaBaseMs != null ? { esperaBaseMs: opcoes.esperaBaseMs } : {}),
  });

  if (!resposta) return rejeitar("rede_ou_timeout", transitoria);
  if (!resposta.ok) return rejeitar(`http_${resposta.status}`, transitoria, limite);

  const tamanho = Number(resposta.headers.get("content-length") ?? 0);
  if (tamanho > opcoes.maxBytes) return rejeitar("arquivo_muito_grande");

  const buffer = Buffer.from(await resposta.arrayBuffer());
  if (!buffer.length) return rejeitar("arquivo_vazio");
  if (buffer.length > opcoes.maxBytes) return rejeitar("arquivo_muito_grande");

  try {
    // Só JPEG, PNG e WebP chegam ao sharp, com limite de pixels.
    const aberta = await abrirImagemSegura(buffer);
    if (aberta.motivo !== null) return rejeitar(aberta.motivo);
    const { imagem, metadata } = aberta;
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (!width || !height) return rejeitar("formato_nao_reconhecido");
    if (width < LADO_MINIMO_CANDIDATO || height < LADO_MINIMO_CANDIDATO) {
      return rejeitar("resolucao_baixa");
    }

    const { data, info } = await imagem
      .resize(48, 48, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    return {
      analise: {
        width,
        height,
        backgroundScore: proporcaoFundoBranco(data, info.width, info.height, info.channels),
      },
      motivo: null,
      transitoria: false,
      limite: null,
    };
  } catch {
    return rejeitar("sharp_ou_formato_invalido");
  }
}
