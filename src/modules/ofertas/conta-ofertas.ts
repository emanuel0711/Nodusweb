import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { tokenDoUsuario, type EscopoOfertas } from "@/shared/armazenamento-ofertas";
import { carregarEmPaginas } from "@/shared/paginacao";
import { gravarLocal } from "./memoria-local";
import type { Oferta } from "./processar-ofertas";
import { matchDesatualizado } from "./reprocessar-match";

/**
 * Rascunho de ofertas e memórias de revisão na conta (Supabase), para o
 * trabalho seguir em outro navegador ou computador. O localStorage continua
 * como cópia local: a tela abre na hora e funciona sem internet.
 */

// --- Rascunho ---------------------------------------------------------------

const CONTA_RASCUNHO_KEY = "nodus:rascunho-conta";
/** Teto do rascunho na conta (o banco recusa acima de 2 MB). */
const LIMITE_RASCUNHO_CONTA = 2_000_000;

/** O que este navegador sabe da cópia da conta. */
export interface EstadoRascunhoConta {
  /** Revisão da conta da qual a tela partiu (null: nunca sincronizou). */
  revisao: number | null;
  /** Há mudança nesta tela que ainda não foi para a conta. */
  pendente: boolean;
}

export interface RascunhoConta {
  revisao: number;
  payload: unknown;
}

const CAMPOS_DO_ARQUIVO = ["nomeArquivo", "carrossel", "ativarEm", "inativarEm"] as const;

type RascunhoComparavel = Partial<Record<(typeof CAMPOS_DO_ARQUIVO)[number], string>> & {
  ofertas: Pick<
    Oferta,
    | "nome"
    | "linhaOrigem"
    | "nomeManual"
    | "nomeCruzado"
    | "nomeDosCodigos"
    | "modoAgrupamento"
    | "fardoManual"
    | "codigosEditados"
  >[];
};

export type DecisaoRascunho =
  /** Tudo igual: nada a fazer. */
  | "nada"
  /** Esta tela tem mudanças e a conta não mudou desde então: enviar. */
  | "enviar-local"
  /** A conta tem versão mais nova e esta tela não tem mudança própria. */
  | "usar-conta"
  /** O rascunho foi apagado em outro computador e aqui nada mudou. */
  | "limpar-local"
  /** As duas mudaram: a pessoa escolhe. */
  | "conflito";

/**
 * JSON com as chaves em ordem: o banco (jsonb) reordena as chaves, então a
 * comparação "a conta já tem este rascunho" usa esta forma.
 */
