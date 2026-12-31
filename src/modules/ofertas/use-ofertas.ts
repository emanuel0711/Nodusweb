import { lerEntradaLegada } from "@/shared/recuperar-ofertas";
import { useOperacoesConta } from "@/hooks/use-operacoes-conta";
import {
  criarEscopoOfertas,
  tokenDoUsuario,
  type EscopoOfertas,
} from "@/shared/armazenamento-ofertas";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  executarExportacaoUnica,
  mensagemSucessoExportacao,
  motivoBloqueioExportacao,
  type ResultadoTarefaExportacao,
} from "./exportacao-clube";
import { useCarrosseis } from "./use-carrosseis";
import {
  DIAS_RETENCAO_MEMORIA,
  LIMITE_CHAVES_MEMORIA,
  MEMORY_USAGE_KEY,
  gravarLocal,
  podarMemorias,
  type UsoMemoria,
} from "./memoria-local";
import {
  MEMORIAS_ENVIADAS_KEY,
  MEMORIAS_PENDENTES_KEY,
  baixarMemoriasDaConta,
  enfileirarMemoria,
  enviarMemoriasPendentes,
  idMemoria,
  lerMemoriasPendentes,
  manterMemoriasDaConta,
  memoriasDaConta,
  pendentesDasMemoriasLocais,
} from "./conta-ofertas";
import { useRascunhoConta } from "./use-rascunho-conta";
import { dataHoraParaClube } from "@/shared/data-hora";
import { supabase } from "@/integrations/supabase/client";
import {
  carregarTodosProdutos,
  limparCodigo,
  limparEan,
  type Produto,
} from "@/modules/catalogo/catalogo";
import {
  chaveBaseOferta,
  codigoProduto,
  normalizarCodigos,
} from "@/modules/ofertas/codigos-oferta";

import type { ModoAgrupamento } from "./agrupamento-oferta";
import type { FardoManual } from "./fardos";
import { contarDigitadas } from "./ofertas-digitadas";
import { NOTA_MINIMA, precisaRevisao } from "./pendencias";
import {
  precisaVerificarLeitura,
  resumoTemAviso,
  textoResumoLeitura,
  type ResumoLeitura,
} from "./verificar-leitura";
import { carregarEmPaginas } from "@/shared/paginacao";
import type { LinhaPlanilha } from "@/modules/planilhas/campos";
import type { LeituraPlanilha } from "@/modules/planilhas/planilha";
import type { MapeamentoColunas } from "@/modules/planilhas/ingestao";
import {
  processarLinhasOfertasEmLotes,
  aplicarFardoManual,
  cruzarLinhaComAgrupamento,
  cruzarOferta,
  manterAjustesManuais,
  manterRevisoesManuais,
  acharOferta,
  aplicarConferenciasDeCusto,
  lembrarConferenciaDeCusto,
  type MemoriaCustos,
  conferirCusto,
  conferirCustoPorId,
  nomeExibido,
  camposLidosPeloLeitorAtual,
  contarPrecosIlegiveis,
  ofertaParaExportar,
  renomearOferta,
  garantirIds,
  manterIdentidade,
  mapearEmLotes,
  mudancaComRevisao,
  MOTIVO_SEPARACAO_POR_VARIANTE,
  type Oferta,
} from "./processar-ofertas";
import {
  chaveMemoriaOferta,
  mesmaSelecao,
  reagruparOfertas,
  recalcularPeloNomeCruzado,
  reprocessarMatch,
  temSelecaoManual,
} from "./reprocessar-match";
import { confirmar } from "@/components/confirmar";

const STORAGE_KEY = "nodus:rascunho-ofertas";
const MEMORY_KEY = "nodus:memoria-eans";
const MEMORY_IMAGES_KEY = "nodus:memoria-imagens";
const MEMORY_REVIEWS_KEY = "nodus:memoria-revisoes";
const MEMORY_COSTS_KEY = "nodus:memoria-custos";

/** Planilha cujo layout não foi reconhecido: o diálogo de mapeamento responde. */
export interface PedidoMapeamento {
  nomeArquivo: string;
  leitura: LeituraPlanilha;
  sugestao: MapeamentoColunas;
}
export interface EscolhaMapeamento {
  mapeamento: MapeamentoColunas;
  /** Lembrar o layout neste navegador para a próxima planilha igual. */
  lembrar: boolean;
}

export interface ItemMemoriaEans {
  codigos: string[];
  candidatos: string[];
  /** Última versão confirmada pelo relógio do servidor. */
  atualizadoEm: string;
  pendente: boolean;
  conflito: boolean;
}

type MemoriaEans = Record<string, ItemMemoriaEans>;
type MemoriaImagens = Record<string, string>;

