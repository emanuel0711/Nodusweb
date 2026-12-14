import { getRequest } from "@tanstack/react-start/server";
import { analisarImagem } from "./analise-imagem";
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
import type { DiagnosticoIdentidadeImagem } from "./identidade-imagem";
import { recalcularScoreImagem } from "./score-imagem";

const entrada = z.object({
  ean: z.string().max(32).optional().default(""),
  descricao: z.string().min(2).max(220),
  categoria: z.string().max(120).nullable().optional(),
  observabilidadeId: z.string().max(80).optional(),
});

const COSMOS_CDN = "https://cdn-cosmos.bluesoft.com.br/products";

const TIMEOUT_MS = 6_000;
const MAX_BYTES = 8 * 1024 * 1024;
const MIN_SCORE_APROVAVEL = 50;

const CATEGORIAS_VARIAVEIS = [
  "acougue",
  "fruteira",
  "hortifruti",
  "fruta",
  "frutas",
  "verdura",
  "verduras",
  "legume",
  "legumes",
];

const VENDIDO_POR_PESO = /\b(kg|quilo|quilos)\b/i;
const EAN13_USO_INTERNO = /^2\d{12}$/;

export type TipoProdutoImagem = "industrializado" | "variavel";

export interface CandidatoImagemServidor {
  url: string;
  titulo: string;
  source: string;
  score: number;
  scoreDetails: Array<{ rotulo: string; pontos: number }>;
  width: number;
  height: number;
  backgroundScore: number;
  eanExato: boolean;
  identidade?: DiagnosticoIdentidadeImagem;
}

export interface DiagnosticoBuscaImagem {
  totalBrutos: number;
  totalValidos: number;
  porFonte: Record<
    string,
    {
      brutos: number;
      validos: number;
      rejeicoes: Record<string, number>;
    }
  >;
}

type CandidatoBruto = {
  url: string;
  titulo: string;
  source: string;
  eanExato: boolean;
};

type ProdutoBuscaImagem = {
  ean: string;
  descricao: string;
  categoria?: string | null | undefined;
};

function somenteNumeros(valor: unknown): string {
  return String(valor ?? "").replace(/\D/g, "");
}

function gtinValido(codigo: string): boolean {
  if (![8, 12, 13, 14].includes(codigo.length) || !/^\d+$/.test(codigo)) {
    return false;
  }

  const digitos = codigo.split("").map(Number);
  const verificador = digitos.pop();
  if (verificador == null) return false;

  let soma = 0;
  let peso = 3;

  for (let indice = digitos.length - 1; indice >= 0; indice -= 1) {
    soma += digitos[indice]! * peso;
    peso = peso === 3 ? 1 : 3;
  }

  return (10 - (soma % 10)) % 10 === verificador;
}

export function eanPublicoValido(ean: string): boolean {
  if (!gtinValido(ean)) return false;
  if (EAN13_USO_INTERNO.test(ean)) return false;
  return true;
}

export function classificarProdutoImagem(produto: ProdutoBuscaImagem): TipoProdutoImagem {
  const categoria = normalizarTexto(produto.categoria ?? "");
  const descricao = normalizarTexto(produto.descricao);
  const temEanPublico = eanPublicoValido(produto.ean);

  if (temEanPublico) return "industrializado";

  const categoriaVariavel = CATEGORIAS_VARIAVEIS.some((termo) => categoria.includes(termo));
  const codigoInternoDePeso = EAN13_USO_INTERNO.test(produto.ean);
  const vendidoPorPeso = VENDIDO_POR_PESO.test(descricao);

  if (categoriaVariavel || codigoInternoDePeso || vendidoPorPeso) {
    return "variavel";
  }

  return "industrializado";
}

/** Fontes por GTIN. Hoje só a Cosmos devolve imagens (auditoria 14/12/2026). */
export function candidatosPorEan(ean: string): CandidatoBruto[] {
  if (!eanPublicoValido(ean)) return [];
  return [
    {
      url: `${COSMOS_CDN}/${encodeURIComponent(ean)}`,
      titulo: ean,
      source: "cosmos",
      eanExato: true,
    },
  ];
}