export function textoCanonico(valor: unknown): string {
  return JSON.stringify(valor, (_chave, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : item,
  );
}

export function decidirRascunho({
  temLocal,
  estado,
  conta,
}: {
  temLocal: boolean;
  estado: EstadoRascunhoConta;
  conta: Pick<RascunhoConta, "revisao"> | null;
}): DecisaoRascunho {
  if (!conta) {
    if (!temLocal) return "nada";
    if (estado.revisao === null) return "enviar-local";
    return estado.pendente ? "conflito" : "limpar-local";
  }
  const mesmaBase = estado.revisao === conta.revisao;
  if (!temLocal) {
    if (!estado.pendente) return "usar-conta";
    return mesmaBase ? "enviar-local" : "conflito";
  }
  if (mesmaBase) return estado.pendente ? "enviar-local" : "nada";
  return estado.pendente || estado.revisao === null ? "conflito" : "usar-conta";
}

/**
 * A pessoa mexeu no rascunho desde `inicial`? Olha só o que o recálculo com o
 * catálogo nunca cria: senão abrir a tela já contaria como mudança e pediria
 * para escolher a versão à toa. Revisões, imagens, custos conferidos e a troca
 * de códigos já editados não entram: têm memória própria.
 */
export function temMudancaDaPessoa(inicial: string | null, atual: string | null): boolean {
  if (inicial === null || atual === null) return inicial !== atual;
  const antes = JSON.parse(inicial) as RascunhoComparavel;
  const agora = JSON.parse(atual) as RascunhoComparavel;
  if (
    CAMPOS_DO_ARQUIVO.some((campo) => (antes[campo] ?? "") !== (agora[campo] ?? "")) ||
    antes.ofertas.length !== agora.ofertas.length
  )
    return true;
  return agora.ofertas.some((oferta, i) => {
    const anterior = antes.ofertas[i]!;
    return (
      // Planilha importada de novo com o mesmo nome e o mesmo número de linhas.
      (oferta.linhaOrigem !== undefined &&
        anterior.linhaOrigem !== undefined &&
        textoCanonico(oferta.linhaOrigem) !== textoCanonico(anterior.linhaOrigem)) ||
      (oferta.nomeManual ?? "") !== (anterior.nomeManual ?? "") ||
      // Reprocessou o match ou decidiu manter os códigos: só a pessoa faz isso.
      (oferta.nomeCruzado ?? "") !== (anterior.nomeCruzado ?? "") ||
      matchDesatualizado(oferta) !== matchDesatualizado(anterior) ||
      (oferta.modoAgrupamento ?? "auto") !== (anterior.modoAgrupamento ?? "auto") ||
      textoCanonico(oferta.fardoManual ?? null) !== textoCanonico(anterior.fardoManual ?? null) ||
      // O recálculo pode tirar esta marca, mas só a pessoa a coloca.
      (oferta.codigosEditados === true && anterior.codigosEditados !== true)
    );
  });
}

export function lerEstadoRascunhoConta(
  escopo: EscopoOfertas,
  temLocal: boolean,
): EstadoRascunhoConta {
  try {
    const salvo = JSON.parse(escopo.local.getItem(CONTA_RASCUNHO_KEY) ?? "null") as unknown;
    if (salvo && typeof salvo === "object") {
      const { revisao, pendente } = salvo as Record<string, unknown>;
      return {
        revisao: typeof revisao === "number" && revisao > 0 ? revisao : null,
        pendente: pendente === true,
      };
    }
  } catch {
    // Estado ilegível: trata como nunca sincronizado.
  }
  // Rascunho de antes da conta: conta como mudança local ainda não enviada.
  return { revisao: null, pendente: temLocal };
}

export function gravarEstadoRascunhoConta(escopo: EscopoOfertas, estado: EstadoRascunhoConta) {
  gravarLocal(escopo.local, CONTA_RASCUNHO_KEY, JSON.stringify(estado), () => undefined);
}

async function autorizacao(escopo: EscopoOfertas): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return `Bearer ${tokenDoUsuario(escopo.usuarioId, data.session)}`;
}

export async function lerRascunhoDaConta(escopo: EscopoOfertas): Promise<RascunhoConta | null> {
  const { data, error } = await supabase
    .from("offer_drafts")
    .select("payload, revision")
    .eq("user_id", escopo.usuarioId)
    .setHeader("Authorization", await autorizacao(escopo))
    .maybeSingle();
  if (error) throw error;
  return data ? { revisao: data.revision, payload: data.payload } : null;
}

export type ResultadoEnvioRascunho =
  | { status: "ok"; revisao: number | null }
  /** A conta mudou em outro computador desde `revisao`. */
  | { status: "conflito" }
  | { status: "grande-demais" };

/**
 * Envia o rascunho (ou `null` para apagar) partindo da revisão `revisao`.
 * Só grava se a conta ainda estiver nessa revisão: assim um computador não
 * sobrescreve sem aviso o que o outro salvou.
 */
export async function enviarRascunhoParaConta(
  escopo: EscopoOfertas,
  texto: string | null,
  revisao: number | null,
): Promise<ResultadoEnvioRascunho> {
  const cabecalho = await autorizacao(escopo);
  if (texto === null) {
    if (revisao === null) return { status: "ok", revisao: null };
    const { data, error } = await supabase
      .from("offer_drafts")
      .delete()
      .eq("user_id", escopo.usuarioId)
      .eq("revision", revisao)
      .setHeader("Authorization", cabecalho)
      .select("revision");
    if (error) throw error;
    return data.length ? { status: "ok", revisao: null } : { status: "conflito" };
  }
  if (texto.length > LIMITE_RASCUNHO_CONTA) return { status: "grande-demais" };
  const payload = JSON.parse(texto) as Json;
  if (revisao === null) {
    const { data, error } = await supabase
      .from("offer_drafts")
      .insert({ user_id: escopo.usuarioId, payload, revision: 1 })
      .setHeader("Authorization", cabecalho)
      .select("revision");
    if (error?.code === "23505") return { status: "conflito" };
    if (error) throw error;
    return { status: "ok", revisao: data[0]?.revision ?? 1 };
  }
  const { data, error } = await supabase
    .from("offer_drafts")
    .update({ payload, revision: revisao + 1 })
    .eq("user_id", escopo.usuarioId)
    .eq("revision", revisao)
    .setHeader("Authorization", cabecalho)
    .select("revision");
  if (error) throw error;
  return data.length ? { status: "ok", revisao: data[0]!.revision } : { status: "conflito" };
}

