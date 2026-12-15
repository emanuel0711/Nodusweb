/**
 * O que a aba Reativação guarda no navegador, por usuário: o lote lido, as
 * decisões manuais e os campos da exportação. Recarregar a página não perde o
 * trabalho; o rascunho de Ofertas continua sendo lido de onde ele já fica.
 */
import { z } from "zod";
import type { Rascunho } from "@/modules/ofertas/use-ofertas";
import type { EscopoOfertas } from "@/shared/armazenamento-ofertas";
import { DECISOES_VAZIAS } from "./montar-reativacao";
import type { ArquivoCampanha, DecisoesReativacao, ItemOfertaSexta } from "./tipos";

export const CHAVE_ESTADO_REATIVACAO = "nodus:reativacao";
const VERSAO_ESTADO = 1;

export interface EstadoReativacao {
  arquivos: ArquivoCampanha[];
  decisoes: DecisoesReativacao;
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

export const ESTADO_INICIAL: EstadoReativacao = {
  arquivos: [],
  decisoes: DECISOES_VAZIAS,
  carrossel: "",
  ativarEm: "",
  inativarEm: "",
};

export type LeituraEstado =
  | { tipo: "vazio" }
  | { tipo: "lido"; estado: EstadoReativacao }
  /** Havia algo salvo, mas ilegível: a tela avisa e começa do zero. */
  | { tipo: "invalido" };

const esquemaRegistro = z.object({
  id: z.string(),
  nomeArquivo: z.string(),
  ordemNoArquivo: z.number(),
  descricao: z.string(),
  precoNormal: z.number().nullable(),
  precoClube: z.number().nullable(),
  limiteBruto: z.string(),
});

/** Formato salvo; qualquer diferença (versão antiga, edição manual) é recusada inteira. */
const esquemaEstado = z.object({
  versao: z.literal(VERSAO_ESTADO),
  arquivos: z.array(
    z.object({
      nomeArquivo: z.string(),
      situacao: z.enum(["lido", "nao_lido"]),
      motivo: z.string().nullable(),
      registros: z.array(esquemaRegistro),
      linhasIgnoradas: z.number(),
    }),
  ),
  decisoes: z.object({
    escolhas: z.record(z.string(), z.string()),
    tratados: z.array(z.string()),
    custosConferidos: z.record(z.string(), z.string()),
  }),
  carrossel: z.string(),
  ativarEm: z.string(),
  inativarEm: z.string(),
});

export function lerEstadoReativacao(escopo: Pick<EscopoOfertas, "local">): LeituraEstado {
  const salvo = escopo.local.getItem(CHAVE_ESTADO_REATIVACAO);
  if (salvo === null) return { tipo: "vazio" };
  let valor: unknown;
  try {
    valor = JSON.parse(salvo);
  } catch {
    return { tipo: "invalido" };
  }
  const lido = esquemaEstado.safeParse(valor);
  if (!lido.success) return { tipo: "invalido" };
  const { versao: _versao, ...estado } = lido.data;
  return { tipo: "lido", estado };
}

export function salvarEstadoReativacao(
  escopo: Pick<EscopoOfertas, "local">,
  estado: EstadoReativacao,
): void {
  escopo.local.setItem(
    CHAVE_ESTADO_REATIVACAO,
    JSON.stringify({ versao: VERSAO_ESTADO, ...estado }),
  );
}

/**
 * Itens da sexta a partir do rascunho de Ofertas. As decisões são guardadas
 * pelo id do item; rascunho antigo sem id usa a posição, que é estável
 * enquanto o rascunho não muda.
 */
export function itensDoRascunho(rascunho: Pick<Rascunho, "ofertas"> | null): ItemOfertaSexta[] {
  return (rascunho?.ofertas ?? []).map((oferta, posicao) => ({
    ...oferta,
    id: oferta.id ?? `posicao-${posicao}`,
  }));
}

/**
 * Junta arquivos novos ao lote. Um arquivo com o mesmo nome substitui o
 * anterior (é a versão corrigida da mesma planilha), em vez de duplicar os
 * registros e criar conflitos de preço falsos.
 */
export function juntarAoLote(
  atuais: readonly ArquivoCampanha[],
  novos: readonly ArquivoCampanha[],
): ArquivoCampanha[] {
  const nomesNovos = new Set(novos.map((arquivo) => arquivo.nomeArquivo));
  return [...atuais.filter((arquivo) => !nomesNovos.has(arquivo.nomeArquivo)), ...novos];
}
