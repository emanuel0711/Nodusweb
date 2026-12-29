import { getRequest } from "@tanstack/react-start/server";
import { analisarImagem } from "./analise-imagem";
import { requisitarExterno, type LimiteSite } from "./requisicao-externa";
import {
  criarIdObservabilidadeImagem,
  criarMedidorBuscaImagem,
  tamanhoJsonBytes,
  type MedidorBuscaImagem,
} from "./observabilidade-imagens";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { normalizarTexto } from "@/shared/texto";
import type { CandidatoImagemServidor } from "./busca-imagens.functions";

const entrada = z.object({
  descricao: z.string().min(2).max(220),
  /** Consultas prontas (`consultasImagem`), da mais completa para a mais curta. */
  consultas: z.array(z.string().min(2).max(160)).max(2).optional(),
  categoria: z.string().max(120).nullable().optional(),
  observabilidadeId: z.string().max(80).optional(),
});

const TIMEOUT_MS = 7_000;
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_VALIDOS = 5;
const CONCORRENCIA_ANALISE = 3;

const UNIDADES = /\b(?:kg|quilo|quilos|un|und|unidade|unidades|pct|pacote|cx|caixa|bandeja)\b/gi;
const MEDIDAS = /\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litro|litros|un|und)\b/gi;
const CODIGO_INTERNO = /\b\d{3,6}\b/g;

const FONTES = [
  {
    source: "zaffari",
    baseUrl: "https://www.zaffari.com.br",
  },
] as const;

type ProdutoVtex = {
  productName?: string;
  productTitle?: string;
  linkText?: string;
  items?: Array<{
    ean?: string;
    images?: Array<{
      imageUrl?: string;
      imageLabel?: string;
      imageText?: string;
    }>;
  }>;
};

type CandidatoCatalogo = {
  url: string;
  titulo: string;
  source: string;
};

function limparDescricao(descricao: string): string {
  return normalizarTexto(descricao)
    .replace(MEDIDAS, " ")
    .replace(UNIDADES, " ")
    .replace(CODIGO_INTERNO, " ")
    .replace(/\b(?:aprox|aproximadamente|emb|embalado|embalada)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type EstadoBusca = {
  falhaTransitoria: boolean;
  /** Preenchido no primeiro 429/503 persistente: a busca para de pedir ao site. */
  limite: LimiteSite | null;
};

function palavras(texto: string): string[] {
  return normalizarTexto(texto)
    .split(/\s+/)
    .filter((palavra) => palavra.length >= 3);
}

function coberturaTitulo(termo: string, titulo: string): number {
  const termos = palavras(termo);
  if (!termos.length) return 0;
  const alvo = normalizarTexto(titulo);
  const acertos = termos.filter((palavra) => alvo.includes(palavra)).length;
  return acertos / termos.length;
}

/**
 * Pergunta o termo ao catálogo nas duas formas da VTEX. Se uma acha produtos, a
 * falha da outra não importa; se ela só devolve vazio, a falha da outra ainda
 * conta como temporária. Devolve `null` quando nenhuma respondeu.
 */
async function consultarVtex(
  baseUrl: string,
  termo: string,
  fonte: string,
  estado: EstadoBusca,
  medidor?: MedidorBuscaImagem,
): Promise<ProdutoVtex[] | null> {
  const consultas = [
    `${baseUrl}/api/catalog_system/pub/products/search/${encodeURIComponent(termo)}`,
    `${baseUrl}/api/catalog_system/pub/products/search?ft=${encodeURIComponent(termo)}`,
  ];
  let respondeu = false;
  let falhou = false;

  for (const url of consultas) {
    const { resposta, transitoria, limite } = await requisitarExterno(url, {
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_BYTES,
      init: {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (compatible; NodusCatalogBot/1.0)",
          Range: "resources=0-9",
        },
        signal: getRequest().signal,
      },
      medidor,
      fonte,
    });
    if (transitoria) falhou = true;
    if (limite) {
      // As consultas seguintes não rodam: vazio aqui não é "sem resultado".
      estado.limite = limite;
      break;
    }
    if (!resposta?.ok) continue;

    try {
      const dados = (await resposta.json()) as ProdutoVtex[];
      if (!Array.isArray(dados)) throw new Error("Resposta fora do formato do catálogo.");
      respondeu = true;
      if (dados.length) return dados;
    } catch {
      // 200 sem a lista (página de bloqueio, JSON cortado) não prova "sem resultado".
      falhou = true;
    }
  }

  if (falhou) estado.falhaTransitoria = true;
  return respondeu ? [] : null;
}

async function buscarCatalogos(
  termo: string,
  estado: EstadoBusca,
  medidor?: MedidorBuscaImagem,
): Promise<{ candidatos: CandidatoCatalogo[]; respondeu: boolean }> {
  let respondeu = false;
  const resultados = await Promise.all(
    FONTES.map(async ({ source, baseUrl }) => {
      const produtos = await consultarVtex(baseUrl, termo, source, estado, medidor);
      if (produtos) respondeu = true;
      const candidatos: CandidatoCatalogo[] = [];

      for (const produto of produtos ?? []) {
        const titulo = produto.productName ?? produto.productTitle ?? produto.linkText ?? "";

        // Catálogo de supermercado só entra se o nome real do produto tiver
        // relação mínima com a descrição pesquisada. Isso evita imagens aleatórias.
        if (!titulo || coberturaTitulo(termo, titulo) < 0.5) continue;

        for (const item of produto.items ?? []) {
          for (const imagem of item.images ?? []) {
            const url = imagem.imageUrl?.trim();
            if (!url) continue;

            candidatos.push({
              url,
              titulo,
              source,
            });
          }
        }
      }

      return candidatos;
    }),
  );

  const unicos = new Map<string, CandidatoCatalogo>();
  for (const candidato of resultados.flat()) {
    if (!unicos.has(candidato.url)) unicos.set(candidato.url, candidato);
  }

  const candidatos = [...unicos.values()].slice(0, 12);
  for (const [fonte, quantidade] of Object.entries(
    candidatos.reduce<Record<string, number>>((acumulado, candidato) => {
      acumulado[candidato.source] = (acumulado[candidato.source] ?? 0) + 1;
      return acumulado;
    }, {}),
  )) {
    medidor?.registrarCandidatos(fonte, quantidade);
  }
  return { candidatos, respondeu };
}

async function analisarComConcorrencia(
  candidatos: CandidatoCatalogo[],
  estado: EstadoBusca,
  medidor?: MedidorBuscaImagem,
): Promise<CandidatoImagemServidor[]> {
  const resultados: CandidatoImagemServidor[] = [];
  let indice = 0;

  async function trabalhador() {
    while (!estado.limite && indice < candidatos.length && resultados.length < MAX_VALIDOS) {
      const candidato = candidatos[indice++]!;
      const resultado = await analisarImagem(candidato.url, {
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        signal: getRequest().signal,
        medidor,
        fonte: candidato.source,
      });
      if (!resultado.analise) {
        if (resultado.transitoria) estado.falhaTransitoria = true;
        if (resultado.limite) estado.limite = resultado.limite;
        medidor?.registrarRejeicao(candidato.source, resultado.motivo);
        continue;
      }
      const analise = resultado.analise;
      medidor?.registrarValido(candidato.source, false);

      resultados.push({
        url: candidato.url,
        titulo: candidato.titulo,
        source: candidato.source,
        score: 0,
        scoreDetails: [],
        width: analise.width,
        height: analise.height,
        backgroundScore: analise.backgroundScore,
        eanExato: false,
      });
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCORRENCIA_ANALISE, candidatos.length) }, trabalhador),
  );

  return resultados.slice(0, MAX_VALIDOS);
}

