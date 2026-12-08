/**
 * Controle da geração da planilha do Clube: garante uma única exportação por
 * vez, liga/desliga o estado "gerando" e sempre o desliga no fim, mesmo quando
 * a geração falha, para que o usuário possa tentar de novo.
 */

export type ResultadoTarefaExportacao =
  /** Arquivo gerado e download iniciado. */
  | { status: "gerada"; arquivo: string }
  /** Validação impediu a geração; a mensagem já foi mostrada ao usuário. */
  | { status: "bloqueada" }
  /** A tela foi fechada no meio do caminho; nada a avisar. */
  | { status: "cancelada" };

export type ResultadoExportacao =
  | ResultadoTarefaExportacao
  /** Já havia uma exportação em andamento: o clique foi ignorado. */
  | { status: "ignorada" }
  | { status: "erro"; mensagem: string };

export interface ControleExportacao {
  /** Trava síncrona (ex.: useRef) que bloqueia cliques repetidos antes do React renderizar. */
  emAndamento: { current: boolean };
  /** Atualiza o estado visual (botão desabilitado, spinner, texto). */
  definirGerando: (gerando: boolean) => void;
  /** Informa se a tela ainda está montada antes de mexer no estado. */
  montado?: () => boolean;
}

export const MENSAGEM_ERRO_EXPORTACAO =
  "Não foi possível gerar a planilha do Clube. Confira sua conexão e clique em Gerar planilha para tentar de novo.";

export function mensagemErroExportacao(erro: unknown): string {
  const detalhe = erro instanceof Error ? erro.message.trim() : "";
  return detalhe ? `${MENSAGEM_ERRO_EXPORTACAO} Detalhe: ${detalhe}` : MENSAGEM_ERRO_EXPORTACAO;
}

export function mensagemSucessoExportacao(arquivo: string): string {
  return `Planilha do Clube gerada. O download de "${arquivo}" foi iniciado.`;
}

export async function executarExportacaoUnica(
  controle: ControleExportacao,
  tarefa: () => Promise<ResultadoTarefaExportacao>,
): Promise<ResultadoExportacao> {
  if (controle.emAndamento.current) return { status: "ignorada" };
  const montado = controle.montado ?? (() => true);
  controle.emAndamento.current = true;
  controle.definirGerando(true);
  try {
    return await tarefa();
  } catch (erro) {
    return { status: "erro", mensagem: mensagemErroExportacao(erro) };
  } finally {
    controle.emAndamento.current = false;
    if (montado()) controle.definirGerando(false);
  }
}
