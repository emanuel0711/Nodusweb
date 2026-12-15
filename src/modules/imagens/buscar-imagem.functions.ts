import {
  buscarCandidatosImagem as buscarCandidatosImagemBase,
  type CandidatoImagemServidor,
  type TipoProdutoImagem,
} from "./busca-imagens.functions";
import { buscarCandidatosFabricante } from "./busca-fabricantes.functions";
import { buscarCandidatosWeb } from "./busca-web-imagens.functions";
import { recalcularScoreImagem } from "./score-imagem";
import { aprovavelAutomaticamente } from "./aprovacao-automatica";
import { consultasImagem, expandirDescricaoImagem } from "./consulta-imagem";
import type { OpcoesIdentidadeImagem } from "./identidade-imagem";
import {
  criarIdObservabilidadeImagem,
  criarMedidorBuscaImagem,
  tamanhoJsonBytes,
  type MedidorBuscaImagem,
  type OrigemBuscaImagem,
  type ResumoObservabilidadeImagem,
} from "./observabilidade-imagens";

const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ITENS = 300;
const MIN_CANDIDATOS_ANTES_FALLBACK = 2;

type ArgumentosBuscaImagem = {
  signal?: AbortSignal;
  data: {
    ean?: string;
    descricao: string;
    categoria?: string | null;
    /** Marca do produto pelo léxico do catálogo (`marcaDoProduto`). */
    marca?: string[];
    /** Léxico de marcas do catálogo; sem ele vale a comparação antiga. */
    marcasConhecidas?: ReadonlySet<string>;
  };
};

type ResultadoBuscaBase = Awaited<ReturnType<typeof buscarCandidatosImagemBase>>;
type ResultadoBusca = Omit<ResultadoBuscaBase, "observabilidade"> & {
  candidatos: CandidatoImagemServidor[];
  /**
   * Algum site respondeu 429/503 mesmo após novas tentativas. Sem candidato
   * aprovável, a fila trata o produto como falha temporária (volta a pending).
   */
  falhaTransitoria: boolean;
  /** Etapas em que o 429/503 persistiu (cosmos, fabricante, zaffari). */
  etapasTransitorias: string[];
  observabilidade: {
    pipeline: ResumoObservabilidadeImagem;
    etapas: ResumoObservabilidadeImagem[];
  } | null;
};

type CacheItem = {
  expiraEm: number;
  resultado: ResultadoBusca;
};

const cache = new Map<string, CacheItem>();
const buscasEmAndamento = new Map<string, Promise<ResultadoBusca>>();

function registrarResultadoEtapa(
  medidor: MedidorBuscaImagem,
  etapa: "base" | "fabricante" | "varejistas",
  candidatos: CandidatoImagemServidor[],
): void {
  medidor.registrarCandidatos(etapa, candidatos.length);
  for (const candidato of candidatos)
    medidor.registrarValido(etapa, aprovavelAutomaticamente(candidato, 50));
}

function avaliarCandidatos(
  candidatos: CandidatoImagemServidor[],
  descricao: string,
  tipoProduto: TipoProdutoImagem,
  opcoesIdentidade: OpcoesIdentidadeImagem,
): CandidatoImagemServidor[] {
  return candidatos.map((candidato) =>
    recalcularScoreImagem(candidato, descricao, tipoProduto, opcoesIdentidade),
  );
}

function quantidadeCompativeis(candidatos: CandidatoImagemServidor[]): number {
  return candidatos.filter(
    (candidato) => candidato.eanExato || candidato.identidade?.estado === "COMPATIBLE",
  ).length;
}

function prioridadeIdentidade(candidato: CandidatoImagemServidor): number {
  if (candidato.eanExato) return 3;
  if (candidato.identidade?.estado === "COMPATIBLE") return 2;
  if (candidato.identidade?.estado === "UNKNOWN") return 1;
  return 0;
}

function observabilidadeDasEtapas(
  resultados: Array<{ observabilidade?: ResumoObservabilidadeImagem | null }>,
): ResumoObservabilidadeImagem[] {
  return resultados.flatMap((resultado) =>
    resultado.observabilidade ? [resultado.observabilidade] : [],
  );
}

