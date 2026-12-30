import { useOperacoesConta } from "@/hooks/use-operacoes-conta";
import type { ClienteOperacao } from "@/integrations/supabase/cliente-operacao";
import { useCallback, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmar } from "@/components/confirmar";
import { criarResumoLote, registrarNoResumo, textoResumoLote } from "@/modules/imagens/resumo-lote";
import { supabase } from "@/integrations/supabase/client";
import {
  aplicarSelecaoCatalogo,
  carregarTodosProdutos,
  codigoExatoDaSelecao,
  invalidarCacheCatalogo,
  TODAS,
  type SelecaoCatalogo,
} from "@/modules/catalogo/catalogo";
import {
  buscarCandidatosImagem,
  type CandidatoImagemServidor,
} from "@/modules/imagens/buscar-imagem.functions";
import {
  CONCORRENCIA_FILA_IMAGENS,
  decidirResultadoBusca,
} from "@/modules/imagens/aprovacao-automatica";
import { RitmoVarejista } from "@/modules/imagens/ritmo-varejista";
import {
  emQuarentena,
  restaurarDaQuarentena,
  restauradoDaQuarentena,
  ROTULO_QUARENTENA,
} from "@/modules/imagens/score-imagem";
import type { Json, TablesUpdate } from "@/integrations/supabase/types";
import { linhaCandidato } from "@/modules/imagens/candidato-persistido";
import { codigoParaBuscaImagem } from "@/shared/codigos";
import {
  construirLexicoMarcas,
  marcaDoProduto,
  type LexicoMarcas,
} from "@/modules/imagens/lexico-marcas";

const CONCORRENCIA = CONCORRENCIA_FILA_IMAGENS;
const LIMITE_POR_EXECUCAO = 250;
const RETENTATIVA_APOS_MS = 15 * 60 * 1000;
// 5: consultas com abreviações por extenso e marca pelo léxico do catálogo.
const VERSAO_BUSCA = 5;

/**
 * Produtos que a fila de imagens enxerga: a mesma seleção da tabela do
 * Catálogo (texto da busca + arquivo/categoria). Com um código exato na
 * busca, `somenteCodigoExato` segue a tabela: só o código quando ele existe
 * na seleção, senão a busca por texto.
 */
export interface EscopoImagens extends SelecaoCatalogo {
  somenteCodigoExato: boolean;
}

const SELECAO_COMPLETA: SelecaoCatalogo = { busca: "", categoria: TODAS };

/** Restringe uma consulta de `products` ao escopo da fila. */
function noEscopo<Q extends Parameters<typeof aplicarSelecaoCatalogo>[0]>(
  consulta: Q,
  escopo: EscopoImagens,
): Q {
  return aplicarSelecaoCatalogo(consulta, escopo, escopo.somenteCodigoExato) as Q;
}

/** Decide, como a tabela, se um código digitado na busca vale como código exato. */
async function resolverEscopo(selecao: SelecaoCatalogo): Promise<EscopoImagens> {
  if (!codigoExatoDaSelecao(selecao)) return { ...selecao, somenteCodigoExato: false };
  const { count, error } = await aplicarSelecaoCatalogo(
    supabase.from("products").select("id", { count: "exact", head: true }),
    selecao,
    true,
  );
  if (error) throw error;
  return { ...selecao, somenteCodigoExato: (count ?? 0) > 0 };
}

/**
 * O score continua sendo o piso de ranking. A aprovação automática também
 * exige compatibilidade de identidade ou confirmação por EAN exato.
 */
const PONTUACAO_MINIMA_APROVACAO = 50;

export type ImageStatus =
  "pending" | "processing" | "pending_approval" | "not_found" | "found" | "manual";

export interface ProdutoImagem {
  id: string;
  user_id: string;
  ean: string | null;
  /** "Código 2" do ERP; usado na busca quando a coluna B não é um GTIN. */
  additional_eans?: string[] | null;
  description: string;
  category: string | null;
  image_status: ImageStatus;
  image_last_checked_at: string | null;
}

/** Só o que o modal de revisão mostra e confere. */
type ProdutoEmRevisao = Pick<ProdutoImagem, "id" | "ean" | "description" | "image_status">;

export interface CandidatoPersistido {
  id: string;
  product_id: string;
  url: string;
  /** Nome com que o candidato foi encontrado; null em linhas antigas. */
  title: string | null;
  source: string;
  score: number;
  score_details: Json;
}

