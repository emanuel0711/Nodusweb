import type { LimiteSite } from "./requisicao-externa";

/**
 * Ritmo da etapa do varejista durante um lote (roda no navegador, um por lote).
 *
 * Quando o site responde 429/503, todos os produtos esperam juntos, em vez de
 * cada um insistir sozinho. Depois da pausa passa um de cada vez até o site
 * voltar a responder bem. As outras etapas da busca não esperam.
 */

const PAUSA_INICIAL_MS = 5_000;
const PAUSA_MAXIMA_MS = 60_000;
/** Limites seguidos que ainda geram pausa; o próximo encerra o varejista no lote. */
const MAX_PAUSAS_SEGUIDAS = 3;
const SUCESSOS_PARA_NORMALIZAR = 3;

type ResultadoEtapa = {
  candidatos: readonly unknown[];
  falhaTransitoria: boolean;
  limite: LimiteSite | null;
};

type OpcoesRitmo = {
  agora?: () => number;
  esperar?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Avisa quando o lote começa (`true`) ou deixa (`false`) de esperar o site. */
  aoMudarEspera?: (esperando: boolean) => void;
};

function esperarRelogio(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    const finalizar = () => {
      clearTimeout(relogio);
      signal?.removeEventListener("abort", finalizar);
      resolver();
    };
    const relogio = setTimeout(finalizar, ms);
    signal?.addEventListener("abort", finalizar, { once: true });
  });
}

export class RitmoVarejista {
  private readonly agora: () => number;
  private readonly esperar: NonNullable<OpcoesRitmo["esperar"]>;
  private readonly aoMudarEspera: (esperando: boolean) => void;
  private pausadoAte = 0;
  /** Muda a cada pausa: identifica respostas de chamadas anteriores a ela. */
  private pausa = 0;
  private limitesSeguidos = 0;
  private sucessosParaNormalizar = 0;
  private ativas = 0;
  private emPausa = 0;
  private aguardandoVaga: Array<() => void> = [];
  private encerrado = false;

  constructor(opcoes: OpcoesRitmo = {}) {
    this.agora = opcoes.agora ?? Date.now;
    this.esperar = opcoes.esperar ?? esperarRelogio;
    this.aoMudarEspera = opcoes.aoMudarEspera ?? (() => undefined);
  }

  /** O site continuou limitando depois das pausas: não vale insistir neste lote. */
  get esgotado(): boolean {
    return this.encerrado;
  }

  /**
   * Roda a etapa no ritmo atual. Repete uma vez, depois da pausa, quando o
   * limite impediu de achar qualquer candidato. Devolve `null` se a etapa não
   * chegou a rodar porque o varejista está esgotado.
   */
  async executar<T extends ResultadoEtapa>(
    tarefa: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T | null> {
    let resultado = await this.rodar(tarefa, signal);
    if (resultado?.limite && !resultado.candidatos.length)
      resultado = (await this.rodar(tarefa, signal)) ?? resultado;
    return resultado;
  }

  private async rodar<T extends ResultadoEtapa>(
    tarefa: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T | null> {
    if (!(await this.entrar(signal))) return null;
    const pausaAoComecar = this.pausa;
    try {
      const resultado = await tarefa();
      if (resultado.limite) this.registrarLimite(resultado.limite, pausaAoComecar);
      // Timeout ou erro do site não prova que ele voltou a aceitar acessos.
      else if (!resultado.falhaTransitoria) this.registrarSucesso(pausaAoComecar);
      return resultado;
    } finally {
      this.ativas -= 1;
      this.acordar();
    }
  }

  /** Espera a pausa e a vaga. Devolve `false` se o varejista está esgotado. */
  private async entrar(signal?: AbortSignal): Promise<boolean> {
    while (true) {
      signal?.throwIfAborted();
      if (this.encerrado) return false;
      const falta = this.pausadoAte - this.agora();
      if (falta > 0) await this.aguardarPausa(falta, signal);
      else if (this.sucessosParaNormalizar > 0 && this.ativas > 0) await this.aguardarVaga(signal);
      else {
        this.ativas += 1;
        return true;
      }
    }
  }

  private async aguardarPausa(ms: number, signal?: AbortSignal) {
    this.emPausa += 1;
    if (this.emPausa === 1) this.aoMudarEspera(true);
    try {
      await this.esperar(ms, signal);
    } finally {
      this.emPausa -= 1;
      if (this.emPausa === 0) this.aoMudarEspera(false);
    }
  }

  private aguardarVaga(signal?: AbortSignal): Promise<void> {
    return new Promise((resolver) => {
      const finalizar = () => {
        signal?.removeEventListener("abort", finalizar);
        resolver();
      };
      this.aguardandoVaga.push(finalizar);
      signal?.addEventListener("abort", finalizar, { once: true });
    });
  }

  /** Todos conferem de novo se podem entrar; quem não puder volta a esperar. */
  private acordar() {
    for (const liberar of this.aguardandoVaga.splice(0)) liberar();
  }

  private registrarLimite({ esperaMs }: LimiteSite, pausaAoComecar: number) {
    if (esperaMs !== null && esperaMs > PAUSA_MAXIMA_MS) {
      this.encerrado = true;
      return;
    }
    // Produtos que já estavam em busca recebem o mesmo limite: não é um novo.
    if (pausaAoComecar !== this.pausa) {
      if (esperaMs !== null) this.pausadoAte = Math.max(this.pausadoAte, this.agora() + esperaMs);
      return;
    }
    this.limitesSeguidos += 1;
    if (this.limitesSeguidos > MAX_PAUSAS_SEGUIDAS) {
      this.encerrado = true;
      return;
    }
    this.pausa += 1;
    this.sucessosParaNormalizar = SUCESSOS_PARA_NORMALIZAR;
    const crescente = Math.min(PAUSA_MAXIMA_MS, PAUSA_INICIAL_MS * 2 ** (this.limitesSeguidos - 1));
    // O prazo do site é o mínimo; um prazo curto que já falhou não evita a pausa.
    this.pausadoAte = this.agora() + Math.max(esperaMs ?? 0, crescente);
  }

  private registrarSucesso(pausaAoComecar: number) {
    // Começou antes da pausa: não prova que o site voltou a aceitar.
    if (pausaAoComecar !== this.pausa) return;
    this.limitesSeguidos = 0;
    if (this.sucessosParaNormalizar > 0) this.sucessosParaNormalizar -= 1;
  }
}