// --- Memórias (imagem escolhida, revisão, custo conferido) ------------------

export type TipoMemoria = "imagem" | "revisao" | "custo";
export const MEMORIAS_PENDENTES_KEY = "nodus:memorias-pendentes";
export const MEMORIAS_ENVIADAS_KEY = "nodus:memorias-na-conta";

/** Mudanças ainda não enviadas: "tipo|chave" -> valor (null = apagar). */
export type MemoriasPendentes = Record<string, unknown>;

export interface LinhaMemoria {
  kind: TipoMemoria;
  offer_key: string;
  value: unknown;
}

const SEPARADOR = "|";
const TIPOS: readonly TipoMemoria[] = ["imagem", "revisao", "custo"];

export function idMemoria(tipo: TipoMemoria, chave: string): string {
  return `${tipo}${SEPARADOR}${chave}`;
}

export function separarIdMemoria(id: string): [TipoMemoria, string] | null {
  const posicao = id.indexOf(SEPARADOR);
  const tipo = id.slice(0, posicao) as TipoMemoria;
  const chave = id.slice(posicao + 1);
  return posicao > 0 && TIPOS.includes(tipo) && chave ? [tipo, chave] : null;
}

export function lerMemoriasPendentes(escopo: EscopoOfertas): MemoriasPendentes {
  try {
    const salvas = JSON.parse(escopo.local.getItem(MEMORIAS_PENDENTES_KEY) ?? "{}") as unknown;
    return salvas && typeof salvas === "object" && !Array.isArray(salvas)
      ? (salvas as MemoriasPendentes)
      : {};
  } catch {
    return {};
  }
}

/** Guarda a mudança para enviar à conta (a última mudança da mesma chave vale). */
export function enfileirarMemoria(
  escopo: EscopoOfertas,
  tipo: TipoMemoria,
  chave: string,
  valor: unknown,
) {
  if (!chave) return;
  const pendentes = lerMemoriasPendentes(escopo);
  pendentes[idMemoria(tipo, chave)] = valor ?? null;
  gravarLocal(escopo.local, MEMORIAS_PENDENTES_KEY, JSON.stringify(pendentes));
}

/** Separa a fila em gravações e remoções por tipo, no formato do banco. */
export function agruparPendentes(pendentes: MemoriasPendentes) {
  const gravar: LinhaMemoria[] = [];
  const apagar = new Map<TipoMemoria, string[]>();
  for (const [id, valor] of Object.entries(pendentes)) {
    const partes = separarIdMemoria(id);
    if (!partes) continue;
    const [tipo, chave] = partes;
    if (valor === null || valor === undefined || valor === false)
      apagar.set(tipo, [...(apagar.get(tipo) ?? []), chave]);
    else gravar.push({ kind: tipo, offer_key: chave, value: valor });
  }
  return { gravar, apagar };
}

/**
 * Envia a fila. Só tira da fila o que foi enviado e não mudou durante o
 * envio. Falha de rede: a fila fica para a próxima vez.
 */
