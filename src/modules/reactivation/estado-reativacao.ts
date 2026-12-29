/**
 * O que a aba Reativação guarda no navegador, por usuário: a fonte dos itens
 * da sexta (planilha enviada aqui, já cruzada com o catálogo, ou o rascunho
 * de Ofertas), o lote lido, as decisões manuais e os campos da exportação.
 * Recarregar a página não perde o trabalho; o rascunho de Ofertas continua
 * sendo lido de onde ele já fica.
 */
import { z } from "zod";
import type { Rascunho } from "@/modules/ofertas/use-ofertas";
import type { EscopoOfertas } from "@/shared/armazenamento-ofertas";
import { desligarEvalDoZod } from "@/shared/zod-sem-eval";
import { DECISOES_VAZIAS } from "./montar-reativacao";
import type { ArquivoCampanha, DecisoesReativacao, FonteSexta, ItemOfertaSexta } from "./tipos";

desligarEvalDoZod();

export const CHAVE_ESTADO_REATIVACAO = "nodus:reativacao";
const VERSAO_ESTADO = 2;

export interface EstadoReativacao {
  /** `null`: nenhuma planilha de sexta escolhida ainda. */
  fonteSexta: FonteSexta | null;
  arquivos: ArquivoCampanha[];
  decisoes: DecisoesReativacao;
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

export const ESTADO_INICIAL: EstadoReativacao = {
  fonteSexta: null,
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

/**
 * Item da sexta salvo. Só os campos que a Reativação usa são conferidos; os
 * demais campos opcionais de `Oferta` (fardo, custo por código, imagem...)
 * passam como foram gravados por esta mesma tela.
 */
const esquemaItemSexta = z
  .object({
    id: z.string().min(1),
    nome: z.string(),
    preco: z.number().nullable(),
    precoClube: z.number().nullable(),
    limiteBruto: z.string(),
    codigo: z.string(),
    codigos: z.array(z.string()),
    nota: z.number(),
  })
  .passthrough();

const esquemaFonteSexta = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("arquivo"),
    nomeArquivo: z.string(),
    itens: z.array(esquemaItemSexta),
  }),
  z.object({ tipo: z.literal("ofertas") }),
]);

const esquemaArquivos = z.array(
  z.object({
    nomeArquivo: z.string(),
    situacao: z.enum(["lido", "nao_lido"]),
    motivo: z.string().nullable(),
    registros: z.array(esquemaRegistro),
    linhasIgnoradas: z.number(),
  }),
);

const camposDecisoesV1 = {
  escolhas: z.record(z.string(), z.string()),
  tratados: z.array(z.string()),
  custosConferidos: z.record(z.string(), z.string()),
};

const camposExportacao = {
  carrossel: z.string(),
  ativarEm: z.string(),
  inativarEm: z.string(),
};

/** Formato atual; qualquer diferença (edição manual, campo faltando) é recusada inteira. */
const esquemaEstado = z.object({
  versao: z.literal(VERSAO_ESTADO),
  fonteSexta: esquemaFonteSexta.nullable(),
  arquivos: esquemaArquivos,
  decisoes: z.object({
    ...camposDecisoesV1,
    codigosConfirmados: z.record(z.string(), z.string()),
  }),
  ...camposExportacao,
});

/**
 * Versão 1 (antes da planilha enviada direto nesta aba): os itens vinham
 * sempre do rascunho de Ofertas e não havia confirmação de código. Ela é
 * convertida de forma explícita, mantendo o lote e as decisões do usuário.
 */
const esquemaEstadoV1 = z.object({
  versao: z.literal(1),
  arquivos: esquemaArquivos,
  decisoes: z.object(camposDecisoesV1),
  ...camposExportacao,
});

function converterDaVersao1(antigo: z.infer<typeof esquemaEstadoV1>): EstadoReativacao {
  const { versao: _versao, decisoes, ...resto } = antigo;
  return {
    ...resto,
    fonteSexta: { tipo: "ofertas" },
    decisoes: { ...decisoes, codigosConfirmados: {} },
  };
}

export function lerEstadoReativacao(escopo: Pick<EscopoOfertas, "local">): LeituraEstado {
  const salvo = escopo.local.getItem(CHAVE_ESTADO_REATIVACAO);
  if (salvo === null) return { tipo: "vazio" };
  let valor: unknown;
  try {
    valor = JSON.parse(salvo);
  } catch {
    return { tipo: "invalido" };
  }
  const atual = esquemaEstado.safeParse(valor);
  if (atual.success) {
    const { versao: _versao, fonteSexta, ...resto } = atual.data;
    return {
      tipo: "lido",
      estado: { ...resto, fonteSexta: fonteSexta as FonteSexta | null },
    };
  }
  const antigo = esquemaEstadoV1.safeParse(valor);
  if (antigo.success) return { tipo: "lido", estado: converterDaVersao1(antigo.data) };
  return { tipo: "invalido" };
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
