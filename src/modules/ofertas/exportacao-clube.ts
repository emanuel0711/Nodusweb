/**
 * Controle da geração da planilha do Clube: garante uma única exportação por
 * vez, liga/desliga o estado "gerando" e sempre o desliga no fim, mesmo quando
 * a geração falha, para que o usuário possa tentar de novo.
 */
import type { Produto } from "@/modules/catalogo/catalogo";
import { erroPeriodoClube, partesDataHora } from "@/shared/data-hora";
import {
  custoAcimaDoClube,
  semPrecoClube,
  validarCodigosNoCatalogo,
  type Oferta,
} from "./processar-ofertas";

export interface CamposExportacao {
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

/**
 * Primeiro motivo que impede gerar o arquivo do Clube, na ordem em que o
 * usuário resolve: ter ofertas, preencher o modal (com datas válidas e
 * "Inativar em" depois da ativação), corrigir preço Clube na
 * planilha, conferir custo acima do Clube e códigos que não estão no
 * catálogo. `null` quando pode exportar. Com `catalogo` nulo, pula só a
 * conferência dos códigos (para avisar antes de baixar o catálogo).
 */
export function motivoBloqueioExportacao(
  ofertas: readonly Oferta[],
  campos: CamposExportacao,
  catalogo: Produto[] | null,
): string | null {
  if (!ofertas.length) return "Importe uma planilha de ofertas antes de gerar o arquivo do Clube.";
  if (!campos.carrossel.trim() || !campos.ativarEm || !campos.inativarEm)
    return "Preencha Carrossel, Ativação automática e Inativar em.";
  if (!partesDataHora(campos.ativarEm))
    return "Data da Ativação automática inválida. Use DD/MM/AAAA e HH:mm (24 h).";
  if (!partesDataHora(campos.inativarEm))
    return "Data de Inativar em inválida. Use DD/MM/AAAA e HH:mm (24 h).";
  const periodo = erroPeriodoClube(campos.ativarEm, campos.inativarEm);
  if (periodo) return periodo;
  const semPreco = ofertas.filter(semPrecoClube).length;
  if (semPreco)
    return `${semPreco} oferta(s) sem preço promocional (em vermelho). Remova ou corrija na planilha antes de exportar.`;
  const custoAcima = ofertas.filter(custoAcimaDoClube).length;
  if (custoAcima)
    return `${custoAcima} oferta(s) com custo acima do preço Clube. Confira cada uma (filtro "Custo acima do Clube") antes de exportar.`;
  if (!catalogo) return null;
  const invalidas = ofertas.filter((o) => !validarCodigosNoCatalogo(o, catalogo)).length;
  if (invalidas)
    return `${invalidas} oferta(s) sem código válido no catálogo. Revise antes de exportar.`;
  return null;
}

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