export async function enviarMemoriasPendentes(escopo: EscopoOfertas): Promise<void> {
  const enviadas = lerMemoriasPendentes(escopo);
  if (!Object.keys(enviadas).length) return;
  const cabecalho = await autorizacao(escopo);
  const { gravar, apagar } = agruparPendentes(enviadas);
  for (let i = 0; i < gravar.length; i += 500) {
    const lote = gravar.slice(i, i + 500).map((linha) => ({
      ...linha,
      value: linha.value as Json,
      user_id: escopo.usuarioId,
      last_used_on: hojeIso(),
    }));
    const { error } = await supabase
      .from("offer_memories")
      .upsert(lote, { onConflict: "user_id,kind,offer_key" })
      .setHeader("Authorization", cabecalho);
    if (error) throw error;
  }
  for (const [tipo, chaves] of apagar)
    for (let i = 0; i < chaves.length; i += 100) {
      const { error } = await supabase
        .from("offer_memories")
        .delete()
        .eq("user_id", escopo.usuarioId)
        .eq("kind", tipo)
        .in("offer_key", chaves.slice(i, i + 100))
        .setHeader("Authorization", cabecalho);
      if (error) throw error;
    }
  const atuais = lerMemoriasPendentes(escopo);
  for (const [id, valor] of Object.entries(enviadas))
    if (JSON.stringify(atuais[id]) === JSON.stringify(valor)) delete atuais[id];
  gravarLocal(escopo.local, MEMORIAS_PENDENTES_KEY, JSON.stringify(atuais), () => undefined);
}

export async function baixarMemoriasDaConta(escopo: EscopoOfertas): Promise<LinhaMemoria[]> {
  const cabecalho = await autorizacao(escopo);
  return carregarEmPaginas<LinhaMemoria>(async ({ inicio, fim, contar }) => {
    const resposta = await supabase
      .from("offer_memories")
      .select("kind, offer_key, value", contar ? { count: "exact" } : undefined)
      .eq("user_id", escopo.usuarioId)
      .order("kind")
      .order("offer_key")
      .range(inicio, fim)
      .setHeader("Authorization", cabecalho);
    if (resposta.error) throw resposta.error;
    return { dados: (resposta.data ?? []) as LinhaMemoria[], total: resposta.count };
  });
}

export interface MemoriasDaTela {
  imagens: Record<string, string>;
  revisoes: string[];
  custos: Record<string, string[]>;
}

/** Memórias da conta com a fila local por cima (o que ainda não subiu). */
export function memoriasDaConta(
  linhas: readonly LinhaMemoria[],
  pendentes: MemoriasPendentes,
): MemoriasDaTela {
  const porId = new Map<string, unknown>(
    linhas.map((linha) => [idMemoria(linha.kind, linha.offer_key), linha.value]),
  );
  for (const [id, valor] of Object.entries(pendentes)) porId.set(id, valor);
  const memorias: MemoriasDaTela = { imagens: {}, revisoes: [], custos: {} };
  for (const [id, valor] of porId) {
    const partes = separarIdMemoria(id);
    if (!partes || valor === null || valor === undefined || valor === false) continue;
    const [tipo, chave] = partes;
    if (tipo === "imagem" && typeof valor === "string" && valor.trim())
      memorias.imagens[chave] = valor;
    else if (tipo === "revisao") memorias.revisoes.push(chave);
    else if (tipo === "custo" && Array.isArray(valor)) memorias.custos[chave] = valor.map(String);
  }
  memorias.revisoes.sort();
  return memorias;
}

/** Linhas para a primeira subida das memórias que só existiam neste navegador. */
export function pendentesDasMemoriasLocais(memorias: MemoriasDaTela): MemoriasPendentes {
  const pendentes: MemoriasPendentes = {};
  for (const [chave, url] of Object.entries(memorias.imagens))
    pendentes[idMemoria("imagem", chave)] = url;
  for (const chave of memorias.revisoes) pendentes[idMemoria("revisao", chave)] = true;
  for (const [chave, assinaturas] of Object.entries(memorias.custos))
    pendentes[idMemoria("custo", chave)] = assinaturas;
  return pendentes;
}

/** Atualiza o último uso e remove o que passou de 150 dias (ou do teto). */
export async function manterMemoriasDaConta(
  escopo: EscopoOfertas,
  chavesEmUso: readonly string[],
  dias: number,
  limite: number,
): Promise<void> {
  const cabecalho = await autorizacao(escopo);
  if (chavesEmUso.length) {
    const { error } = await supabase
      .rpc("marcar_uso_memorias_ofertas", { p_chaves: [...new Set(chavesEmUso)] })
      .setHeader("Authorization", cabecalho);
    if (error) throw error;
  }
  const { error } = await supabase
    .rpc("podar_memorias_ofertas", { p_dias: dias, p_limite: limite })
    .setHeader("Authorization", cabecalho);
  if (error) throw error;
}

function hojeIso(): string {
  return new Date().toISOString().slice(0, 10);
}