export interface GrupoRevisao {
  produto: ProdutoEmRevisao;
  candidatos: CandidatoPersistido[];
}

/** Produto com imagens descartadas automaticamente. */
type ProdutoDescartado = ProdutoEmRevisao & { image_candidates: CandidatoPersistido[] };

/** Quantos produtos a janela de descartadas mostra de uma vez. */
const LIMITE_DESCARTADAS = 200;
/** Onde vivem as descartadas: sem candidato útil, ou junto de outros em revisão. */
const STATUS_COM_DESCARTADAS = ["not_found", "pending_approval"];

const SEM_PRODUTOS: ProdutoEmRevisao[] = [];
const SEM_CANDIDATOS: CandidatoPersistido[] = [];
const SEM_GRUPOS: GrupoRevisao[] = [];

type FiltroContagem = "com_imagem" | "sem_imagem" | "fila" | "revisao" | "sem_resultado";

async function contarProdutos(escopo: EscopoImagens, filtro: FiltroContagem): Promise<number> {
  let query = noEscopo(
    supabase.from("products").select("id", { count: "exact", head: true }),
    escopo,
  );

  if (filtro === "com_imagem") query = query.not("image_url", "is", null);
  else query = query.is("image_url", null);
  if (filtro === "fila") {
    const limite = new Date(Date.now() - RETENTATIVA_APOS_MS).toISOString();
    query = query
      .in("image_status", ["pending", "processing"])
      .or(`image_last_checked_at.is.null,image_last_checked_at.lt.${limite}`);
  } else if (filtro === "revisao") query = query.eq("image_status", "pending_approval");
  else if (filtro === "sem_resultado") query = query.eq("image_status", "not_found");
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

interface ResumoImagens {
  comImagem: number;
  semImagem: number;
  naFila: number;
  revisao: number;
  semResultado: number;
}

async function carregarResumo(escopo: EscopoImagens): Promise<ResumoImagens> {
  const [comImagem, semImagem, naFila, revisao, semResultado] = await Promise.all([
    contarProdutos(escopo, "com_imagem"),
    contarProdutos(escopo, "sem_imagem"),
    contarProdutos(escopo, "fila"),
    contarProdutos(escopo, "revisao"),
    contarProdutos(escopo, "sem_resultado"),
  ]);
  return { comImagem, semImagem, naFila, revisao, semResultado };
}

const COLUNAS_FILA =
  "id, user_id, ean, additional_eans, description, category, image_status, image_last_checked_at";
const COLUNAS_REVISAO = "id, ean, description, image_status";
const COLUNAS_CANDIDATO = "id, product_id, url, title, source, score, score_details";

async function carregarFila(escopo: EscopoImagens): Promise<ProdutoImagem[]> {
  const limite = new Date(Date.now() - RETENTATIVA_APOS_MS).toISOString();
  const query = noEscopo(
    supabase
      .from("products")
      .select(COLUNAS_FILA)
      .is("image_url", null)
      .in("image_status", ["pending", "processing"])
      .or(`image_last_checked_at.is.null,image_last_checked_at.lt.${limite}`)
      // Quem nunca foi pesquisado vai antes: produtos adiados por falha
      // temporária não podem ocupar todo lote e segurar os demais.
      .order("image_last_checked_at", { ascending: true, nullsFirst: true })
      .order("description")
      .limit(LIMITE_POR_EXECUCAO),
    escopo,
  );
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ProdutoImagem[];
}

async function carregarProdutosParaRevisao(escopo: EscopoImagens): Promise<ProdutoEmRevisao[]> {
  const query = noEscopo(
    supabase
      .from("products")
      .select(COLUNAS_REVISAO)
      .is("image_url", null)
      .eq("image_status", "pending_approval")
      .order("description")
      .limit(500),
    escopo,
  );
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ProdutoEmRevisao[];
}

async function carregarCandidatos(productIds: string[]): Promise<CandidatoPersistido[]> {
  if (!productIds.length) return [];
  const lotes: string[][] = [];
  for (let inicio = 0; inicio < productIds.length; inicio += 100)
    lotes.push(productIds.slice(inicio, inicio + 100));
  const paginas = await Promise.all(
    lotes.map(async (ids) => {
      const { data, error } = await supabase
        .from("image_candidates")
        .select(COLUNAS_CANDIDATO)
        .eq("status", "pending")
        .in("product_id", ids)
        .order("score", { ascending: false })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CandidatoPersistido[];
    }),
  );
  return paginas.flat();
}

/**
 * Léxico de marcas tirado do catálogo inteiro (já em cache na tela). Se o
 * catálogo não carregar, a busca segue com a comparação de marca antiga.
 */
async function carregarLexicoMarcas(): Promise<LexicoMarcas | null> {
  try {
    const catalogo = await carregarTodosProdutos();
    return construirLexicoMarcas(catalogo.map((produto) => produto.description));
  } catch {
    return null;
  }
}

interface HistoricoCandidatos {
  /** Endereços já rejeitados: nunca voltam a ser aprovados sozinhos. */
  rejeitadas: Set<string>;
  /** Endereços que a pessoa tirou da quarentena: seguem para revisão. */
  restauradas: Set<string>;
  /** Endereços com decisão humana ou aprovação: a nova busca não os regrava. */
  decididas: Set<string>;
}

/** Candidatos já salvos do produto, lidos antes da busca. */
async function carregarHistorico(
  productId: string,
  cliente: ClienteOperacao | typeof supabase = supabase,
): Promise<HistoricoCandidatos> {
  const { data, error } = await cliente
    .from("image_candidates")
    .select("url, status, score_details")
    .eq("product_id", productId);
  if (error) throw error;
  const linhas = data ?? [];
  const urls = (lista: typeof linhas) => new Set(lista.map((linha) => linha.url));
  const pendenteRestaurada = (linha: (typeof linhas)[number]) =>
    linha.status === "pending" && restauradoDaQuarentena(linha.score_details);
  return {
    rejeitadas: urls(linhas.filter((linha) => linha.status === "rejected")),
    restauradas: urls(linhas.filter(pendenteRestaurada)),
    decididas: urls(
      linhas.filter((linha) => linha.status !== "pending" || pendenteRestaurada(linha)),
    ),
  };
}

/**
 * Produtos da seleção com imagens em quarentena. O filtro vai em texto JSON
 * porque uma lista viraria sintaxe de array do Postgres, e a coluna é jsonb.
 */
function filtrarDescartadas<Q extends ReturnType<typeof consultaDescartadas>>(
  consulta: Q,
  escopo: EscopoImagens,
): Q {
  return noEscopo(
    consulta
      .is("image_url", null)
      .in("image_status", STATUS_COM_DESCARTADAS)
      .eq("image_candidates.status", "pending")
      .contains(
        "image_candidates.score_details",
        JSON.stringify([{ rotulo: ROTULO_QUARENTENA }]),
      ) as Q,
    escopo,
  );
}

function consultaDescartadas(colunasCandidato: string, somenteContar: boolean) {
  return supabase
    .from("products")
    .select(`${COLUNAS_REVISAO}, image_candidates!inner(${colunasCandidato})`, {
      count: "exact",
      head: somenteContar,
    });
}

async function contarDescartadas(escopo: EscopoImagens): Promise<number> {
  const { count, error } = await filtrarDescartadas(consultaDescartadas("id", true), escopo);
  if (error) throw error;
  return count ?? 0;
}

async function carregarDescartadas(escopo: EscopoImagens): Promise<GrupoRevisao[]> {
  const { data, error } = await filtrarDescartadas(
    consultaDescartadas(COLUNAS_CANDIDATO, false),
    escopo,
  )
    .order("description")
    .limit(LIMITE_DESCARTADAS);
  if (error) throw error;
  // Os tipos gerados não trazem a relação entre as duas tabelas.
  return ((data ?? []) as unknown as ProdutoDescartado[]).map(
    ({ image_candidates: candidatos, ...produto }) => ({
      produto,
      candidatos: [...candidatos].sort((a, b) => b.score - a.score),
    }),
  );
}

async function atualizarProduto(
  id: string,
  dados: Pick<
    TablesUpdate<"products">,
    "image_url" | "image_status" | "image_last_checked_at" | "image_search_version"
  >,
  cliente: ClienteOperacao | typeof supabase = supabase,
  inicioBusca?: string,
) {
  let query = cliente.from("products").update(dados).eq("id", id);
  if (inicioBusca)
    query = query.eq("image_status", "processing").eq("image_last_checked_at", inicioBusca);
  const { data, error } = await query.select("id");
  if (error) throw error;
  if (!data?.length)
    throw new Error("O produto foi alterado durante a operação. Atualize o catálogo.");
}

async function persistirCandidatos(
  produto: ProdutoImagem,
  candidatos: CandidatoImagemServidor[],
  decididas: ReadonlySet<string>,
  cliente: ClienteOperacao | typeof supabase = supabase,
) {
  // Um candidato pendente achado de novo recebe a nota e os rótulos atuais.
  // Quem já foi decidido (ou restaurado) fica como a pessoa deixou.
  const linhas = candidatos
    .filter((candidato) => !decididas.has(candidato.url))
    .map((candidato) => linhaCandidato(produto, candidato));
  if (!linhas.length) return;

  const { error } = await cliente
    .from("image_candidates")
    .upsert(linhas, { onConflict: "product_id,url" });

  if (error) throw error;
}

export function useImagensPendentes(selecao: SelecaoCatalogo = SELECAO_COMPLETA) {
  const queryClient = useQueryClient();
  const { iniciar, ativa } = useOperacoesConta();
  const [rodando, setRodando] = useState(false);
  const [processados, setProcessados] = useState(0);
  const [escopoExecucao, setEscopoExecucao] = useState<EscopoImagens | null>(null);

  const { busca, categoria } = selecao;
  const escopoQuery = useQuery({
    queryKey: ["image-scope", busca, categoria],
    queryFn: () => resolverEscopo({ busca, categoria }),
  });
  const escopo = escopoQuery.data;
  const chaveEscopo = [busca, categoria, escopo?.somenteCodigoExato ?? null] as const;
  const [parando, setParando] = useState(false);
  const [aguardandoSite, setAguardandoSite] = useState(false);
  const [descartadasAbertas, setDescartadasAbertas] = useState(false);
  const pararExecucao = useRef<AbortController | null>(null);
  /** Produtos reservados pelo lote atual: termina quando nenhum está mais em busca. */
  const buscasEmAndamento = useRef<Promise<unknown> | null>(null);

  const resumoQuery = useQuery({
    queryKey: ["image-summary", ...chaveEscopo],
    queryFn: () => carregarResumo(escopo!),
    enabled: Boolean(escopo),
  });
  const revisaoQuery = useQuery({
    queryKey: ["image-review", ...chaveEscopo],
    queryFn: () => carregarProdutosParaRevisao(escopo!),
    enabled: Boolean(escopo),
  });

  const totalDescartadasQuery = useQuery({
    queryKey: ["image-discarded-count", ...chaveEscopo],
    queryFn: () => contarDescartadas(escopo!),
    enabled: Boolean(escopo),
  });
  // A lista só é lida com a janela aberta; o botão precisa apenas do total.
  const descartadasQuery = useQuery({
    queryKey: ["image-discarded", ...chaveEscopo],
    queryFn: () => carregarDescartadas(escopo!),
    enabled: Boolean(escopo) && descartadasAbertas,
  });

  const produtosRevisao = revisaoQuery.data ?? SEM_PRODUTOS;
  const idsRevisao = produtosRevisao.map((produto) => produto.id);

  const candidatosQuery = useQuery({
    queryKey: ["image-candidates", ...chaveEscopo, idsRevisao],
    queryFn: () => carregarCandidatos(idsRevisao),
    // A chave muda quando um item sai da revisão; sem isto os candidatos ficam
    // vazios até a nova resposta e o modal mostra "Nenhuma imagem aguardando".
    placeholderData: keepPreviousData,
  });

  const resumo = resumoQuery.data;
  const candidatos = candidatosQuery.data ?? SEM_CANDIDATOS;

  const gruposRevisao = useMemo<GrupoRevisao[]>(() => {
    const produtosPorId = new Map(produtosRevisao.map((produto) => [produto.id, produto]));
    const grupos = new Map<string, CandidatoPersistido[]>();

    for (const candidato of candidatos) {
      const produto = produtosPorId.get(candidato.product_id);
      if (!produto || produto.image_status !== "pending_approval") continue;
      if (emQuarentena(candidato.score_details)) continue;

      const atuais = grupos.get(candidato.product_id) ?? [];
      atuais.push(candidato);
      grupos.set(candidato.product_id, atuais);
    }

    return [...grupos.entries()]
      .map(([productId, itens]) => ({
        produto: produtosPorId.get(productId)!,
        candidatos: itens.sort((a, b) => b.score - a.score),
      }))
      .filter((grupo) => Boolean(grupo.produto));
  }, [candidatos, produtosRevisao]);

  const invalidar = useCallback(async () => {
    if (!ativa()) return;
    invalidarCacheCatalogo();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["image-scope"] }),
      queryClient.invalidateQueries({ queryKey: ["image-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["image-queue"] }),
      queryClient.invalidateQueries({ queryKey: ["image-review"] }),
      queryClient.invalidateQueries({ queryKey: ["image-candidates"] }),
      queryClient.invalidateQueries({ queryKey: ["image-discarded-count"] }),
      queryClient.invalidateQueries({ queryKey: ["image-discarded"] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] }),
    ]);
  }, [queryClient, ativa]);

  const completar = useCallback(async () => {
    if (rodando || !escopo) return;

    setRodando(true);
    setParando(false);
    setProcessados(0);
    setEscopoExecucao(escopo);
    const parar = new AbortController();
    pararExecucao.current = parar;
    const resumoLote = criarResumoLote();
    // Quando o Zaffari limita os acessos, o lote inteiro espera junto em vez de
    // cada produto insistir; se o limite não passa, o lote termina antes.
    const ritmo = new RitmoVarejista({
      aoMudarEspera: (aguardando) => {
        if (ativa()) setAguardandoSite(aguardando);
      },
    });

    try {
      // A fila é lida agora, com o escopo da tela no momento do clique: nada de
      // lista antiga de outra busca ou categoria.
      const lote = (await carregarFila(escopo)).slice(0, LIMITE_POR_EXECUCAO);
      if (!lote.length) {
        toast.info("Nenhum produto desta seleção está na fila de imagens.");
        return;
      }
      const { cliente, signal: sinalConta } = await iniciar();
      // "Parar" interrompe só este lote; sair da conta interrompe tudo.
      const signal = AbortSignal.any([sinalConta, parar.signal]);
      const marcasConhecidas = await carregarLexicoMarcas();
      if (!marcasConhecidas)
        toast.warning(
          "O catálogo não carregou por completo: neste lote, imagens de outra marca vão para a revisão.",
        );
      let indice = 0;

      const trabalhador = async () => {
        while (indice < lote.length && !signal.aborted && !ritmo.esgotado) {
          const produto = lote[indice++]!;
          // Hora desta reserva, não a do lote: com as pausas, um lote longo faria
          // o produto parecer abandonado e outra aba o pegaria.
          const agora = new Date().toISOString();

          try {
            let claim = cliente
              .from("products")
              .update({
                image_status: "processing",
                image_last_checked_at: agora,
                image_search_version: VERSAO_BUSCA,
              })
              .eq("id", produto.id)
              .eq("image_status", produto.image_status)
              .is("image_url", null);
            claim = produto.image_last_checked_at
              ? claim.eq("image_last_checked_at", produto.image_last_checked_at)
              : claim.is("image_last_checked_at", null);
            const claimed = await claim.select("id");
            if (claimed.error) throw claimed.error;
            if (!claimed.data?.length) continue;
            signal.throwIfAborted();
            const historico = await carregarHistorico(produto.id, cliente);
            signal.throwIfAborted();
            const {
              candidatos: achados,
              falhaTransitoria,
              etapasTransitorias,
            } = await buscarCandidatosImagem({
              signal,
              ritmo,
              data: {
                ean: codigoParaBuscaImagem(produto.ean, produto.additional_eans ?? []),
                descricao: produto.description,
                categoria: produto.category,
                urlsRejeitadas: [...historico.rejeitadas],
                ...(marcasConhecidas
                  ? {
                      marca: marcaDoProduto(produto.description, marcasConhecidas),
                      marcasConhecidas,
                    }
                  : {}),
              },
            });

            signal.throwIfAborted();
            const decisao = decidirResultadoBusca(
              achados,
              falhaTransitoria,
              PONTUACAO_MINIMA_APROVACAO,
              historico.rejeitadas,
              historico.restauradas,
            );
            registrarNoResumo(resumoLote, decisao.tipo, etapasTransitorias);

            if (decisao.tipo === "tentar_depois") {
              // Limite de acesso, timeout ou erro do site não é "sem resultado":
              // volta para pending e respeita o cooldown.
              await atualizarProduto(
                produto.id,
                {
                  image_status: "pending",
                  image_last_checked_at: new Date().toISOString(),
                  image_search_version: VERSAO_BUSCA,
                },
                cliente,
                agora,
              );
            } else if (decisao.tipo === "aprovar") {
              const melhor = decisao.candidato;
              await persistirCandidatos(produto, achados, historico.decididas, cliente);
              await atualizarProduto(
                produto.id,
                {
                  image_url: melhor.url,
                  image_status: "found",
                  image_last_checked_at: new Date().toISOString(),
                  image_search_version: VERSAO_BUSCA,
                },
                cliente,
                agora,
              );

              const { error: erroAprovacao } = await cliente
                .from("image_candidates")
                .update({
                  status: "approved",
                  reviewed_at: new Date().toISOString(),
                })
                .eq("product_id", produto.id)
                .eq("url", melhor.url);

              if (erroAprovacao) throw erroAprovacao;
            } else if (decisao.tipo === "revisar" || decisao.tipo === "quarentena") {
              // Em quarentena, os candidatos ficam salvos e podem ser
              // restaurados, mas o produto sai da revisão.
              await persistirCandidatos(produto, achados, historico.decididas, cliente);
              await atualizarProduto(
                produto.id,
                {
                  image_status: decisao.tipo === "revisar" ? "pending_approval" : "not_found",
                  image_last_checked_at: new Date().toISOString(),
                  image_search_version: VERSAO_BUSCA,
                },
                cliente,
                agora,
              );
            } else {
              await atualizarProduto(
                produto.id,
                {
                  image_status: "not_found",
                  image_last_checked_at: new Date().toISOString(),
                  image_search_version: VERSAO_BUSCA,
                },
                cliente,
                agora,
              );
            }
          } catch (erro) {
            if (!ativa()) return;
            if (sinalConta.aborted) return;
            if (parar.signal.aborted) {
              // Parado no meio: o produto volta para a fila já, sem esperar
              // a recuperação automática de itens presos em "processing".
              await atualizarProduto(
                produto.id,
                { image_status: "pending", image_last_checked_at: null },
                cliente,
                agora,
              ).catch(() => undefined);
              return;
            }
            resumoLote.erros += 1;
            console.error("Falha ao pesquisar imagem", {
              tipo: erro instanceof Error ? erro.name : "erro_desconhecido",
              mensagem: erro instanceof Error ? erro.message.slice(0, 200) : undefined,
            });

            // Falha técnica não é o mesmo que "nenhuma imagem encontrada".
            // O item volta para pending e respeita um cooldown antes de nova tentativa.
            await atualizarProduto(
              produto.id,
              {
                image_status: "pending",
                image_last_checked_at: new Date().toISOString(),
                image_search_version: VERSAO_BUSCA,
              },
              cliente,
              agora,
            );
          } finally {
            if (!signal.aborted) setProcessados((valor) => valor + 1);
          }
        }
      };

      const buscas = Promise.allSettled(
        Array.from({ length: Math.min(CONCORRENCIA, lote.length) }, trabalhador),
      );
      buscasEmAndamento.current = buscas;
      const resultados = await buscas;
      // Saiu da conta ou da tela: o lote não terminou, então não há o que anunciar.
      if (sinalConta.aborted) return;
      const falha = resultados.find((resultado) => resultado.status === "rejected");
      if (falha?.status === "rejected") throw falha.reason;

      console.info("[Nodus] Resumo do lote de imagens", resumoLote);
      await invalidar();
      if (parar.signal.aborted) toast.info(`Busca parada. ${textoResumoLote(resumoLote)}`);
      else if (ritmo.esgotado)
        toast.warning(
          `O Zaffari está limitando os acessos e o lote parou antes do fim. ${lote.length - indice} produto(s) do lote continuam na fila. ${textoResumoLote(resumoLote)}`,
        );
      else toast.success(`Lote concluído. ${textoResumoLote(resumoLote)}`);
    } catch (erro) {
      if (!ativa()) return;
      if (parar.signal.aborted) {
        await invalidar();
        toast.info(`Busca parada. ${textoResumoLote(resumoLote)}`);
        return;
      }
      toast.error(
        erro instanceof Error ? erro.message : "Não foi possível iniciar a fila de imagens.",
      );
      await invalidar();
    } finally {
      pararExecucao.current = null;
      buscasEmAndamento.current = null;
      if (ativa()) {
        setRodando(false);
        setParando(false);
        setAguardandoSite(false);
      }
    }
  }, [escopo, invalidar, rodando, iniciar, ativa]);

  /** Interrompe o lote em andamento; os itens em busca voltam para a fila. */
  const parar = useCallback(() => {
    if (!pararExecucao.current) return;
    setParando(true);
    pararExecucao.current.abort();
  }, []);

  /**
   * Para o lote e espera os produtos em busca voltarem para a fila. Antes da
   * primeira reserva não há nada a devolver, e o lote parado não reserva mais.
   */
  const pararEAguardar = useCallback(async () => {
    parar();
    await buscasEmAndamento.current;
  }, [parar]);

  const aprovarCandidato = useCallback(
    async (candidato: CandidatoPersistido) => {
      const { cliente } = await iniciar();
      const agora = new Date().toISOString();

      await atualizarProduto(
        candidato.product_id,
        {
          image_url: candidato.url,
          image_status: "found",
          image_last_checked_at: agora,
          image_search_version: VERSAO_BUSCA,
        },
        cliente,
      );

      const { error: erroAprovado } = await cliente
        .from("image_candidates")
        .update({ status: "approved", reviewed_at: agora })
        .eq("id", candidato.id);
      if (erroAprovado) throw erroAprovado;

      const { error: erroOutros } = await cliente
        .from("image_candidates")
        .update({ status: "rejected", reviewed_at: agora })
        .eq("product_id", candidato.product_id)
        .eq("status", "pending")
        .neq("id", candidato.id);
      if (erroOutros) throw erroOutros;

      await invalidar();
    },
    [invalidar, iniciar],
  );

  const aprovar = useCallback(
    async (candidato: CandidatoPersistido) => {
      try {
        await aprovarCandidato(candidato);
        toast.success("Imagem aprovada e vinculada ao produto.");
      } catch (erro) {
        if (!ativa()) return;
        toast.error(erro instanceof Error ? erro.message : "Não foi possível aprovar a imagem.");
      }
    },
    [aprovarCandidato, ativa],
  );

  const rejeitar = useCallback(
    async (candidato: CandidatoPersistido) => {
      try {
        const { cliente } = await iniciar();
        const { error } = await cliente
          .from("image_candidates")
          .update({
            status: "rejected",
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", candidato.id);
        if (error) throw error;

        // Só contam os candidatos visíveis: com os que restam em quarentena, o
        // produto ficaria em revisão sem nada para mostrar.
        const { data: pendentes, error: erroPendentes } = await cliente
          .from("image_candidates")
          .select("score_details")
          .eq("product_id", candidato.product_id)
          .eq("status", "pending");
        if (erroPendentes) throw erroPendentes;

        if (pendentes.every((pendente) => emQuarentena(pendente.score_details))) {
          await atualizarProduto(
            candidato.product_id,
            {
              image_status: "not_found",
              image_last_checked_at: new Date().toISOString(),
              image_search_version: VERSAO_BUSCA,
            },
            cliente,
          );
        }

        await invalidar();
        toast.success("Candidato rejeitado.");
      } catch (erro) {
        if (!ativa()) return;
        toast.error(erro instanceof Error ? erro.message : "Não foi possível rejeitar a imagem.");
      }
    },
    [invalidar, iniciar, ativa],
  );

  /** Devolve à revisão uma imagem descartada automaticamente. */
  const restaurar = useCallback(
    async (candidato: CandidatoPersistido) => {
      try {
        const { cliente } = await iniciar();
        // O produto muda primeiro: se a segunda gravação falhar, a imagem
        // continua listada nas descartadas e dá para tentar de novo.
        const { data: produtos, error: erroProduto } = await cliente
          .from("products")
          .update({ image_status: "pending_approval" })
          .eq("id", candidato.product_id)
          .is("image_url", null)
          .in("image_status", STATUS_COM_DESCARTADAS)
          .select("id");
        if (erroProduto) throw erroProduto;
        if (!produtos?.length)
          throw new Error("O produto foi alterado durante a operação. Atualize o catálogo.");

        const { data: restaurados, error: erroCandidato } = await cliente
          .from("image_candidates")
          .update({ score_details: restaurarDaQuarentena(candidato.score_details) })
          .eq("id", candidato.id)
          .eq("status", "pending")
          .select("id");
        if (erroCandidato) throw erroCandidato;
        if (!restaurados?.length)
          throw new Error("A imagem foi alterada durante a operação. Atualize o catálogo.");

        await invalidar();
        toast.success("Imagem devolvida para a revisão.");
      } catch (erro) {
        if (!ativa()) return;
        await invalidar();
        toast.error(erro instanceof Error ? erro.message : "Não foi possível restaurar a imagem.");
      }
    },
    [invalidar, iniciar, ativa],
  );

  const pesquisarNovamente = useCallback(
    async (productId?: string) => {
      try {
        if (!productId) {
          const total = resumoQuery.data?.semResultado ?? 0;
          const confirmou = await confirmar({
            titulo: "Pesquisar de novo os produtos sem resultado?",
            descricao: `${total.toLocaleString("pt-BR")} produto(s) sem resultado voltam para a fila. Os que estão em revisão não mudam.`,
            confirmar: "Devolver para a fila",
          });
          if (!confirmou) return;
        }
        const { cliente } = await iniciar();
        // As restauradas ficam: apagar faria a nova busca descartá-las de novo.
        const idsApagar: string[] = [];
        if (productId) {
          const { data: pendentes, error: erroPendentes } = await cliente
            .from("image_candidates")
            .select("id, score_details")
            .eq("product_id", productId)
            .eq("status", "pending");
          if (erroPendentes) throw erroPendentes;
          for (const pendente of pendentes)
            if (!restauradoDaQuarentena(pendente.score_details)) idsApagar.push(pendente.id);
        }
        let query = cliente
          .from("products")
          .update({
            image_status: "pending",
            image_last_checked_at: null,
            image_search_version: VERSAO_BUSCA,
          })
          .is("image_url", null);

        if (productId) query = query.eq("id", productId);
        else {
          // Só a seleção da tela, como o contador do botão, e só "sem resultado":
          // a revisão pendente não é descartada.
          if (!escopo) return;
          query = noEscopo(query.eq("image_status", "not_found"), escopo);
        }

        const { error } = await query;
        if (error) throw error;

        if (idsApagar.length) {
          const { error: erroCandidatos } = await cliente
            .from("image_candidates")
            .delete()
            .in("id", idsApagar)
            .eq("status", "pending");
          if (erroCandidatos) throw erroCandidatos;
        }

        await invalidar();
        toast.success(
          productId
            ? "Produto devolvido para a fila."
            : "Produtos sem resultado foram devolvidos para a fila.",
        );
      } catch (erro) {
        if (!ativa()) return;
        toast.error(
          erro instanceof Error ? erro.message : "Não foi possível reenfileirar os produtos.",
        );
      }
    },
    [escopo, invalidar, iniciar, ativa, resumoQuery.data?.semResultado],
  );

  const consultas = [
    escopoQuery,
    resumoQuery,
    revisaoQuery,
    candidatosQuery,
    totalDescartadasQuery,
    descartadasQuery,
  ];

  return {
    erro: consultas.some((consulta) => consulta.isError),
    tentarDadosNovamente: () =>
      consultas.forEach((consulta) => {
        if (consulta.isError) void consulta.refetch();
      }),
    carregando:
      escopoQuery.isLoading ||
      resumoQuery.isLoading ||
      revisaoQuery.isLoading ||
      candidatosQuery.isLoading,
    atualizandoRevisao: revisaoQuery.isFetching || candidatosQuery.isFetching,
    rodando,
    escopoExecucao,
    parando,
    parar,
    pararEAguardar,
    processados,
    limitePorExecucao: LIMITE_POR_EXECUCAO,
    totalSemImagem: resumo?.semImagem ?? 0,
    totalNaFila: resumo?.naFila ?? 0,
    aguardandoAprovacao: resumo?.revisao ?? 0,
    totalSemResultado: resumo?.semResultado ?? 0,
    totalConcluidos: resumo?.comImagem ?? 0,
    gruposRevisao,
    aguardandoSite,
    totalDescartadas: totalDescartadasQuery.data ?? 0,
    gruposDescartados: descartadasQuery.data ?? SEM_GRUPOS,
    carregandoDescartadas: descartadasQuery.isLoading,
    limiteDescartadas: LIMITE_DESCARTADAS,
    descartadasAbertas,
    abrirDescartadas: setDescartadasAbertas,
    restaurar,
    completar,
    pesquisarNovamente,
    aprovar,
    rejeitar,
  };
}