function resultadoReutilizado(
  resultado: ResultadoBusca,
  origem: Exclude<OrigemBuscaImagem, "nova">,
  buscaId: string,
): ResultadoBusca {
  const medidor = criarMedidorBuscaImagem({ buscaId, etapa: "pipeline" });
  registrarResultadoEtapa(medidor, "base", resultado.candidatos);
  const pipeline = medidor.finalizar({
    origem,
    tipoProduto: resultado.tipoProduto ?? "desconhecido",
    chaveBusca: resultado.estrategia?.startsWith("ean") ? "ean" : "descricao",
    candidatosFinais: resultado.candidatos.length,
    payloadCandidatosBytes: tamanhoJsonBytes(resultado.candidatos),
  });
  return {
    ...resultado,
    observabilidade: pipeline ? { pipeline, etapas: [] } : null,
  };
}

function chaveBusca(argumentos: ArgumentosBuscaImagem): string {
  const { ean = "", descricao, categoria = "" } = argumentos.data;
  return `${ean}|${descricao.trim().toLowerCase()}|${categoria ?? ""}`;
}

function lerCache(chave: string): ResultadoBusca | null {
  const item = cache.get(chave);
  if (!item) return null;

  if (item.expiraEm <= Date.now()) {
    cache.delete(chave);
    return null;
  }

  return item.resultado;
}

function salvarCache(chave: string, resultado: ResultadoBusca) {
  if (cache.size >= CACHE_MAX_ITENS) {
    const primeiraChave = cache.keys().next().value;
    if (primeiraChave) cache.delete(primeiraChave);
  }

  cache.set(chave, {
    expiraEm: Date.now() + CACHE_TTL_MS,
    resultado,
  });
}

function mesclarCandidatos(
  principais: CandidatoImagemServidor[],
  adicionais: CandidatoImagemServidor[],
): CandidatoImagemServidor[] {
  const mapa = new Map<string, CandidatoImagemServidor>();

  for (const candidato of [...principais, ...adicionais]) {
    if (!candidato.url || mapa.has(candidato.url)) continue;
    mapa.set(candidato.url, candidato);
  }

  return [...mapa.values()];
}

