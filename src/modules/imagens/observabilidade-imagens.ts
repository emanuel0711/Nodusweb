import type { ResultadoDownloadLimitado } from "./download-limitado";

export type OrigemBuscaImagem = "nova" | "cache" | "compartilhada";
export type EtapaBuscaImagem = "pipeline" | "base" | "fabricante" | "varejistas";
export type ChaveBuscaImagem = "ean" | "descricao";

export interface MetricasFonteImagem {
  fonte: string;
  requisicoes: number;
  duracaoRequisicoesMs: number;
  bytesRecebidos: number;
  candidatos: number;
  validos: number;
  rejeitados: number;
  candidatosFinais: number;
  contribuiuResultadoFinal: boolean;
  rejeicoes: Record<string, number>;
  timeouts: number;
  cancelamentos: number;
  erros: number;
  primeiroRateLimitMs: number | null;
  requisicoesAposRateLimit: number;
  validosAposRateLimit: number;
  latenciaAposPrimeiroRateLimitMs: number;
}

export interface ResumoObservabilidadeImagem {
  buscaId: string;
  etapa: EtapaBuscaImagem;
  origem: OrigemBuscaImagem;
  iniciadoEm: string;
  tipoProduto: "industrializado" | "variavel" | "desconhecido";
  chaveBusca: ChaveBuscaImagem | "desconhecida";
  duracaoTotalMs: number;
  primeiroCandidatoMs: number | null;
  primeiroValidoMs: number | null;
  primeiroExibivelMs: number | null;
  primeiroAprovavelMs: number | null;
  candidatosFinais: number;
  payloadCandidatosBytes: number;
  estagiosFallback: number;
  fontes: MetricasFonteImagem[];
  requisicoes: Array<{
    ordem: number;
    fonte: string;
    inicioMs: number;
    duracaoMs: number;
    estado: ResultadoDownloadLimitado["estado"];
    bytesRecebidos: number;
    statusHttp: number | null;
  }>;
}

type Relogio = () => number;
type Emissor = (resumo: ResumoObservabilidadeImagem) => void;

type OpcoesMedidor = {
  buscaId: string;
  etapa: EtapaBuscaImagem;
  habilitado?: boolean;
  agora?: Relogio;
  emitir?: Emissor;
};

type ContextoFinal = {
  origem?: OrigemBuscaImagem;
  tipoProduto?: ResumoObservabilidadeImagem["tipoProduto"];
  chaveBusca?: ResumoObservabilidadeImagem["chaveBusca"];
  candidatosFinais?: number;
  payloadCandidatosBytes?: number;
  estagiosFallback?: number;
  fontesFinais?: string[];
};

function lerVariavelAmbiente(nome: string): string | undefined {
  const processo = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process;
  return processo?.env?.[nome];
}

export function observabilidadeImagensAtiva(): boolean {
  return lerVariavelAmbiente("NODUS_IMAGE_OBSERVABILITY") === "true";
}