function criarDiagnostico(
  lista: CandidatoBruto[],
  medidor?: MedidorBuscaImagem,
): DiagnosticoBuscaImagem {
  const diagnostico: DiagnosticoBuscaImagem = {
    totalBrutos: lista.length,
    totalValidos: 0,
    porFonte: {},
  };

  for (const candidato of lista) {
    medidor?.registrarCandidatos(candidato.source, 1);
    diagnostico.porFonte[candidato.source] ??= {
      brutos: 0,
      validos: 0,
      rejeicoes: {},
    };
    diagnostico.porFonte[candidato.source]!.brutos += 1;
  }

  return diagnostico;
}

async function analisarCandidatos(
  lista: CandidatoBruto[],
  produto: ProdutoBuscaImagem,
  tipo: TipoProdutoImagem,
  medidor?: MedidorBuscaImagem,
): Promise<{
  candidatos: CandidatoImagemServidor[];
  diagnostico: DiagnosticoBuscaImagem;
  falhaTransitoria: boolean;
}> {
  const diagnostico = criarDiagnostico(lista, medidor);
  let falhaTransitoria = false;

  const analisados = await Promise.all(
    lista.map(async (candidato) => {
      const resultado = await analisarImagem(candidato.url, {
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES,
        signal: getRequest().signal,
        medidor,
        fonte: candidato.source,
      });
      const fonte = diagnostico.porFonte[candidato.source]!;

      if (!resultado.analise) {
        if (resultado.transitoria) falhaTransitoria = true;
        fonte.rejeicoes[resultado.motivo] = (fonte.rejeicoes[resultado.motivo] ?? 0) + 1;
        medidor?.registrarRejeicao(candidato.source, resultado.motivo);
        return null;
      }

      fonte.validos += 1;
      diagnostico.totalValidos += 1;

      const pontuado = recalcularScoreImagem(
        {
          url: candidato.url,
          titulo: candidato.titulo,
          source: candidato.source,
          score: 0,
          scoreDetails: [],
          width: resultado.analise.width,
          height: resultado.analise.height,
          backgroundScore: resultado.analise.backgroundScore,
          eanExato: candidato.eanExato,
        },
        produto.descricao,
        tipo,
      );
      medidor?.registrarValido(candidato.source, pontuado.score >= MIN_SCORE_APROVAVEL);
      return pontuado;
    }),
  );

  const candidatos = analisados
    .filter((item): item is CandidatoImagemServidor => Boolean(item))
    .sort((a, b) => b.score - a.score);

  return { candidatos, diagnostico, falhaTransitoria };
}

/**
 * Etapa base: imagem por GTIN público. A busca textual fica com o site do
 * fabricante e o catálogo do varejista (etapas seguintes do orquestrador).
 */
export const buscarCandidatosImagem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((dados: unknown) => entrada.parse(dados))
  .handler(async ({ data }) => {
    const medidor = criarMedidorBuscaImagem({
      buscaId: data.observabilidadeId ?? criarIdObservabilidadeImagem(),
      etapa: "base",
    });
    const ean = somenteNumeros(data.ean);
    const produto: ProdutoBuscaImagem = {
      descricao: data.descricao,
      categoria: data.categoria,
      ean,
    };

    const tipoProduto = classificarProdutoImagem(produto);
    const usarBuscaPorEan = tipoProduto === "industrializado" && eanPublicoValido(ean);
    const brutos = usarBuscaPorEan ? candidatosPorEan(ean) : [];
    const resultado = await analisarCandidatos(brutos, produto, tipoProduto, medidor);

    const candidatos = resultado.candidatos.slice(0, 5);
    const observabilidade = medidor.finalizar({
      tipoProduto,
      chaveBusca: usarBuscaPorEan ? "ean" : "descricao",
      candidatosFinais: candidatos.length,
      fontesFinais: candidatos.map((candidato) => candidato.source),
      payloadCandidatosBytes: tamanhoJsonBytes(candidatos),
    });
    return {
      candidatos,
      diagnostico: resultado.diagnostico,
      tipoProduto,
      estrategia: usarBuscaPorEan ? ("ean" as const) : ("texto" as const),
      falhaTransitoria: resultado.falhaTransitoria,
      ...(observabilidade ? { observabilidade } : {}),
    };
  });