async function executarBusca(
  argumentos: ArgumentosBuscaImagem,
  buscaId: string,
  medidor: MedidorBuscaImagem,
): Promise<ResultadoBusca> {
  const resultadosEtapas: Array<{ observabilidade?: ResumoObservabilidadeImagem | null }> = [];
  // Marca e léxico ficam no navegador: não vão no corpo do pedido ao servidor.
  const { ean, descricao, categoria } = argumentos.data;
  const resultado = await buscarCandidatosImagemBase({
    ...(argumentos.signal ? { signal: argumentos.signal } : {}),
    data: {
      ...(ean !== undefined ? { ean } : {}),
      descricao,
      categoria,
      observabilidadeId: buscaId,
    },
  });
  resultadosEtapas.push(resultado);
  argumentos.signal?.throwIfAborted();
  const tipoProduto: TipoProdutoImagem = resultado.tipoProduto ?? "industrializado";
  // Abreviações do ERP por extenso ("BISC RECH" -> "biscoito recheado") para
  // comparar com o nome que o site usa. A descrição original segue para o GTIN.
  const descricaoAvaliada = expandirDescricaoImagem(argumentos.data.descricao);
  const opcoesIdentidade: OpcoesIdentidadeImagem = argumentos.data.marcasConhecidas
    ? { marca: argumentos.data.marca ?? [], marcasConhecidas: argumentos.data.marcasConhecidas }
    : {};
  const avaliar = (lista: CandidatoImagemServidor[]) =>
    avaliarCandidatos(lista, descricaoAvaliada, tipoProduto, opcoesIdentidade);

  let falhaTransitoria = resultado.falhaTransitoria;
  const etapasTransitorias: string[] = resultado.falhaTransitoria ? ["cosmos"] : [];
  let candidatos = avaliar(resultado.candidatos);
  registrarResultadoEtapa(medidor, "base", candidatos);
  let estagiosFallback = 0;

  // Quando a descrição contém uma marca conhecida, o site oficial do fabricante
  // é a primeira alternativa depois das fontes por GTIN. A busca só aceita
  // imagens cercadas por texto compatível com o nome do produto.
  if (quantidadeCompativeis(candidatos) < MIN_CANDIDATOS_ANTES_FALLBACK) {
    estagiosFallback += 1;
    const fabricante = await buscarCandidatosFabricante({
      ...(argumentos.signal ? { signal: argumentos.signal } : {}),
      data: {
        descricao: argumentos.data.descricao,
        categoria: argumentos.data.categoria ?? null,
        observabilidadeId: buscaId,
      },
    });

    resultadosEtapas.push(fabricante);
    falhaTransitoria ||= fabricante.falhaTransitoria;
    if (fabricante.falhaTransitoria) etapasTransitorias.push("fabricante");
    argumentos.signal?.throwIfAborted();
    candidatos = mesclarCandidatos(candidatos, fabricante.candidatos);
    candidatos = avaliar(candidatos);
    registrarResultadoEtapa(medidor, "fabricante", fabricante.candidatos);
  }

  // Se o fabricante não tiver imagem utilizável, tenta catálogos estruturados
  // de grandes supermercados. Não voltamos a usar busca aberta de imagens.
  if (quantidadeCompativeis(candidatos) < MIN_CANDIDATOS_ANTES_FALLBACK) {
    estagiosFallback += 1;
    const varejistas = await buscarCandidatosWeb({
      ...(argumentos.signal ? { signal: argumentos.signal } : {}),
      data: {
        descricao: argumentos.data.descricao,
        consultas: consultasImagem(argumentos.data.descricao, argumentos.data.marca),
        categoria: argumentos.data.categoria ?? null,
        observabilidadeId: buscaId,
      },
    });

    resultadosEtapas.push(varejistas);
    falhaTransitoria ||= varejistas.falhaTransitoria;
    if (varejistas.falhaTransitoria) etapasTransitorias.push("zaffari");
    argumentos.signal?.throwIfAborted();
    candidatos = mesclarCandidatos(candidatos, varejistas.candidatos);
    candidatos = avaliar(candidatos);
    registrarResultadoEtapa(medidor, "varejistas", varejistas.candidatos);
  }

  const candidatosFinais = avaliar(candidatos)
    .sort((a, b) => prioridadeIdentidade(b) - prioridadeIdentidade(a) || b.score - a.score)
    .slice(0, 5);
  if (candidatosFinais.some((candidato) => aprovavelAutomaticamente(candidato, 50)))
    medidor.registrarAprovavel();
  const pipeline = medidor.finalizar({
    tipoProduto,
    chaveBusca: resultado.estrategia?.startsWith("ean") ? "ean" : "descricao",
    candidatosFinais: candidatosFinais.length,
    payloadCandidatosBytes: tamanhoJsonBytes(candidatosFinais),
    estagiosFallback,
  });

  return {
    ...resultado,
    candidatos: candidatosFinais,
    falhaTransitoria,
    etapasTransitorias,
    observabilidade: pipeline
      ? { pipeline, etapas: observabilidadeDasEtapas(resultadosEtapas) }
      : null,
  };
}

/**
 * Ponto único usado pela interface para pesquisar imagens.
 *
 * Ordem de descoberta: Cosmos por GTIN, site oficial do fabricante quando a
 * marca é reconhecida e, por último, o catálogo VTEX do Zaffari. Resultado
 * com falha temporária (429/503) não entra no cache.
 */
export async function buscarCandidatosImagem(
  argumentos: ArgumentosBuscaImagem,
): Promise<ResultadoBusca> {
  argumentos.signal?.throwIfAborted();
  const buscaId = criarIdObservabilidadeImagem();
  const chave = chaveBusca(argumentos);
  const emCache = lerCache(chave);
  if (emCache) return resultadoReutilizado(emCache, "cache", buscaId);

  // Cancelar um consumidor não pode interromper a busca compartilhada de outro.
  if (argumentos.signal) {
    const medidor = criarMedidorBuscaImagem({ buscaId, etapa: "pipeline" });
    const resultado = await executarBusca(argumentos, buscaId, medidor);
    argumentos.signal.throwIfAborted();
    if (!resultado.falhaTransitoria) salvarCache(chave, resultado);
    return resultado;
  }

  const existente = buscasEmAndamento.get(chave);
  if (existente) {
    const resultado = await existente;
    return resultadoReutilizado(resultado, "compartilhada", buscaId);
  }

  const medidor = criarMedidorBuscaImagem({ buscaId, etapa: "pipeline" });
  const promessa = executarBusca(argumentos, buscaId, medidor)
    .then((resultado) => {
      if (!resultado.falhaTransitoria) salvarCache(chave, resultado);
      return resultado;
    })
    .finally(() => {
      buscasEmAndamento.delete(chave);
    });

  buscasEmAndamento.set(chave, promessa);
  return promessa;
}

export type { CandidatoImagemServidor };