export function criarIdObservabilidadeImagem(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `imagem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function fonteDaUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    if (host.includes("cdn-cosmos")) return "cosmos";
    if (host.includes("eanpictures")) return "ean_pictures";
    if (host.includes("upcitemdb")) return "upcitemdb";
    if (host.includes("google")) return "google_images";
    if (host.includes("zaffari")) return "zaffari";
    if (host.includes("carrefour")) return "carrefour";
    return host || "desconhecida";
  } catch {
    return "desconhecida";
  }
}

function fonteVazia(fonte: string): MetricasFonteImagem {
  return {
    fonte,
    requisicoes: 0,
    duracaoRequisicoesMs: 0,
    bytesRecebidos: 0,
    candidatos: 0,
    validos: 0,
    rejeitados: 0,
    candidatosFinais: 0,
    contribuiuResultadoFinal: false,
    rejeicoes: {},
    timeouts: 0,
    cancelamentos: 0,
    erros: 0,
    primeiroRateLimitMs: null,
    requisicoesAposRateLimit: 0,
    validosAposRateLimit: 0,
    latenciaAposPrimeiroRateLimitMs: 0,
  };
}

export class MedidorBuscaImagem {
  readonly habilitado: boolean;
  private readonly inicio: number;
  private readonly iniciadoEm = new Date().toISOString();
  private readonly fontes = new Map<string, MetricasFonteImagem>();
  private readonly primeiroRateLimitPorFonte = new Map<string, number>();
  private readonly requisicoes: ResumoObservabilidadeImagem["requisicoes"] = [];
  private proximaRequisicao = 1;
  private primeiroCandidato: number | null = null;
  private primeiroValido: number | null = null;
  private primeiroExibivel: number | null = null;
  private primeiroAprovavel: number | null = null;

  constructor(private readonly opcoes: OpcoesMedidor) {
    this.habilitado = opcoes.habilitado ?? observabilidadeImagensAtiva();
    this.inicio = this.agora();
  }

  private agora(): number {
    return this.opcoes.agora?.() ?? globalThis.performance?.now() ?? Date.now();
  }

  private decorrido(): number {
    return Math.max(0, Math.round(this.agora() - this.inicio));
  }

  private obterFonte(fonte: string): MetricasFonteImagem {
    const existente = this.fontes.get(fonte);
    if (existente) return existente;
    const criada = fonteVazia(fonte);
    this.fontes.set(fonte, criada);
    return criada;
  }

  observarDownload(url: string, fonte?: string): (resultado: ResultadoDownloadLimitado) => void {
    if (!this.habilitado) return () => undefined;
    const nomeFonte = fonte || fonteDaUrl(url);
    const inicioMs = this.decorrido();
    const iniciouAposRateLimit = this.primeiroRateLimitPorFonte.has(nomeFonte);
    const ordem = this.proximaRequisicao++;
    return (resultado) => {
      const atual = this.obterFonte(nomeFonte);
      atual.requisicoes += 1;
      if (iniciouAposRateLimit) atual.requisicoesAposRateLimit += 1;
      atual.duracaoRequisicoesMs += resultado.duracaoMs;
      atual.bytesRecebidos += resultado.bytesRecebidos;
      if (resultado.estado === "timeout") atual.timeouts += 1;
      else if (resultado.estado === "cancelado") atual.cancelamentos += 1;
      else if (resultado.estado === "erro") atual.erros += 1;
      else if (resultado.estado === "bloqueado") {
        atual.rejeitados += 1;
        atual.rejeicoes["destino_bloqueado"] = (atual.rejeicoes["destino_bloqueado"] ?? 0) + 1;
      } else if (resultado.estado === "limite") {
        atual.rejeitados += 1;
        atual.rejeicoes["arquivo_muito_grande"] =
          (atual.rejeicoes["arquivo_muito_grande"] ?? 0) + 1;
      }
      if (resultado.statusHttp === 429 && !this.primeiroRateLimitPorFonte.has(nomeFonte)) {
        const tempo = this.decorrido();
        this.primeiroRateLimitPorFonte.set(nomeFonte, tempo);
        atual.primeiroRateLimitMs = tempo;
      }
      this.requisicoes.push({
        ordem,
        fonte: nomeFonte,
        inicioMs,
        duracaoMs: resultado.duracaoMs,
        estado: resultado.estado,
        bytesRecebidos: resultado.bytesRecebidos,
        statusHttp: resultado.statusHttp,
      });
    };
  }

  registrarCandidatos(fonte: string, quantidade: number): void {
    if (!this.habilitado || quantidade <= 0) return;
    this.obterFonte(fonte).candidatos += quantidade;
    this.primeiroCandidato ??= this.decorrido();
  }

  registrarValido(fonte: string, aprovavel: boolean): void {
    if (!this.habilitado) return;
    const atual = this.obterFonte(fonte);
    atual.validos += 1;
    if (this.primeiroRateLimitPorFonte.has(fonte)) atual.validosAposRateLimit += 1;
    const tempo = this.decorrido();
    this.primeiroValido ??= tempo;
    this.primeiroExibivel ??= tempo;
    if (aprovavel) this.primeiroAprovavel ??= tempo;
  }

  registrarAprovavel(): void {
    if (!this.habilitado) return;
    this.primeiroAprovavel ??= this.decorrido();
  }

  registrarRejeicao(fonte: string, motivo: string): void {
    if (!this.habilitado) return;
    const atual = this.obterFonte(fonte);
    atual.rejeitados += 1;
    atual.rejeicoes[motivo] = (atual.rejeicoes[motivo] ?? 0) + 1;
  }

  finalizar(contexto: ContextoFinal = {}): ResumoObservabilidadeImagem | null {
    if (!this.habilitado) return null;
    for (const fonte of contexto.fontesFinais ?? []) {
      const atual = this.obterFonte(fonte);
      atual.candidatosFinais += 1;
      atual.contribuiuResultadoFinal = true;
    }
    const duracaoTotalMs = this.decorrido();
    for (const [fonte, inicio] of this.primeiroRateLimitPorFonte) {
      this.obterFonte(fonte).latenciaAposPrimeiroRateLimitMs = Math.max(0, duracaoTotalMs - inicio);
    }
    const resumo: ResumoObservabilidadeImagem = {
      buscaId: this.opcoes.buscaId,
      etapa: this.opcoes.etapa,
      origem: contexto.origem ?? "nova",
      iniciadoEm: this.iniciadoEm,
      tipoProduto: contexto.tipoProduto ?? "desconhecido",
      chaveBusca: contexto.chaveBusca ?? "desconhecida",
      duracaoTotalMs,
      primeiroCandidatoMs: this.primeiroCandidato,
      primeiroValidoMs: this.primeiroValido,
      primeiroExibivelMs: this.primeiroExibivel,
      primeiroAprovavelMs: this.primeiroAprovavel,
      candidatosFinais: contexto.candidatosFinais ?? 0,
      payloadCandidatosBytes: contexto.payloadCandidatosBytes ?? 0,
      estagiosFallback: contexto.estagiosFallback ?? 0,
      fontes: [...this.fontes.values()].sort((a, b) => a.fonte.localeCompare(b.fonte)),
      requisicoes: [...this.requisicoes].sort((a, b) => a.ordem - b.ordem),
    };
    const emitir =
      this.opcoes.emitir ??
      ((valor: ResumoObservabilidadeImagem) =>
        console.info("[Nodus image observability]", JSON.stringify(valor)));
    emitir(resumo);
    return resumo;
  }
}

export function criarMedidorBuscaImagem(opcoes: OpcoesMedidor): MedidorBuscaImagem {
  return new MedidorBuscaImagem(opcoes);
}

export function tamanhoJsonBytes(valor: unknown): number {
  return new TextEncoder().encode(JSON.stringify(valor)).byteLength;
}