function lerMemoriaRevisoes(escopo: EscopoOfertas): Set<string> {
  try {
    const salva = JSON.parse(escopo.local.getItem(MEMORY_REVIEWS_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(salva) ? salva.map(String) : []);
  } catch {
    return new Set();
  }
}

function lerMemoriaCustos(escopo: EscopoOfertas): MemoriaCustos {
  try {
    const salva = JSON.parse(escopo.local.getItem(MEMORY_COSTS_KEY) ?? "{}") as unknown;
    if (!salva || typeof salva !== "object" || Array.isArray(salva)) return {};
    return Object.fromEntries(
      Object.entries(salva as Record<string, unknown>)
        .filter(([, valor]) => Array.isArray(valor))
        .map(([chave, valor]) => [chave, (valor as unknown[]).map(String)]),
    );
  } catch {
    return {};
  }
}

/** Revisões e conferências de custo lembradas neste navegador. */
function aplicarMemoriaRevisoes(escopo: EscopoOfertas, ofertas: Oferta[]): Oferta[] {
  const memoria = lerMemoriaRevisoes(escopo);
  return aplicarConferenciasDeCusto(lerMemoriaCustos(escopo), ofertas).map((oferta) =>
    memoria.has(chaveMemoriaOferta(oferta)) && !oferta.motivoRevisao
      ? { ...oferta, revisadoManualmente: true }
      : oferta,
  );
}

function lerUsoMemoria(escopo: EscopoOfertas): UsoMemoria {
  try {
    const salvo = JSON.parse(escopo.local.getItem(MEMORY_USAGE_KEY) ?? "{}") as unknown;
    if (!salvo || typeof salvo !== "object" || Array.isArray(salvo)) return {};
    return Object.fromEntries(
      Object.entries(salvo as Record<string, unknown>).filter(
        ([, dia]) => typeof dia === "number" && Number.isFinite(dia),
      ),
    ) as UsoMemoria;
  } catch {
    return {};
  }
}

/** Chaves das ofertas da tela: o custo usa o nome da planilha; as demais, o do cruzamento. */
function chavesEmUso(ofertas: readonly Oferta[]): string[] {
  return ofertas.flatMap((oferta) => [
    ...new Set([chaveBaseOferta(oferta.nome), chaveMemoriaOferta(oferta)]),
  ]);
}

/**
 * Registra o uso das memórias de imagem, revisão e custo pelas ofertas da
 * tela e remove o que não aparece há mais de 150 dias (ou passa do teto). A
 * memória de códigos (sincronizada com o servidor) não é tocada.
 */
function manterMemoriasLocais(escopo: EscopoOfertas, ofertas: readonly Oferta[]) {
  const antes = {
    imagens: lerMemoriaImagens(escopo),
    revisoes: [...lerMemoriaRevisoes(escopo)],
    custos: lerMemoriaCustos(escopo),
    uso: lerUsoMemoria(escopo),
  };
  const depois = podarMemorias(antes, chavesEmUso(ofertas), Date.now());
  if (Object.keys(depois.imagens).length !== Object.keys(antes.imagens).length)
    gravarLocal(escopo.local, MEMORY_IMAGES_KEY, JSON.stringify(depois.imagens));
  if (depois.revisoes.length !== antes.revisoes.length)
    gravarLocal(escopo.local, MEMORY_REVIEWS_KEY, JSON.stringify(depois.revisoes));
  if (Object.keys(depois.custos).length !== Object.keys(antes.custos).length)
    gravarLocal(escopo.local, MEMORY_COSTS_KEY, JSON.stringify(depois.custos));
  gravarLocal(escopo.local, MEMORY_USAGE_KEY, JSON.stringify(depois.uso));
}

/** Marca o uso das memórias pelas ofertas que acabaram de entrar na tela. */
function registrarUsoDasMemorias(escopo: EscopoOfertas, ofertas: readonly Oferta[]) {
  manterMemoriasLocais(escopo, ofertas);
  void manterMemoriasDaConta(
    escopo,
    chavesEmUso(ofertas),
    DIAS_RETENCAO_MEMORIA,
    LIMITE_CHAVES_MEMORIA,
  ).catch(() => undefined);
}

/**
 * Memórias de imagem, revisão e custo na conta: envia o que mudou neste
 * navegador, sobe uma vez o que só existia aqui e passa a usar a cópia da
 * conta (com o que ainda não subiu por cima). Depois marca o uso e poda.
 */
async function sincronizarMemoriasComConta(escopo: EscopoOfertas, ofertas: readonly Oferta[]) {
  await enviarMemoriasPendentes(escopo);
  let linhas = await baixarMemoriasDaConta(escopo);
  if (!escopo.local.getItem(MEMORIAS_ENVIADAS_KEY)) {
    const naConta = new Set(linhas.map((linha) => idMemoria(linha.kind, linha.offer_key)));
    const daqui = pendentesDasMemoriasLocais({
      imagens: lerMemoriaImagens(escopo),
      revisoes: [...lerMemoriaRevisoes(escopo)],
      custos: lerMemoriaCustos(escopo),
    });
    const faltam = Object.entries(daqui).filter(([id]) => !naConta.has(id));
    if (faltam.length) {
      const fila = { ...Object.fromEntries(faltam), ...lerMemoriasPendentes(escopo) };
      gravarLocal(escopo.local, MEMORIAS_PENDENTES_KEY, JSON.stringify(fila));
      await enviarMemoriasPendentes(escopo);
      linhas = await baixarMemoriasDaConta(escopo);
    }
    gravarLocal(escopo.local, MEMORIAS_ENVIADAS_KEY, "1", () => undefined);
  }
  const memorias = memoriasDaConta(linhas, lerMemoriasPendentes(escopo));
  gravarLocal(escopo.local, MEMORY_IMAGES_KEY, JSON.stringify(memorias.imagens));
  gravarLocal(escopo.local, MEMORY_REVIEWS_KEY, JSON.stringify(memorias.revisoes));
  gravarLocal(escopo.local, MEMORY_COSTS_KEY, JSON.stringify(memorias.custos));
  await manterMemoriasDaConta(
    escopo,
    chavesEmUso(ofertas),
    DIAS_RETENCAO_MEMORIA,
    LIMITE_CHAVES_MEMORIA,
  );
}

/** Lê o rascunho vindo da conta; `null` se não tiver o formato esperado. */
function rascunhoValido(payload: unknown): Rascunho | null {
  if (!payload || typeof payload !== "object") return null;
  const dados = payload as Partial<Rascunho>;
  if (!Array.isArray(dados.ofertas)) return null;
  const texto = (valor: unknown) => (typeof valor === "string" ? valor : "");
  return {
    ofertas: dados.ofertas,
    nomeArquivo: texto(dados.nomeArquivo),
    carrossel: texto(dados.carrossel),
    ativarEm: texto(dados.ativarEm),
    inativarEm: texto(dados.inativarEm),
  };
}

function lerMemoriaImagens(escopo: EscopoOfertas): MemoriaImagens {
  try {
    const salva = JSON.parse(escopo.local.getItem(MEMORY_IMAGES_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    return Object.fromEntries(
      Object.entries(salva).filter(([, url]) => typeof url === "string" && Boolean(url.trim())),
    ) as MemoriaImagens;
  } catch {
    return {};
  }
}

function aplicarMemoriaImagens(escopo: EscopoOfertas, ofertas: Oferta[]): Oferta[] {
  const memoria = lerMemoriaImagens(escopo);
  return ofertas.map((oferta) => {
    const imagem = memoria[chaveMemoriaOferta(oferta)];
    return imagem
      ? {
          ...oferta,
          imagem: oferta.imagem?.trim() ? oferta.imagem : imagem,
          imagemRevisadaManualmente: true,
        }
      : oferta;
  });
}

function normalizarItemMemoria(valor: unknown): ItemMemoriaEans | null {
  if (Array.isArray(valor)) {
    const codigos = valor.map(String).filter(Boolean);
    return { codigos, candidatos: [], atualizadoEm: "", pendente: true, conflito: false };
  }
  if (!valor || typeof valor !== "object") return null;
  const item = valor as Partial<ItemMemoriaEans>;
  if (!Array.isArray(item.codigos)) return null;
  return {
    codigos: item.codigos.map(String).filter(Boolean),
    candidatos: Array.isArray(item.candidatos) ? item.candidatos.map(String).filter(Boolean) : [],
    atualizadoEm: typeof item.atualizadoEm === "string" ? item.atualizadoEm : "",
    // Registros anteriores não informavam se a última tentativa chegou ao servidor.
    // Reenviá-los uma vez evita perder escolhas que ficaram somente neste navegador.
    pendente: typeof item.pendente === "boolean" ? item.pendente : true,
    conflito: typeof item.conflito === "boolean" ? item.conflito : false,
  };
}

function lerMemoria(escopo: EscopoOfertas): MemoriaEans {
  try {
    const salva = JSON.parse(escopo.local.getItem(MEMORY_KEY) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(salva)
        .map(([chave, valor]) => [chave, normalizarItemMemoria(valor)] as const)
        .filter((item): item is [string, ItemMemoriaEans] => Boolean(item[1])),
    );
  } catch {
    return {};
  }
}

function mesmosCodigos(a: string[], b: string[]): boolean {
  const esquerda = [...new Set(a)].sort();
  const direita = [...new Set(b)].sort();
  return esquerda.length === direita.length && esquerda.every((codigo, i) => codigo === direita[i]);
}

function aplicarMemoria(escopo: EscopoOfertas, ofertas: Oferta[], catalogo: Produto[]): Oferta[] {
  const memoria = lerMemoria(escopo);
  const indices = new Map<
    boolean,
    { permitidos: Set<string>; produtosPorCodigo: Map<string, Produto> }
  >();
  const obterIndice = (porQuilo: boolean) => {
    const existente = indices.get(porQuilo);
    if (existente) return existente;
    const produtosPorCodigo = new Map<string, Produto>();
    for (const produto of catalogo) {
      const codigo = codigoProduto(produto, porQuilo);
      if (codigo) produtosPorCodigo.set(codigo, produto);
    }
    const criado = { permitidos: new Set(produtosPorCodigo.keys()), produtosPorCodigo };
    indices.set(porQuilo, criado);
    return criado;
  };

  return ofertas.map((oferta) => {
    const lembranca = memoria[chaveMemoriaOferta(oferta)];
    if (!lembranca) return oferta;
    const { permitidos, produtosPorCodigo } = obterIndice(oferta.porQuilo);
    const codigos = lembranca.codigos.filter((codigo) => permitidos.has(codigo));
    const candidatosAtuais = Object.keys(
      oferta.decisoesPorCodigo ?? oferta.nomesPorCodigo ?? {},
    ).filter((codigo) => permitidos.has(codigo));
    const catalogoMudou = lembranca.candidatos.length
      ? !mesmosCodigos(lembranca.candidatos, candidatosAtuais)
      : candidatosAtuais.some((codigo) => !lembranca.codigos.includes(codigo));
    if (!codigos.length) {
      return {
        ...oferta,
        motivoRevisao:
          "Os códigos lembrados não existem mais no catálogo. Revise os itens compatíveis.",
      };
    }
    const imagem = codigos
      .map(
        (codigo) =>
          oferta.imagemPorCodigo?.[codigo] ?? produtosPorCodigo.get(codigo)?.image_url ?? "",
      )
      .find((url): url is string => Boolean(url?.trim()));
    const nomesPorCodigo = {
      ...oferta.nomesPorCodigo,
      ...Object.fromEntries(
        codigos.map((codigo) => [
          codigo,
          produtosPorCodigo.get(codigo)?.description ??
            oferta.nomesPorCodigo?.[codigo] ??
            `Código ${codigo}`,
        ]),
      ),
    };
    const imagemPorCodigo = {
      ...oferta.imagemPorCodigo,
      ...Object.fromEntries(
        codigos.map((codigo) => [
          codigo,
          oferta.imagemPorCodigo?.[codigo] ?? produtosPorCodigo.get(codigo)?.image_url ?? "",
        ]),
      ),
    };
    return {
      ...oferta,
      codigos,
      codigo: codigos.join(";"),
      ean: oferta.porQuilo ? "" : codigos[0]!,
      codigoInterno: oferta.porQuilo ? codigos[0]! : "",
      codigosEditados: true,
      codigoRevisadoManualmente: !catalogoMudou && !lembranca.conflito,
      revisadoManualmente: false,
      nomesPorCodigo,
      imagemPorCodigo,
      encontrado: codigos.map((codigo) => nomesPorCodigo[codigo]).join(" / ") || oferta.encontrado,
      imagem: imagem ?? oferta.imagem,
      nota: catalogoMudou || lembranca.conflito ? Math.min(oferta.nota, 0.99) : 1,
      motivoRevisao: lembranca.conflito
        ? "Existe uma correção mais recente em outro computador. Confira e escolha novamente."
        : catalogoMudou
          ? "O catálogo mudou desde a última escolha. Confira os itens compatíveis."
          : null,
    };
  });
}

async function sincronizarMemoriaDoServidor(escopo: EscopoOfertas) {
  const { data: sessao } = await supabase.auth.getSession();
  const token = tokenDoUsuario(escopo.usuarioId, sessao.session);
  // A memória passa de mil escolhas com o tempo: sem paginar, o servidor
  // devolveria só a primeira página e o resto pareceria inexistente.
  let data;
  try {
    data = await carregarEmPaginas(async ({ inicio, fim, contar }) => {
      const resposta = await supabase
        .from("offer_match_memory")
        .select(
          "offer_key, codes, candidate_codes, updated_at",
          contar ? { count: "exact" } : undefined,
        )
        .order("offer_key")
        .range(inicio, fim)
        .setHeader("Authorization", `Bearer ${token}`);
      if (resposta.error) throw resposta.error;
      return { dados: resposta.data ?? [], total: resposta.count };
    });
  } catch {
    return;
  }
  const remotos = new Map(data.map((item) => [item.offer_key, item]));
  const memoria = lerMemoria(escopo);
  let encontrouConflito = false;

  // Primeiro compara a versão conhecida por este navegador com o servidor.
  // Assim uma aba antiga nunca publica sua cópia por cima de uma correção nova.
  for (const [chave, item] of Object.entries(memoria)) {
    if (!item.pendente) continue;
    const remoto = remotos.get(chave);
    if (remoto && item.atualizadoEm !== remoto.updated_at) {
      memoria[chave] = {
        ...item,
        atualizadoEm: remoto.updated_at,
        pendente: false,
        conflito: true,
      };
      encontrouConflito = true;
      continue;
    }
    try {
      const atualizadoEm = await salvarMemoriaNoServidor(
        escopo,
        chave,
        item.codigos,
        item.candidatos,
        item.atualizadoEm || null,
      );
      if (!atualizadoEm) continue;
      memoria[chave] = {
        ...item,
        atualizadoEm,
        pendente: false,
        conflito: false,
      };
      remotos.set(chave, {
        offer_key: chave,
        codes: item.codigos,
        candidate_codes: item.candidatos,
        updated_at: atualizadoEm,
      });
    } catch {
      // A escolha continua marcada como pendente para a próxima sincronização.
    }
  }

  for (const item of remotos.values()) {
    const local = memoria[item.offer_key];
    if (local?.pendente || local?.conflito) continue;
    memoria[item.offer_key] = {
      codigos: item.codes,
      candidatos: item.candidate_codes ?? [],
      atualizadoEm: item.updated_at,
      pendente: false,
      conflito: false,
    };
  }
  gravarLocal(escopo.local, MEMORY_KEY, JSON.stringify(memoria));
  if (encontrouConflito)
    toast.warning(
      "Há uma correção mais recente em outro computador. O item foi marcado para revisão.",
    );
}

function confirmarMemoriaSincronizada(
  escopo: EscopoOfertas,
  chave: string,
  codigosEnviados: string[],
  candidatosEnviados: string[],
  atualizadoEm: string,
) {
  const memoria = lerMemoria(escopo);
  const atual = memoria[chave];
  if (!atual) return;

  if (!mesmosCodigos(atual.codigos, codigosEnviados)) {
    memoria[chave] = { ...atual, pendente: true };
  } else {
    const candidatosAindaSaoOsMesmos = mesmosCodigos(atual.candidatos, candidatosEnviados);
    memoria[chave] = {
      ...atual,
      atualizadoEm,
      pendente: !candidatosAindaSaoOsMesmos,
      conflito: false,
    };
  }
  gravarLocal(escopo.local, MEMORY_KEY, JSON.stringify(memoria));
}

async function salvarMemoriaNoServidor(
  escopo: EscopoOfertas,
  chave: string,
  codigos: string[],
  candidatos: string[],
  atualizadoEm: string | null,
): Promise<string | null> {
  const { data: sessao } = await supabase.auth.getSession();
  const token = tokenDoUsuario(escopo.usuarioId, sessao.session);
  const { data, error } = await supabase
    .rpc("save_offer_match_memory", {
      p_offer_key: chave,
      p_codes: codigos,
      p_candidate_codes: candidatos,
      p_updated_at: atualizadoEm,
    })
    .setHeader("Authorization", `Bearer ${token}`);
  if (error) throw error;
  return typeof data === "string" && data ? data : null;
}

/** Rascunho da aba Ofertas, como fica salvo no navegador. */
export interface Rascunho {
  ofertas: Oferta[];
  nomeArquivo: string;
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

function compactarOfertaParaRascunho(oferta: Oferta): Oferta {
  const compacta = { ...oferta };
  // Estes mapas são derivados do catálogo e podem conter centenas de entradas.
  // Eles são reconstruídos ao reabrir a página, portanto não precisam bloquear
  // a interface sendo serializados em toda alteração.
  delete compacta.decisoesPorCodigo;
  delete compacta.nomesPorCodigo;
  delete compacta.imagemPorCodigo;
  return compacta;
}

/** Rascunho salvo da aba Ofertas (a planilha de ofertas ativa), ou `null`. */
export function lerRascunho(escopo: EscopoOfertas): Rascunho | null {
  try {
    const salvo = escopo.local.getItem(STORAGE_KEY) ?? escopo.sessao.getItem(STORAGE_KEY);
    return salvo ? (JSON.parse(salvo) as Rascunho) : null;
  } catch {
    return null;
  }
}

export function separarCodigos(valor: unknown, ean = false): string[] {
  return normalizarCodigos([
    String(valor ?? "")
      .split(/[;,|\n]+/)
      .map((codigo) => (ean ? limparEan(codigo) : limparCodigo(codigo)))
      .filter(Boolean)
      .join(";"),
  ]);
}

/** Escolhas lembradas (códigos, imagem, custo e revisão) nas ofertas recém-cruzadas. */
function aplicarMemorias(escopo: EscopoOfertas, ofertas: Oferta[], catalogo: Produto[]): Oferta[] {
  return garantirIds(
    aplicarMemoriaRevisoes(
      escopo,
      aplicarMemoriaImagens(escopo, aplicarMemoria(escopo, ofertas, catalogo)),
    ),
  );
}

const CAMPOS_AGRUPAMENTO = [
  "origemId",
  "nomeOriginal",
  "modoAgrupamento",
  "agrupamentoDetectado",
  "motivoAgrupamento",
] as const satisfies ReadonlyArray<keyof Oferta>;

function atualizarComCatalogo(escopo: EscopoOfertas, oferta: Oferta, catalogo: Produto[]): Oferta {
  return recalcularPeloNomeCruzado(oferta, (alvo) => cruzarComCatalogo(escopo, alvo, catalogo));
}

function cruzarComCatalogo(escopo: EscopoOfertas, oferta: Oferta, catalogo: Produto[]): Oferta {
  if (oferta.modoAgrupamento === "grouped" && oferta.origemId && oferta.nomeOriginal) {
    const [unida] = cruzarLinhaComAgrupamento(
      oferta.linhaOrigem ?? {
        PRODUTO: oferta.nomeOriginal,
        OFERTA: oferta.preco,
        CLUBE: oferta.precoClube,
        LIMITE: oferta.limiteBruto,
      },
      catalogo,
      oferta.origemId,
      "grouped",
      oferta.nomeOriginal,
      oferta.fardoManual,
    );
    if (unida && !oferta.codigosEditados)
      return manterIdentidade(
        oferta,
        manterRevisoesManuais(
          oferta,
          manterAjustesManuais(oferta, { ...unida, imagem: oferta.imagem || unida.imagem }),
        ),
      );
  }
  const agrupamento = Object.fromEntries(
    CAMPOS_AGRUPAMENTO.filter((campo) => oferta[campo] !== undefined).map((campo) => [
      campo,
      oferta[campo],
    ]),
  ) as Partial<Oferta>;
  const atualizada = cruzarOferta(
    {
      ...oferta.linhaOrigem,
      PRODUTO: oferta.nome,
      OFERTA: oferta.preco,
      CLUBE: oferta.precoClube,
      LIMITE: oferta.limiteBruto,
    },
    catalogo,
    oferta.nome,
    oferta.excecoes,
    oferta.fardoManual,
  );
  if (!atualizada) return oferta;
  const conferida = manterAjustesManuais(oferta, {
    ...atualizada,
    ...agrupamento,
    imagem: oferta.imagem || atualizada.imagem,
  });
  return manterIdentidade(
    oferta,
    manterRevisoesManuais(
      oferta,
      oferta.codigosEditados ? aplicarMemoria(escopo, [conferida], catalogo)[0]! : conferida,
    ),
  );
}

export function useOfertas(usuarioId: string) {
  const escopo = useMemo(
    () => criarEscopoOfertas(usuarioId, window.localStorage, window.sessionStorage),
    [usuarioId],
  );
  const queryClient = useQueryClient();
  const { iniciar } = useOperacoesConta();
  const { carrosseis, carrosseisSomenteLocal, adicionarCarrossel } = useCarrosseis(escopo);
  const processamentoEmCurso = useRef(false);
  const reprocessamentoEmCurso = useRef(false);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  const [entradaLegada, setEntradaLegada] = useState(() =>
    lerEntradaLegada(
      window.localStorage.getItem(STORAGE_KEY) ?? window.sessionStorage.getItem(STORAGE_KEY),
    ),
  );
  const campoArquivo = useRef<HTMLInputElement>(null);
  // Ler e analisar o rascunho pode envolver um JSON grande. Faça isso somente
  // na montagem; reler em cada renderização travava a digitação da tabela.
  const [rascunho] = useState<Rascunho | null>(() => lerRascunho(escopo));
  const tinhaRascunho = useRef(Boolean(rascunho?.ofertas.length));
  const temporizadoresMemoria = useRef(new Map<string, number>());
  const [processando, setProcessando] = useState(false);
  const [pedidoMapeamento, setPedidoMapeamento] = useState<PedidoMapeamento | null>(null);
  const respostaMapeamento = useRef<((escolha: EscolhaMapeamento | null) => void) | null>(null);
  const [nomeArquivo, setNomeArquivo] = useState(rascunho?.nomeArquivo ?? "");
  /** Resumo da última importação desta tela; some ao remover a planilha. */
  const [resumoLeitura, setResumoLeitura] = useState<ResumoLeitura | null>(null);
  const [ofertas, setOfertas] = useState<Oferta[]>(() =>
    garantirIds(
      aplicarMemoriaRevisoes(escopo, aplicarMemoriaImagens(escopo, rascunho?.ofertas ?? [])),
    ),
  );
  // Fixa: rascunhos antigos com outra "Sensibilidade" salva passam a usar o padrão.
  const notaMinima = NOTA_MINIMA;
  const [modalAberto, setModalAberto] = useState(false);
  const [gerandoPlanilha, setGerandoPlanilha] = useState(false);
  const exportacaoEmCurso = useRef(false);
  const [modalVisualizacao, setModalVisualizacao] = useState<Oferta | null>(null);
  /** Lista atual para tarefas assíncronas que começam com a lista do momento. */
  const ofertasAtuais = useRef(ofertas);
  useEffect(() => {
    ofertasAtuais.current = ofertas;
  }, [ofertas]);
  const [selecaoExpandida, setSelecaoExpandida] = useState(false);
  const [carrossel, setCarrossel] = useState(rascunho?.carrossel ?? "");
  const [ativarEm, setAtivarEm] = useState(rascunho?.ativarEm ?? "");
  const [inativarEm, setInativarEm] = useState(rascunho?.inativarEm ?? "");

  useEffect(() => {
    void sincronizarMemoriaDoServidor(escopo).catch(() => undefined);
    manterMemoriasLocais(escopo, ofertasAtuais.current);
    void sincronizarMemoriasComConta(escopo, ofertasAtuais.current).catch(() => undefined);
  }, [escopo]);

  // Mudanças nas memórias vão para a conta em lote, um pouco depois.
  const envioMemorias = useRef<number | null>(null);
  function agendarEnvioMemorias() {
    if (envioMemorias.current !== null) window.clearTimeout(envioMemorias.current);
    envioMemorias.current = window.setTimeout(() => {
      envioMemorias.current = null;
      void enviarMemoriasPendentes(escopo).catch(() => undefined);
    }, 1_500);
  }
  useEffect(
    () => () => {
      if (envioMemorias.current !== null) window.clearTimeout(envioMemorias.current);
    },
    [],
  );

  const rascunhoConta = useRascunhoConta({
    escopo,
    textoInicial: rascunho ? JSON.stringify(rascunho) : null,
    adotar: (payload) => {
      const novo = rascunhoValido(payload);
      recalculo.current?.abort();
      setOfertas(
        garantirIds(
          aplicarMemoriaRevisoes(escopo, aplicarMemoriaImagens(escopo, novo?.ofertas ?? [])),
        ),
      );
      setNomeArquivo(novo?.nomeArquivo ?? "");
      setResumoLeitura(null);
      setCarrossel(novo?.carrossel ?? "");
      setAtivarEm(novo?.ativarEm ?? "");
      setInativarEm(novo?.inativarEm ?? "");
      setModalVisualizacao(null);
      if (novo?.ofertas.length) recalcularDepois.current = true;
    },
  });
  const primeiraGravacao = useRef(true);

  // Gravação do rascunho com atraso curto, para não serializar a lista a cada
  // tecla. A gravação pendente fica em `salvarPendente` e é feita na hora ao
  // sair da página ou do componente: antes ela era descartada, e a última
  // revisão (até 450 ms antes) se perdia ao recarregar ou trocar de tela.
  const salvarPendente = useRef<(() => void) | null>(null);
  useEffect(() => {
    const naMontagem = primeiraGravacao.current;
    primeiraGravacao.current = false;
    if (!ofertas.length && !nomeArquivo) {
      salvarPendente.current = null;
      escopo.local.removeItem(STORAGE_KEY);
      escopo.sessao.removeItem(STORAGE_KEY);
      if (!naMontagem) rascunhoConta.mudou(null);
      return;
    }
    const salvar = () => {
      salvarPendente.current = null;
      const texto = JSON.stringify({
        ofertas: ofertas.map(compactarOfertaParaRascunho),
        nomeArquivo,
        carrossel,
        ativarEm,
        inativarEm,
      });
      if (!naMontagem) rascunhoConta.mudou(texto);
      // Sem espaço no armazenamento do navegador, o rascunho fica ao menos
      // nesta aba (sessionStorage) e a cópia antiga sai, para não ser
      // reaberta no lugar da atual. O aviso aparece uma vez.
      if (gravarLocal(escopo.local, STORAGE_KEY, texto)) {
        escopo.sessao.removeItem(STORAGE_KEY);
        return;
      }
      if (gravarLocal(escopo.sessao, STORAGE_KEY, texto, () => undefined))
        escopo.local.removeItem(STORAGE_KEY);
    };
    salvarPendente.current = salvar;
    const temporizador = window.setTimeout(salvar, 450);
    return () => window.clearTimeout(temporizador);
    // `rascunhoConta` muda a cada renderização; as funções dele leem refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ofertas, nomeArquivo, carrossel, ativarEm, inativarEm, escopo]);

  useEffect(() => {
    const salvarAgora = () => salvarPendente.current?.();
    window.addEventListener("pagehide", salvarAgora);
    return () => {
      window.removeEventListener("pagehide", salvarAgora);
      salvarAgora();
    };
  }, []);

  useEffect(
    () => () => {
      for (const temporizador of temporizadoresMemoria.current.values())
        window.clearTimeout(temporizador);
    },
    [],
  );

  // Recalcula o rascunho com o catálogo atual: ao abrir a página e quando
  // um rascunho mais novo chega da conta.
  const recalculo = useRef<AbortController | null>(null);
  const recalcularDepois = useRef(false);
  function recalcularRascunho() {
    recalculo.current?.abort();
    const controle = new AbortController();
    recalculo.current = controle;
    void (async () => {
      const catalogo = await carregarTodosProdutos();
      controle.signal.throwIfAborted();
      // Recalcula em lotes, cedendo a thread: com o rascunho inteiro de uma
      // vez a tela ficava travada por segundos ao reabrir a aba.
      const base = ofertasAtuais.current;
      const recalculadas = await mapearEmLotes(
        base,
        (oferta) => atualizarComCatalogo(escopo, oferta, catalogo),
        12,
        controle.signal,
      );
      controle.signal.throwIfAborted();
      const porOriginal = new Map(base.map((oferta, i) => [oferta, recalculadas[i]!]));
      // Uma oferta editada durante o recálculo é recalculada a partir da
      // versão editada, para a edição não se perder.
      setOfertas((atuais) =>
        atuais.map(
          (oferta) => porOriginal.get(oferta) ?? atualizarComCatalogo(escopo, oferta, catalogo),
        ),
      );
      // O modal aberto na versão antiga passa a mostrar a recalculada. Uma
      // cópia já editada no modal fica como está: o modal acha a linha pelo id.
      setModalVisualizacao((aberta) => (aberta ? (porOriginal.get(aberta) ?? aberta) : aberta));
    })().catch(() => undefined);
  }
  useEffect(() => {
    if (tinhaRascunho.current) recalcularRascunho();
    return () => recalculo.current?.abort();
    // Só na abertura (por usuário); o rascunho vindo da conta recalcula abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escopo]);
  useEffect(() => {
    if (!recalcularDepois.current) return;
    recalcularDepois.current = false;
    recalcularRascunho();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ofertas]);

  /** Guarda a escolha de códigos da oferta (navegador e servidor). */
  function lembrarCodigos(oferta: Oferta, codigos: string[]) {
    const memoria = lerMemoria(escopo);
    const candidatos = Object.keys(oferta.decisoesPorCodigo ?? oferta.nomesPorCodigo ?? {});
    const chave = chaveMemoriaOferta(oferta);
    const atualizadoEm = memoria[chave]?.atualizadoEm ?? "";
    memoria[chave] = {
      codigos,
      candidatos,
      atualizadoEm,
      pendente: true,
      conflito: false,
    };
    gravarLocal(escopo.local, MEMORY_KEY, JSON.stringify(memoria));
    const anterior = temporizadoresMemoria.current.get(chave);
    if (anterior) window.clearTimeout(anterior);
    temporizadoresMemoria.current.set(
      chave,
      window.setTimeout(() => {
        temporizadoresMemoria.current.delete(chave);
        const maisRecente = lerMemoria(escopo)[chave];
        if (!maisRecente?.pendente) return;
        void salvarMemoriaNoServidor(
          escopo,
          chave,
          maisRecente.codigos,
          maisRecente.candidatos,
          maisRecente.atualizadoEm || null,
        )
          .then((confirmadoEm) => {
            if (confirmadoEm)
              confirmarMemoriaSincronizada(
                escopo,
                chave,
                maisRecente.codigos,
                maisRecente.candidatos,
                confirmadoEm,
              );
            else void sincronizarMemoriaDoServidor(escopo);
          })
          .catch(() =>
            toast.warning(
              "A escolha ficou salva neste navegador, mas não foi sincronizada. Tente novamente depois.",
            ),
          );
      }, 500),
    );
  }

  /** Guarda (ou apaga) a marcação "revisado" da oferta, no navegador e na conta. */
  function lembrarRevisao(chave: string, revisada: boolean) {
    const revisoes = lerMemoriaRevisoes(escopo);
    if (revisada) revisoes.add(chave);
    else revisoes.delete(chave);
    gravarLocal(escopo.local, MEMORY_REVIEWS_KEY, JSON.stringify([...revisoes]));
    enfileirarMemoria(escopo, "revisao", chave, revisada ? true : null);
    agendarEnvioMemorias();
  }

  /**
   * Edita a oferta `alvo`, achada pelo id na lista do momento (não pela
   * posição): um recálculo em segundo plano ou uma mudança de agrupamento
   * entre o clique e a gravação não faz a edição cair em outra linha.
   */
  function alterar(alvo: Oferta, mudancaPedida: Partial<Oferta>) {
    const atual = acharOferta(ofertas, alvo);
    // Códigos novos numa oferta já confirmada voltam para revisão (decisão do
    // emanuel, 10/12/2026).
    const mudanca = atual ? mudancaComRevisao(atual, mudancaPedida) : mudancaPedida;
    const codigosMudaram =
      atual &&
      Object.hasOwn(mudanca, "codigos") &&
      !mesmosCodigos(atual.codigos, mudanca.codigos ?? []);
    const confirmouCodigosAgora =
      atual && mudanca.codigoRevisadoManualmente === true && !atual.codigoRevisadoManualmente;
    if (atual && Object.hasOwn(mudanca, "codigos") && (codigosMudaram || confirmouCodigosAgora))
      lembrarCodigos(atual, mudanca.codigos ?? []);
    if (
      atual &&
      Object.hasOwn(mudanca, "imagem") &&
      String(mudanca.imagem ?? "").trim() !== atual.imagem.trim()
    ) {
      const imagens = lerMemoriaImagens(escopo);
      const chave = chaveMemoriaOferta(atual);
      const imagem = String(mudanca.imagem ?? "").trim();
      if (imagem) imagens[chave] = imagem;
      else delete imagens[chave];
      gravarLocal(escopo.local, MEMORY_IMAGES_KEY, JSON.stringify(imagens));
      enfileirarMemoria(escopo, "imagem", chave, imagem || null);
      agendarEnvioMemorias();
    }
    if (atual && Object.hasOwn(mudanca, "revisadoManualmente")) {
      lembrarRevisao(chaveMemoriaOferta(atual), Boolean(mudanca.revisadoManualmente));
    }
    setOfertas((atuais) => {
      const linha = acharOferta(atuais, atual ?? alvo);
      if (!linha) return atuais;
      return atuais.map((oferta) => {
        if (oferta !== linha) return oferta;
        const mudou = Object.entries(mudanca).some(([campo, valor]) => {
          const anterior = oferta[campo as keyof Oferta];
          return Array.isArray(anterior) && Array.isArray(valor)
            ? !mesmosCodigos(anterior.map(String), valor.map(String))
            : anterior !== valor;
        });
        if (!mudou) return oferta;
        const alterada = {
          ...oferta,
          ...mudanca,
          // Códigos escolhidos ou confirmados agora valem para o nome mostrado.
          ...(Object.hasOwn(mudanca, "codigos")
            ? { codigosEditados: true, nomeDosCodigos: nomeExibido(oferta) }
            : {}),
        };
        return alterada;
      });
    });
  }

  async function alterarAgrupamento(alvo: Oferta, modo: ModoAgrupamento) {
    let catalogo: Produto[];
    try {
      catalogo = await carregarTodosProdutos();
    } catch {
      toast.error("Não foi possível carregar o catálogo para refazer o agrupamento.");
      return;
    }
    if (!montado.current) return;
    const { erro, novas } = reagruparOfertas(ofertas, alvo, modo, catalogo);
    if (erro) {
      toast.error(erro);
      return;
    }
    // Linhas separadas pelos códigos marcados guardam a própria escolha, para
    // o recálculo (catálogo novo, rascunho reaberto) não perder os códigos.
    for (const nova of novas)
      if (nova.motivoAgrupamento === MOTIVO_SEPARACAO_POR_VARIANTE)
        lembrarCodigos(nova, nova.codigos);
    setOfertas((atuais) => {
      const atual = acharOferta(atuais, alvo);
      if (!atual) return atuais;
      const resultado = reagruparOfertas(atuais, atual, modo, catalogo);
      if (!resultado.novas.length) return resultado.ofertas;
      const preparadas = aplicarMemorias(escopo, resultado.novas, catalogo);
      const trocar = new Map(resultado.novas.map((nova, i) => [nova, preparadas[i]!]));
      return resultado.ofertas.map((oferta) => trocar.get(oferta) ?? oferta);
    });
    setModalVisualizacao((aberta) => (aberta === alvo ? null : aberta));
  }

  /**
   * Troca o nome mostrado e exportado da oferta. Devolve `false` (e nada muda)
   * quando o nome digitado é vazio, para a tabela voltar ao nome anterior.
   */
  function renomear(alvo: Oferta, digitado: string): boolean {
    const renomeada = renomearOferta(alvo, digitado);
    if (!renomeada) {
      toast.error("O nome da oferta não pode ficar vazio.");
      return false;
    }
    if (renomeada.nomeManual === alvo.nomeManual) return true;
    setOfertas((atuais) => {
      const atual = acharOferta(atuais, alvo);
      if (!atual) return atuais;
      const nova = atual === alvo ? renomeada : (renomearOferta(atual, digitado) ?? atual);
      return atuais.map((oferta) => (oferta === atual ? nova : oferta));
    });
    setModalVisualizacao((aberta) => (aberta === alvo ? renomeada : aberta));
    return true;
  }

  /**
   * "Reprocessar match": cruza a oferta de novo pelo nome mostrado, sem reenviar
   * a planilha. Códigos escolhidos ou confirmados à mão só são trocados depois
   * da confirmação, e a troca pode ser desfeita.
   */
  async function reprocessar(alvo: Oferta) {
    if (reprocessamentoEmCurso.current) return;
    reprocessamentoEmCurso.current = true;
    try {
      let catalogo: Produto[];
      try {
        catalogo = await carregarTodosProdutos();
      } catch {
        toast.error("Não foi possível carregar o catálogo para reprocessar o match.");
        return;
      }
      const cruzarDeNovo = (oferta: Oferta) =>
        reprocessarMatch(
          oferta,
          catalogo,
          (nova) => aplicarMemoria(escopo, [nova], catalogo)[0] ?? nova,
        );
      const antes = acharOferta(ofertasAtuais.current, alvo);
      if (!montado.current || !antes) return;
      const previsto = cruzarDeNovo(antes);
      if (previsto.erro !== undefined) {
        toast.error(previsto.erro);
        return;
      }
      if (previsto.codigosMudaram && temSelecaoManual(antes)) {
        const confirmou = await confirmar({
          titulo: "Trocar os códigos escolhidos à mão?",
          descricao: `O match de "${nomeExibido(antes)}" encontrou códigos diferentes dos que você escolheu ou confirmou.`,
          itens: [
            `Atuais: ${antes.codigos.join("; ")}`,
            `Novos: ${previsto.oferta.codigos.join("; ") || "nenhum código encontrado"}`,
          ],
          confirmar: "Trocar códigos",
          destrutiva: true,
        });
        if (!confirmou || !montado.current) return;
      }
      // Durante a pergunta, um recálculo em segundo plano pode ter trocado o objeto.
      const atual = acharOferta(ofertasAtuais.current, antes);
      if (!atual) return;
      const resultado = atual === antes ? previsto : cruzarDeNovo(atual);
      if (
        resultado.erro !== undefined ||
        !mesmaSelecao(atual.codigos, antes.codigos) ||
        !mesmaSelecao(resultado.oferta.codigos, previsto.oferta.codigos)
      ) {
        toast.error("A oferta mudou enquanto o match era refeito. Tente de novo.");
        return;
      }
      concluirReprocessamento(atual, resultado.oferta, resultado.codigosMudaram);
    } finally {
      reprocessamentoEmCurso.current = false;
    }
  }

  /** Troca `antes` por `depois` na lista e no modal e oferece "Desfazer". */
  function concluirReprocessamento(antes: Oferta, depois: Oferta, codigosMudaram: boolean) {
    const trocar = (de: Oferta, para: Oferta) => {
      setOfertas((atuais) => {
        const linha = acharOferta(atuais, de);
        return linha ? atuais.map((oferta) => (oferta === linha ? para : oferta)) : atuais;
      });
      setModalVisualizacao((aberta) => (aberta && acharOferta([de], aberta) ? para : aberta));
    };
    // Só apaga a revisão lembrada se ela voltaria sozinha na oferta nova.
    const chave = chaveMemoriaOferta(antes);
    const perdeuRevisao =
      Boolean(antes.revisadoManualmente) &&
      !depois.revisadoManualmente &&
      chave === chaveMemoriaOferta(depois);
    if (perdeuRevisao) lembrarRevisao(chave, false);
    trocar(antes, depois);

    const desfazer = () => {
      const atual = acharOferta(ofertasAtuais.current, depois);
      if (
        !atual ||
        nomeExibido(atual) !== nomeExibido(depois) ||
        !mesmaSelecao(atual.codigos, depois.codigos)
      ) {
        toast.info("A oferta mudou depois do reprocessamento e não foi desfeita.");
        return;
      }
      if (perdeuRevisao) lembrarRevisao(chave, true);
      trocar(atual, antes);
    };
    const opcoes = {
      description: nomeExibido(depois),
      duration: 8_000,
      action: { label: "Desfazer", onClick: desfazer },
    };
    if (!depois.codigos.length)
      toast.warning("Match reprocessado: nenhum código encontrado.", opcoes);
    else
      toast.success(
        codigosMudaram
          ? "Match reprocessado: códigos atualizados."
          : "Match reprocessado: os códigos continuam os mesmos.",
        opcoes,
      );
  }

  /** Mantém os códigos atuais para o nome editado (ex.: o nome só foi abreviado). */
  function manterCodigos(alvo: Oferta) {
    const mudanca = { nomeDosCodigos: nomeExibido(alvo) };
    alterar(alvo, mudanca);
    setModalVisualizacao((aberta) =>
      aberta && acharOferta([alvo], aberta) ? { ...aberta, ...mudanca } : aberta,
    );
  }

  /**
   * Confirma que o custo acima do preço Clube foi conferido. Vale para os
   * códigos e o preço atuais; se mudarem, o aviso volta. Acha a oferta pelo
   * id (o modal guarda uma cópia, que não serve para achar por identidade).
   */
  function conferirCustoDaOferta(alvo: Oferta) {
    const atual = acharOferta(ofertas, alvo);
    if (!atual) return;
    const custos = lembrarConferenciaDeCusto(lerMemoriaCustos(escopo), atual);
    gravarLocal(escopo.local, MEMORY_COSTS_KEY, JSON.stringify(custos));
    // O custo é lembrado pelo nome da planilha (`lembrarConferenciaDeCusto`).
    const chave = chaveBaseOferta(atual.nome);
    enfileirarMemoria(escopo, "custo", chave, custos[chave] ?? null);
    agendarEnvioMemorias();
    setOfertas((atuais) => conferirCustoPorId(atuais, atual));
    setModalVisualizacao((aberta) => (aberta ? conferirCusto(aberta) : aberta));
  }

  /** Grava a escolha manual de fardo (ou volta ao automático com `null`). */
  async function alterarFardo(alvo: Oferta, escolha: FardoManual | null) {
    let catalogo: Produto[];
    try {
      catalogo = await carregarTodosProdutos();
    } catch {
      toast.error("Não foi possível carregar o catálogo para recalcular o fardo.");
      return;
    }
    if (!montado.current) return;
    const comFardo = (oferta: Oferta) =>
      recalcularPeloNomeCruzado(oferta, (item) => aplicarFardoManual(item, escolha, catalogo));
    const atualizada = comFardo(alvo);
    setOfertas((atuais) => {
      const atual = acharOferta(atuais, alvo);
      if (!atual) return atuais;
      const nova = atual === alvo ? atualizada : comFardo(atual);
      return atuais.map((oferta) => (oferta === atual ? nova : oferta));
    });
    setModalVisualizacao((aberta) => (aberta === alvo ? atualizada : aberta));
  }

  /** Abre o diálogo de mapeamento e espera a resposta (`null` = cancelado). */
  function pedirMapeamento(
    pedido: PedidoMapeamento,
    signal: AbortSignal,
  ): Promise<EscolhaMapeamento | null> {
    return new Promise((resolve) => {
      const encerrar = (escolha: EscolhaMapeamento | null) => {
        signal.removeEventListener("abort", aoAbortar);
        respostaMapeamento.current = null;
        if (montado.current) setPedidoMapeamento(null);
        resolve(escolha);
      };
      const aoAbortar = () => encerrar(null);
      signal.addEventListener("abort", aoAbortar, { once: true });
      respostaMapeamento.current = encerrar;
      setPedidoMapeamento(pedido);
    });
  }

  function responderMapeamento(escolha: EscolhaMapeamento | null) {
    respostaMapeamento.current?.(escolha);
  }

  /**
   * Decide de quais colunas saem os dados. Planilha que as regras atuais já
   * leem segue sem nenhuma mudança (mesmo array de `lerPlanilha`). Só um layout
   * não reconhecido passa pelo mapeamento. `null` = o usuário cancelou.
   */
  async function resolverLinhas(
    leitura: LeituraPlanilha,
    arquivo: File,
    signal: AbortSignal,
    revisar?: MapeamentoColunas,
  ): Promise<{
    linhas: LinhaPlanilha[];
    mapeamentoAutomatico?: MapeamentoColunas;
    /** Linhas com texto com preços que o leitor estrito não entendeu. */
    textosSemPreco?: number;
  } | null> {
    // Carregado sob demanda, como o leitor de planilhas: não pesa na abertura da tela.
    const {
      aplicarMapeamento,
      assinaturaDoCabecalho,
      contarTextosSemPreco,
      detectarLayoutOfertas,
      lerPerfisLayout,
      salvarPerfilLayout,
    } = await import("@/modules/planilhas/ingestao");
    signal.throwIfAborted();
    const deteccao = revisar
      ? null
      : detectarLayoutOfertas(leitura, lerPerfisLayout(escopo), camposLidosPeloLeitorAtual);
    if (deteccao?.tipo === "padrao") return { linhas: leitura.linhas };
    if (deteccao?.tipo === "perfil")
      return {
        linhas: aplicarMapeamento(leitura, deteccao.mapeamento),
        textosSemPreco: contarTextosSemPreco(leitura, deteccao.mapeamento),
      };
    if (deteccao?.tipo === "automatico")
      return {
        linhas: aplicarMapeamento(leitura, deteccao.mapeamento),
        mapeamentoAutomatico: deteccao.mapeamento,
      };
    const sugestao = deteccao?.tipo === "ambiguo" ? deteccao.sugestao : revisar;
    if (!sugestao) return null;
    const escolha = await pedirMapeamento({ nomeArquivo: arquivo.name, leitura, sugestao }, signal);
    signal.throwIfAborted();
    if (!escolha) return null;
    if (escolha.lembrar)
      salvarPerfilLayout(
        escopo,
        assinaturaDoCabecalho(leitura.matriz[escolha.mapeamento.indiceCabecalho] ?? []),
        escolha.mapeamento.colunas,
      );
    return {
      linhas: aplicarMapeamento(leitura, escolha.mapeamento),
      textosSemPreco: contarTextosSemPreco(leitura, escolha.mapeamento),
    };
  }

  /** A planilha substitui a lista inteira: as digitadas não existem em nenhum arquivo. */
  async function confirmarTrocaDasDigitadas(): Promise<boolean> {
    const digitadas = contarDigitadas(ofertasAtuais.current);
    if (!digitadas) return true;
    return confirmar({
      titulo: "Substituir as ofertas digitadas?",
      descricao:
        digitadas === 1
          ? "A planilha substitui a lista toda, e a oferta digitada nesta tela será perdida."
          : `A planilha substitui a lista toda, e as ${digitadas} ofertas digitadas nesta tela serão perdidas.`,
      confirmar: "Substituir pela planilha",
      destrutiva: true,
    });
  }

  /**
   * Põe no fim da lista as ofertas digitadas que a pessoa confirmou na prévia.
   * Não entra no histórico (`offer_runs`), que registra arquivos. Devolve
   * `false`, sem mudar nada, quando não foi possível adicionar.
   */
  async function adicionarDigitadas(digitadas: Oferta[]): Promise<boolean> {
    if (processamentoEmCurso.current) {
      toast.error("Espere a planilha terminar de processar para adicionar as ofertas.");
      return false;
    }
    processamentoEmCurso.current = true;
    try {
      const { signal } = await iniciar();
      const [catalogo] = await Promise.all([
        carregarTodosProdutos(),
        sincronizarMemoriaDoServidor(escopo),
      ]);
      signal.throwIfAborted();
      if (!montado.current) return false;
      const novas = aplicarMemorias(escopo, digitadas, catalogo);
      setOfertas((atuais) => [...atuais, ...novas]);
      registrarUsoDasMemorias(escopo, [...ofertasAtuais.current, ...novas]);
      toast.success(
        novas.length === 1 ? "1 oferta adicionada." : `${novas.length} ofertas adicionadas.`,
      );
      return true;
    } catch (erro) {
      if (montado.current)
        toast.error(
          erro instanceof Error ? erro.message : "Não foi possível adicionar as ofertas.",
        );
      return false;
    } finally {
      processamentoEmCurso.current = false;
    }
  }

  async function processar(arquivo: File, opcoes: { revisarMapeamento?: MapeamentoColunas } = {}) {
    if (processamentoEmCurso.current) return;
    processamentoEmCurso.current = true;
    try {
      if (!(await confirmarTrocaDasDigitadas()) || !montado.current) return;
      setProcessando(true);
      const { cliente, signal, usuarioId } = await iniciar();
      const [leitura, catalogo] = await Promise.all([
        import("@/modules/planilhas/planilha").then(({ lerMatrizPlanilha }) => {
          signal.throwIfAborted();
          return lerMatrizPlanilha(arquivo, { preservarColunaA: true });
        }),
        carregarTodosProdutos(),
        sincronizarMemoriaDoServidor(escopo),
      ]);
      if (!leitura.linhas.length)
        throw new Error("A planilha não possui linhas de produtos reconhecíveis.");
      const resolvidas = await resolverLinhas(leitura, arquivo, signal, opcoes.revisarMapeamento);
      if (!resolvidas) {
        if (montado.current) toast.info("Importação cancelada. Nada foi alterado.");
        return;
      }
      const { mapeamentoAutomatico, textosSemPreco = 0 } = resolvidas;
      const { separarCabecalhosDeSecao } = await import("@/modules/planilhas/ingestao");
      const { linhas, secoes } = separarCabecalhosDeSecao(resolvidas.linhas);
      const cruzadas = await processarLinhasOfertasEmLotes(linhas, catalogo, signal);
      if (!montado.current) return;
      if (!cruzadas.length)
        throw new Error("Não encontrei uma coluna com o nome do produto na planilha.");
      const finais = aplicarMemorias(escopo, cruzadas, catalogo);

      setOfertas(finais);
      setNomeArquivo(arquivo.name);
      registrarUsoDasMemorias(escopo, finais);
      const correspondidas = finais.filter(
        (item) => item.nota >= notaMinima && item.codigos.length > 0,
      ).length;
      signal.throwIfAborted();
      if (montado.current) {
        const { error } = await cliente.from("offer_runs").insert({
          user_id: usuarioId,
          file_name: arquivo.name,
          total_items: finais.length,
          matched_items: correspondidas,
        });
        // O histórico é só um registro: a falha dele não desfaz as ofertas
        // que já estão na tela.
        if (error)
          toast.warning(
            "As ofertas foram processadas, mas o histórico desta planilha não foi salvo.",
          );
        signal.throwIfAborted();
        queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] });
      }
      toast.success(
        `${finais.length} oferta(s) processada(s) — ${correspondidas} com código encontrado.`,
      );
      const semPrecoLido = contarPrecosIlegiveis(linhas) + textosSemPreco;
      const resumo: ResumoLeitura = {
        linhasLidas: linhas.length,
        secoes,
        precosIlegiveis: semPrecoLido,
        duvidosas: finais.filter(precisaVerificarLeitura).length,
      };
      if (montado.current) setResumoLeitura(resumo);
      if (semPrecoLido > 0 && montado.current)
        toast.warning(
          semPrecoLido === 1
            ? "1 linha tem preço que não consegui ler."
            : `${semPrecoLido} linhas têm preço que não consegui ler.`,
          {
            description: `Elas ficaram sem preço Clube (em vermelho). ${textoResumoLeitura(resumo)}. Veja o resumo acima da tabela.`,
            duration: 15_000,
          },
        );
      else if (resumoTemAviso(resumo) && montado.current)
        toast.warning("Algumas linhas precisam de conferência.", {
          description: `${textoResumoLeitura(resumo)}. Veja o resumo acima da tabela.`,
          duration: 15_000,
        });
      if (mapeamentoAutomatico && montado.current)
        toast.info("As colunas desta planilha foram reconhecidas automaticamente.", {
          description: "Confira se nome, preços e limite saíram das colunas certas.",
          duration: 15_000,
          action: {
            label: "Revisar colunas",
            onClick: () => void processar(arquivo, { revisarMapeamento: mapeamentoAutomatico }),
          },
        });
    } catch (erro) {
      if (montado.current)
        toast.error(erro instanceof Error ? erro.message : "Falha ao processar a planilha");
    } finally {
      processamentoEmCurso.current = false;
      if (montado.current) setProcessando(false);
      if (campoArquivo.current) campoArquivo.current.value = "";
    }
  }

  /**
   * Remove a linha na hora e oferece "Desfazer": a linha volta na mesma
   * posição (ou no fim, se a lista mudou muito), com as mesmas marcações.
   */
  function remover(alvo: Oferta) {
    const linha = acharOferta(ofertas, alvo);
    if (!linha) return;
    const posicao = ofertas.indexOf(linha);
    const vizinhaAnterior = posicao > 0 ? ofertas[posicao - 1] : undefined;
    setOfertas((atuais) => {
      const atual = acharOferta(atuais, linha);
      return atual ? atuais.filter((oferta) => oferta !== atual) : atuais;
    });
    setModalVisualizacao((aberta) => (aberta && acharOferta([linha], aberta) ? null : aberta));
    toast("Item removido", {
      description: nomeExibido(linha),
      duration: 8_000,
      action: {
        label: "Desfazer",
        onClick: () =>
          setOfertas((atuais) => {
            if (acharOferta(atuais, linha)) return atuais;
            const depoisDe = vizinhaAnterior ? acharOferta(atuais, vizinhaAnterior) : undefined;
            const indice = depoisDe
              ? atuais.indexOf(depoisDe) + 1
              : Math.min(posicao, atuais.length);
            return [...atuais.slice(0, indice), linha, ...atuais.slice(indice)];
          }),
      },
    });
  }

  function limparOfertas() {
    setOfertas([]);
    setNomeArquivo("");
    setResumoLeitura(null);
    toast.success(nomeArquivo ? "Planilha removida" : "Ofertas removidas");
  }

  async function exportar() {
    const resultado = await executarExportacaoUnica(
      {
        emAndamento: exportacaoEmCurso,
        definirGerando: setGerandoPlanilha,
        montado: () => montado.current,
      },
      gerarArquivoDoClube,
    );
    if (resultado.status === "gerada") {
      if (montado.current) setModalAberto(false);
      toast.success(mensagemSucessoExportacao(resultado.arquivo));
    } else if (resultado.status === "erro") {
      toast.error(resultado.mensagem);
    }
  }

  async function gerarArquivoDoClube(): Promise<ResultadoTarefaExportacao> {
    const campos = { carrossel, ativarEm, inativarEm };
    // Os bloqueios que não dependem do catálogo saem antes de baixá-lo.
    const bloqueioSemCatalogo = motivoBloqueioExportacao(ofertas, campos, null);
    if (bloqueioSemCatalogo) {
      toast.error(bloqueioSemCatalogo);
      return { status: "bloqueada" };
    }
    let catalogo: Produto[];
    try {
      catalogo = await carregarTodosProdutos();
    } catch {
      toast.error("Não foi possível conferir os códigos no catálogo. Tente novamente.");
      return { status: "bloqueada" };
    }
    const bloqueio = motivoBloqueioExportacao(ofertas, campos, catalogo);
    if (bloqueio) {
      toast.error(bloqueio);
      return { status: "bloqueada" };
    }
    const linhas = ofertas.map(ofertaParaExportar);
    if (!montado.current) return { status: "cancelada" };
    const { exportarModeloDoClube } = await import("@/modules/planilhas/planilha");
    if (!montado.current) return { status: "cancelada" };
    const arquivo = exportarModeloDoClube(linhas, {
      carrossel,
      ativarEm: dataHoraParaClube(ativarEm),
      inativarEm: dataHoraParaClube(inativarEm),
    });
    return { status: "gerada", arquivo };
  }

  /** Enquanto a planilha é gerada, o modal não fecha (evita ações conflitantes). */
  function alterarModalAberto(aberto: boolean) {
    if (!aberto && exportacaoEmCurso.current) return;
    setModalAberto(aberto);
  }

  async function recuperarEntradaLegada() {
    if (!entradaLegada || ofertas.length || processamentoEmCurso.current) return;
    processamentoEmCurso.current = true;
    setProcessando(true);
    try {
      const { signal } = await iniciar();
      const catalogo = await carregarTodosProdutos();
      signal.throwIfAborted();
      const recuperadas = await processarLinhasOfertasEmLotes(
        entradaLegada.linhas,
        catalogo,
        signal,
      );
      signal.throwIfAborted();
      setOfertas(garantirIds(recuperadas));
      setNomeArquivo(entradaLegada.nomeArquivo);
      setEntradaLegada(null);
      toast.success("Entrada recuperada. Confira os códigos e imagens calculados para esta conta.");
    } catch (error) {
      if (montado.current)
        toast.error(
          error instanceof Error ? error.message : "Não foi possível recuperar o rascunho.",
        );
    } finally {
      processamentoEmCurso.current = false;
      if (montado.current) setProcessando(false);
    }
  }
  return {
    temEntradaLegada: Boolean(entradaLegada) && !ofertas.length,
    recuperarEntradaLegada,
    campoArquivo,
    processando,
    ofertas,
    notaMinima,
    nomeArquivo,
    precisamRevisao: ofertas.filter((item) => precisaRevisao(item, notaMinima)).length,
    resumoLeitura,
    fecharResumoLeitura: () => setResumoLeitura(null),
    alterar,
    alterarAgrupamento,
    renomear,
    reprocessar,
    manterCodigos,
    conferirCustoDaOferta,
    alterarFardo,
    remover,
    limparOfertas,
    setModalAberto: alterarModalAberto,
    processar,
    adicionarDigitadas,
    pedidoMapeamento,
    responderMapeamento,
    modalAberto,
    gerandoPlanilha,
    carrossel,
    setCarrossel,
    carrosseis,
    carrosseisSomenteLocal,
    adicionarCarrossel,
    ativarEm,
    setAtivarEm,
    inativarEm,
    setInativarEm,
    exportar,
    conflitoRascunho: rascunhoConta.conflito,
    usarRascunhoDaConta: rascunhoConta.usarVersaoDaConta,
    manterRascunhoDaTela: rascunhoConta.manterVersaoDaTela,
    modalVisualizacao,
    setModalVisualizacao,
    selecaoExpandida,
    setSelecaoExpandida,
  };
}
