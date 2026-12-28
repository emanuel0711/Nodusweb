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
import type { Json } from "@/integrations/supabase/types";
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

export const SELECAO_COMPLETA: SelecaoCatalogo = { busca: "", categoria: TODAS };

/** Restringe uma consulta de `products` ao escopo da fila. */
function noEscopo<Q extends Parameters<typeof aplicarSelecaoCatalogo>[0]>(
  consulta: Q,
  escopo: EscopoImagens,
): Q {
  return aplicarSelecaoCatalogo(consulta, escopo, escopo.somenteCodigoExato) as Q;
}

/** Decide, como a tabela, se um código digitado na busca vale como código exato. */
export async function resolverEscopo(selecao: SelecaoCatalogo): Promise<EscopoImagens> {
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
export const PONTUACAO_MINIMA_APROVACAO = 50;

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
  image_url: string | null;
  image_status: ImageStatus;
  image_last_checked_at: string | null;
  image_search_version: number;
}

export interface CandidatoPersistido {
  id: string;
  product_id: string;
  url: string;
  /** Nome com que o candidato foi encontrado; null em linhas antigas. */
  title: string | null;
  source: string;
  score: number;
  score_details: Json;
  width: number | null;
  height: number | null;
  background_score: number | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

export interface GrupoRevisao {
  produto: ProdutoImagem;
  candidatos: CandidatoPersistido[];
}

const SEM_PRODUTOS: ProdutoImagem[] = [];
const SEM_CANDIDATOS: CandidatoPersistido[] = [];

type FiltroContagem =
  "com_imagem" | "sem_imagem" | "fila" | "processando" | "revisao" | "sem_resultado";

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
  } else if (filtro === "processando")
    query = query
      .eq("image_status", "processing")
      .gte("image_last_checked_at", new Date(Date.now() - RETENTATIVA_APOS_MS).toISOString());
  else if (filtro === "revisao") query = query.eq("image_status", "pending_approval");
  else if (filtro === "sem_resultado") query = query.eq("image_status", "not_found");
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

interface ResumoImagens {
  comImagem: number;
  semImagem: number;
  naFila: number;
  processando: number;
  revisao: number;
  semResultado: number;
}

async function carregarResumo(escopo: EscopoImagens): Promise<ResumoImagens> {
  const [comImagem, semImagem, naFila, processando, revisao, semResultado] = await Promise.all([
    contarProdutos(escopo, "com_imagem"),
    contarProdutos(escopo, "sem_imagem"),
    contarProdutos(escopo, "fila"),
    contarProdutos(escopo, "processando"),
    contarProdutos(escopo, "revisao"),
    contarProdutos(escopo, "sem_resultado"),
  ]);
  return { comImagem, semImagem, naFila, processando, revisao, semResultado };
}

const COLUNAS_IMAGEM =
  "id, user_id, ean, additional_eans, description, category, image_url, image_status, image_last_checked_at, image_search_version";

async function carregarFila(escopo: EscopoImagens): Promise<ProdutoImagem[]> {
  const limite = new Date(Date.now() - RETENTATIVA_APOS_MS).toISOString();
  const query = noEscopo(
    supabase
      .from("products")
      .select(COLUNAS_IMAGEM)
      .is("image_url", null)
      .in("image_status", ["pending", "processing"])
      .or(`image_last_checked_at.is.null,image_last_checked_at.lt.${limite}`)
      .order("description")
      .limit(LIMITE_POR_EXECUCAO),
    escopo,
  );
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ProdutoImagem[];
}