export const buscarCandidatosWeb = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((dados: unknown) => entrada.parse(dados))
  .handler(async ({ data }) => {
    const medidor = criarMedidorBuscaImagem({
      buscaId: data.observabilidadeId ?? criarIdObservabilidadeImagem(),
      etapa: "varejistas",
    });
    const termos = (
      data.consultas?.length ? data.consultas : [limparDescricao(data.descricao)]
    ).filter(Boolean);
    if (!termos.length) {
      const observabilidade = medidor.finalizar({
        chaveBusca: "descricao",
        candidatosFinais: 0,
        payloadCandidatosBytes: tamanhoJsonBytes([]),
      });
      return {
        candidatos: [] as CandidatoImagemServidor[],
        falhaTransitoria: false,
        limite: null as LimiteSite | null,
        ...(observabilidade ? { observabilidade } : {}),
      };
    }

    const estado: EstadoBusca = { falhaTransitoria: false, limite: null };
    // A consulta curta (tipo + marca) só roda quando a completa não acha nada.
    let candidatosCatalogo: CandidatoCatalogo[] = [];
    for (const termo of termos) {
      const catalogo = await buscarCatalogos(termo, estado, medidor);
      candidatosCatalogo = catalogo.candidatos;
      // Site limitando ou fora do ar: outra consulta agora só somaria espera.
      if (candidatosCatalogo.length || estado.limite || !catalogo.respondeu) break;
    }
    const candidatos = await analisarComConcorrencia(candidatosCatalogo, estado, medidor);

    const observabilidade = medidor.finalizar({
      chaveBusca: "descricao",
      candidatosFinais: candidatos.length,
      fontesFinais: candidatos.map((candidato) => candidato.source),
      payloadCandidatosBytes: tamanhoJsonBytes(candidatos),
    });
    return {
      candidatos,
      falhaTransitoria: estado.falhaTransitoria,
      limite: estado.limite,
      ...(observabilidade ? { observabilidade } : {}),
    };
  });