async function carregarProdutosParaRevisao(escopo: EscopoImagens): Promise<ProdutoImagem[]> {
  const query = noEscopo(
    supabase
      .from("products")
      .select(COLUNAS_IMAGEM)
      .is("image_url", null)
      .eq("image_status", "pending_approval")
      .order("description")
      .limit(500),
    escopo,
  );
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ProdutoImagem[];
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
        .select(
          "id, product_id, url, title, source, score, score_details, width, height, background_score, status, created_at",
        )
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

/** Endereços já rejeitados para o produto: nunca voltam a ser aprovados sozinhos. */
async function carregarUrlsRejeitadas(
  productId: string,
  cliente: ClienteOperacao | typeof supabase = supabase,
): Promise<Set<string>> {
  const { data, error } = await cliente
    .from("image_candidates")
    .select("url")
    .eq("product_id", productId)
    .eq("status", "rejected");
  if (error) throw error;
  return new Set((data ?? []).map((linha) => linha.url));
}

async function atualizarProduto(
  id: string,
  dados: Partial<
    Pick<
      ProdutoImagem,
      "image_url" | "image_status" | "image_last_checked_at" | "image_search_version"
    >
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
  cliente: ClienteOperacao | typeof supabase = supabase,
) {
  if (!candidatos.length) return;

  const linhas = candidatos.map((candidato) => linhaCandidato(produto, candidato));

  const { error } = await cliente
    .from("image_candidates")
    .upsert(linhas, { onConflict: "product_id,url", ignoreDuplicates: true });

  if (error) throw error;
}

export function useImagensPendentes(selecao: SelecaoCatalogo = SELECAO_COMPLETA) {
  const queryClient = useQueryClient();
  const { iniciar, ativa } = useOperacoesConta();
  const [rodando, setRodando] = useState(false);
  const [processados, setProcessados] = useState(0);
  const [encontrados, setEncontrados] = useState(0);
  const [semResultadoExecucao, setSemResultadoExecucao] = useState(0);
  const [escopoExecucao, setEscopoExecucao] = useState<EscopoImagens | null>(null);

  const { busca, categoria } = selecao;
  const escopoQuery = useQuery({
    queryKey: ["image-scope", busca, categoria],
    queryFn: () => resolverEscopo({ busca, categoria }),
  });
  const escopo = escopoQuery.data;
  const chaveEscopo = [busca, categoria, escopo?.somenteCodigoExato ?? null] as const;
  const [parando, setParando] = useState(false);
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
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] }),
    ]);
  }, [queryClient, ativa]);

  const completar = useCallback(async () => {
    if (rodando || !escopo) return;

    setRodando(true);
    setParando(false);
    setProcessados(0);
    setEncontrados(0);
    setSemResultadoExecucao(0);
    setEscopoExecucao(escopo);
    const parar = new AbortController();
    pararExecucao.current = parar;
    const resumoLote = criarResumoLote();

    try {
      // A fila é lida agora, com o escopo da tela no momento do clique: nada de
      // lista antiga de outra busca ou categoria.
      const lote = (await carregarFila(escopo)).slice(0, LIMITE_POR_EXECUCAO);
      if (!lote.length) {
        toast.info("Nenhum produto desta seleção está na fila de imagens.");
        return;
      }
      const agora = new Date().toISOString();
      const { cliente, signal: sinalConta } = await iniciar();
      // "Parar" interrompe só este lote; sair da conta interrompe tudo.
      const signal = AbortSignal.any([sinalConta, parar.signal]);
      const marcasConhecidas = await carregarLexicoMarcas();
      let indice = 0;

      const trabalhador = async () => {
        while (indice < lote.length && !signal.aborted) {
          const produto = lote[indice++]!;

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
            const {
              candidatos: achados,
              falhaTransitoria,
              etapasTransitorias,
            } = await buscarCandidatosImagem({
              signal,
              data: {
                ean: codigoParaBuscaImagem(produto.ean, produto.additional_eans ?? []),
                descricao: produto.description,
                categoria: produto.category,
                ...(marcasConhecidas
                  ? {
                      marca: marcaDoProduto(produto.description, marcasConhecidas),
                      marcasConhecidas,
                    }
                  : {}),
              },
            });

            signal.throwIfAborted();
            const rejeitadas = await carregarUrlsRejeitadas(produto.id, cliente);
            const decisao = decidirResultadoBusca(
              achados,
              falhaTransitoria,
              PONTUACAO_MINIMA_APROVACAO,
              rejeitadas,
            );
            registrarNoResumo(resumoLote, decisao.tipo, etapasTransitorias);

            if (decisao.tipo === "tentar_depois") {
              // Site respondeu 429/503 mesmo após novas tentativas: não é
              // "sem resultado". Volta para pending e respeita o cooldown.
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
              await persistirCandidatos(produto, achados, cliente);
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
              setEncontrados((valor) => valor + 1);
            } else if (decisao.tipo === "revisar") {
              await persistirCandidatos(produto, achados, cliente);
              await atualizarProduto(
                produto.id,
                {
                  image_status: "pending_approval",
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
              setSemResultadoExecucao((valor) => valor + 1);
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

        const { count, error: erroContagem } = await cliente
          .from("image_candidates")
          .select("id", { count: "exact", head: true })
          .eq("product_id", candidato.product_id)
          .eq("status", "pending");
        if (erroContagem) throw erroContagem;

        if (!count) {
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

        if (productId) {
          const { error: erroCandidatos } = await cliente
            .from("image_candidates")
            .delete()
            .eq("product_id", productId)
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

  const consultas = [escopoQuery, resumoQuery, revisaoQuery, candidatosQuery];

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
    encontrados,
    semResultadoExecucao,
    limitePorExecucao: LIMITE_POR_EXECUCAO,
    totalSemImagem: resumo?.semImagem ?? 0,
    totalNaFila: resumo?.naFila ?? 0,
    totalProcessando: resumo?.processando ?? 0,
    jaProcessados: (resumo?.revisao ?? 0) + (resumo?.semResultado ?? 0),
    aguardandoAprovacao: resumo?.revisao ?? 0,
    totalSemResultado: resumo?.semResultado ?? 0,
    totalConcluidos: resumo?.comImagem ?? 0,
    gruposRevisao,
    completar,
    pesquisarNovamente,
    aprovar,
    rejeitar,
  };
}
