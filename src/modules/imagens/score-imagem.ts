import { normalizarTexto } from "@/shared/texto";
import type { CandidatoImagemServidor, TipoProdutoImagem } from "./busca-imagens.functions";
import {
  analisarIdentidadeImagem,
  type DiagnosticoIdentidadeImagem,
  type DimensaoIdentidadeImagem,
  type OpcoesIdentidadeImagem,
  citaFamilia,
} from "./identidade-imagem";
import { equivalentesImagem } from "./consulta-imagem";

const PALAVRAS_IGNORADAS = new Set([
  "de",
  "do",
  "da",
  "com",
  "sem",
  "kg",
  "un",
  "und",
  "unidade",
  "unidades",
  "pct",
  "pacote",
  "cx",
  "caixa",
  "produto",
  "embalado",
  "embalada",
  "bandeja",
]);

/**
 * Teto para candidato sem EAN exato que não comprova a identidade: fica
 * abaixo do mínimo de aprovação automática (50), como as outras proteções.
 */
const TETO_SEM_IDENTIDADE = 49;

/** Dimensões cujo conflito derruba a pontuação (marca ou peso/volume diferente). */
const DIMENSOES_QUE_LIMITAM: readonly DimensaoIdentidadeImagem[] = ["marca", "medida"];

/** Rótulos gravados em score_details; a revisão lê os mesmos para os avisos. */
const ROTULO_CONFLITO_IDENTIDADE = "Identidade · conflito em";
export const ROTULO_PROTECAO_MARCA_OU_MEDIDA = "Proteção · marca ou peso/volume diferente";
export const ROTULO_PROTECAO_MARCA_AUSENTE = "Proteção · marca do produto ausente";

/**
 * Quarentena: candidato que quase certamente é outro produto. Fica salvo como
 * `pending` com esta marca em score_details, fora da revisão, e pode ser
 * restaurado. O que decide é o tipo de conflito, nunca a nota.
 */
export const ROTULO_QUARENTENA = "Quarentena";
/** A pessoa devolveu o candidato à revisão: uma nova busca não o descarta de novo. */
export const ROTULO_QUARENTENA_RESTAURADA = "Quarentena · restaurada";
const PREFIXO_MOTIVO_QUARENTENA = "Quarentena · ";
/** Diferença de peso/volume até este limite pode ser só mudança de embalagem: vai para revisão. */
const TOLERANCIA_MEDIDA = 0.05;
/** Abaixo disto, menos da metade das palavras do produto aparece no achado. */
const COBERTURA_MINIMA = 0.5;

const PESO = /(\d+[.,]?\d*)\s?(kg|g|gr|ml|l|lt|litro|litros)\b/gi;
const CODIGO_INTERNO_SOLTO = /^\d{3,6}$/;

function palavrasRelevantes(descricao: string, tipo: TipoProdutoImagem): string[] {
  return normalizarTexto(descricao)
    .split(/\s+/)
    .filter(Boolean)
    .filter((palavra) => palavra.length >= 3)
    .filter((palavra) => !PALAVRAS_IGNORADAS.has(palavra))
    .filter((palavra) => tipo !== "variavel" || !CODIGO_INTERNO_SOLTO.test(palavra));
}

function alvoCandidato(candidato: CandidatoImagemServidor): string {
  let url = candidato.url;

  try {
    url = decodeURIComponent(url);
  } catch {
    // Mantém a URL original quando houver escape inválido.
  }

  return normalizarTexto(`${candidato.titulo} ${url}`);
}

function pontosFonte(candidato: CandidatoImagemServidor): number {
  if (candidato.source.startsWith("oficial_")) return 15;

  const fontes: Record<string, number> = {
    cosmos: 15,
    zaffari: 13,
  };

  return fontes[candidato.source] ?? 3;
}

function pontosQualidade(candidato: CandidatoImagemServidor) {
  const menorDimensao = Math.min(candidato.width ?? 0, candidato.height ?? 0);
  const resolucao = Math.max(0, Math.min(10, Math.round((menorDimensao / 900) * 10)));
  const fundo = Math.max(0, Math.min(15, Math.round((candidato.backgroundScore ?? 0) * 15)));

  return {
    total: resolucao + fundo,
    detalhes: [
      { rotulo: "Qualidade · resolução", pontos: resolucao },
      { rotulo: "Qualidade · fundo claro", pontos: fundo },
    ],
  };
}

function pesoCompativel(descricao: string, alvo: string): boolean {
  const medidas = [...descricao.matchAll(PESO)].map(([, numero, unidade]) =>
    normalizarTexto(`${numero}${unidade}`).replace(",", "."),
  );
  const alvoCompacto = alvo.replace(/\s/g, "");

  return medidas.some((medida) => alvoCompacto.includes(medida.replace(/\s/g, "")));
}

/**
 * O produto tem marca conhecida pelo léxico do catálogo e o achado não a
 * traz. Conflito com outra marca conhecida já entra em `conflitos`. Imagem do
 * site oficial já vem da marca, mesmo sem o nome dela no título.
 */
function marcaConhecidaAusente(
  candidato: CandidatoImagemServidor,
  opcoes: OpcoesIdentidadeImagem,
  identidade: DiagnosticoIdentidadeImagem,
): boolean {
  return (
    !candidato.source.startsWith("oficial_") &&
    opcoes.marcasConhecidas !== undefined &&
    (opcoes.marca?.length ?? 0) > 0 &&
    identidade.dimensoes.marca.estado === "UNKNOWN"
  );
}

/**
 * Lê "750g" ou "500ml", como a identidade grava as medidas. No texto original,
 * "1.000g" é mil gramas, mas a identidade grava 1 g.
 */
function lerMedida(medida: string, original = ""): { valor: number; unidade: string } | null {
  const partes = /^(\d+(?:\.\d+)?)(g|ml)$/.exec(medida);
  if (!partes) return null;
  const milhar = /^\d{1,3}\.\d{3}\s*(g|ml)/i.test(original);
  return { valor: Number(partes[1]) * (milhar ? 1000 : 1), unidade: partes[2]! };
}

/**
 * Menor diferença relativa entre as medidas do produto e as do achado. Grama
 * contra mililitro não se compara: devolve null e a pessoa decide na revisão.
 */
function diferencaMedida(identidade: DiagnosticoIdentidadeImagem): number | null {
  const { alvo, candidato, originaisAlvo, originaisCandidato } = identidade.dimensoes.medida;
  const diferencas = alvo.flatMap((textoAlvo, i) => {
    const doProduto = lerMedida(textoAlvo, originaisAlvo[i]);
    return candidato.flatMap((textoCandidato, j) => {
      const doAchado = lerMedida(textoCandidato, originaisCandidato[j]);
      if (!doProduto || !doAchado || doProduto.unidade !== doAchado.unidade) return [];
      return [Math.abs(doProduto.valor - doAchado.valor) / doProduto.valor];
    });
  });
  return diferencas.length ? Math.min(...diferencas) : null;
}

/**
 * Motivos para tirar o candidato da revisão. Conflitos de multipack, embalagem
 * e apresentação ficam de fora: já acusaram imagem que a pessoa aprovou.
 *
 * Para a aprovação automática, qualquer palavra a mais já é conflito. Aqui o
 * valor do produto não pode aparecer no achado: "Zero" contra "Original Zero"
 * é dúvida para a revisão, não outro produto.
 */
function avaliarQuarentena(
  candidato: CandidatoImagemServidor,
  opcoes: OpcoesIdentidadeImagem,
  identidade: DiagnosticoIdentidadeImagem,
  baixaCorrespondencia: boolean,
): string[] {
  if (candidato.eanExato) return [];
  const conflita = (dimensao: DimensaoIdentidadeImagem) => identidade.conflitos.includes(dimensao);
  const semNadaEmComum = (dimensao: "sabor" | "variante") => {
    const { alvo, candidato: achado } = identidade.dimensoes[dimensao];
    return conflita(dimensao) && !alvo.some((valor) => achado.includes(valor));
  };
  const familia = identidade.dimensoes.familia.alvo[0];
  const motivos: string[] = [];
  // Sem o léxico, a comparação antiga acusa outra marca só pela ordem das
  // palavras ("ARROZ TIO JOAO"): serve de aviso, não para descartar.
  if (opcoes.marcasConhecidas !== undefined && conflita("marca")) motivos.push("Marca diferente");
  const diferenca = conflita("medida") ? diferencaMedida(identidade) : null;
  // A folga mínima só absorve o arredondamento da divisão (5% exatos ficam).
  if (diferenca !== null && diferenca > TOLERANCIA_MEDIDA + 1e-9)
    motivos.push("Peso/volume mais de 5% diferente");
  if (semNadaEmComum("sabor")) motivos.push("Sabor diferente");
  if (semNadaEmComum("variante")) motivos.push("Variante diferente");
  if (conflita("familia") && familia && !citaFamilia(candidato.titulo, familia))
    motivos.push("Tipo de produto diferente");
  if (baixaCorrespondencia) motivos.push("Menos da metade das palavras");
  if (marcaConhecidaAusente(candidato, opcoes, identidade)) motivos.push("Sem a marca do produto");
  return motivos;
}

export function recalcularScoreImagem(
  candidato: CandidatoImagemServidor,
  descricaoProduto: string,
  tipoProduto: TipoProdutoImagem,
  opcoesIdentidade: OpcoesIdentidadeImagem = {},
): CandidatoImagemServidor {
  const alvo = alvoCandidato(candidato);
  const identidade = analisarIdentidadeImagem(
    descricaoProduto,
    candidato.titulo,
    candidato.url,
    candidato.eanExato,
    opcoesIdentidade,
  );
  const termos = palavrasRelevantes(descricaoProduto, tipoProduto);
  const acertos = termos.filter((termo) =>
    equivalentesImagem(termo).some((forma) => alvo.includes(forma)),
  ).length;
  const cobertura = termos.length ? acertos / termos.length : 0;
  const detalhes: Array<{ rotulo: string; pontos: number }> = [];

  let correspondencia = 0;

  if (tipoProduto === "industrializado" && candidato.eanExato) {
    const ean = 45;
    const descricao = Math.round(cobertura * 10);
    const peso = pesoCompativel(descricaoProduto, alvo) ? 5 : 0;
    correspondencia = Math.min(60, ean + descricao + peso);

    detalhes.push({ rotulo: "Correspondência · EAN exato", pontos: ean });
    detalhes.push({
      rotulo: `Correspondência · descrição (${acertos}/${termos.length})`,
      pontos: descricao,
    });
    if (peso) {
      detalhes.push({
        rotulo: "Correspondência · peso/volume",
        pontos: peso,
      });
    }
  } else {
    const descricao = Math.round(cobertura * 55);
    const peso =
      tipoProduto === "industrializado" && pesoCompativel(descricaoProduto, alvo) ? 5 : 0;
    correspondencia = Math.min(60, descricao + peso);

    detalhes.push({
      rotulo: `Correspondência · descrição (${acertos}/${termos.length})`,
      pontos: descricao,
    });
    if (peso) {
      detalhes.push({
        rotulo: "Correspondência · peso/volume",
        pontos: peso,
      });
    }
  }

  const qualidade = pontosQualidade(candidato);
  const fonte = pontosFonte(candidato);

  detalhes.push(...qualidade.detalhes);
  detalhes.push({ rotulo: `Fonte · ${candidato.source}`, pontos: fonte });

  let total = Math.min(100, correspondencia + qualidade.total + fonte);

  const baixaCorrespondencia =
    !candidato.eanExato && termos.length > 0 && cobertura < COBERTURA_MINIMA;
  if (baixaCorrespondencia) {
    total = Math.min(total, 49);
    detalhes.push({
      rotulo: "Proteção · baixa correspondência",
      pontos: 0,
    });
  }

  // Produtos variáveis sem GTIN público nunca são aprovados automaticamente.
  // Mesmo uma boa correspondência em site oficial ou supermercado exige revisão
  // humana, pois cortes por peso e hortifrúti podem ter apresentações distintas.
  if (tipoProduto === "variavel" && !candidato.eanExato) {
    total = Math.min(total, 49);
    detalhes.push({
      rotulo: "Proteção · produto variável requer revisão",
      pontos: 0,
    });
  }

  // Sem EAN exato, marca ou peso diferente (ex.: Mosmann 750g contra
  // Isabela 400g) não pode aparecer como boa confiança na revisão só porque o
  // tipo do produto bate. A identidade já impede a aprovação automática; o
  // teto deixa a nota coerente com ela e joga o candidato para o fim da lista.
  if (!candidato.eanExato) {
    if (identidade.conflitos.some((dimensao) => DIMENSOES_QUE_LIMITAM.includes(dimensao))) {
      total = Math.min(total, TETO_SEM_IDENTIDADE);
      detalhes.push({ rotulo: ROTULO_PROTECAO_MARCA_OU_MEDIDA, pontos: 0 });
    } else if (marcaConhecidaAusente(candidato, opcoesIdentidade, identidade)) {
      total = Math.min(total, TETO_SEM_IDENTIDADE);
      detalhes.push({ rotulo: ROTULO_PROTECAO_MARCA_AUSENTE, pontos: 0 });
    }
  }

  detalhes.push({
    rotulo: `Identidade · ${identidade.estado.toLowerCase()}`,
    pontos: 0,
  });
  for (const conflito of identidade.conflitos) {
    detalhes.push({ rotulo: `${ROTULO_CONFLITO_IDENTIDADE} ${conflito}`, pontos: 0 });
  }

  const motivos = avaliarQuarentena(candidato, opcoesIdentidade, identidade, baixaCorrespondencia);
  if (motivos.length) {
    detalhes.push({ rotulo: ROTULO_QUARENTENA, pontos: 0 });
    for (const motivo of motivos)
      detalhes.push({ rotulo: `${PREFIXO_MOTIVO_QUARENTENA}${motivo}`, pontos: 0 });
  }

  return {
    ...candidato,
    score: total,
    identidade,
    scoreDetails: detalhes.filter(
      (item) =>
        item.pontos !== 0 ||
        item.rotulo.startsWith("Proteção") ||
        item.rotulo.startsWith("Identidade") ||
        item.rotulo.startsWith(ROTULO_QUARENTENA),
    ),
  };
}

type DetalheScore = CandidatoImagemServidor["scoreDetails"][number];

/** Itens válidos do score_details salvo no banco (JSON livre). */
function lerDetalhes(scoreDetails: unknown): DetalheScore[] {
  if (!Array.isArray(scoreDetails)) return [];
  return scoreDetails.filter(
    (item: unknown): item is DetalheScore =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as { rotulo?: unknown }).rotulo === "string",
  );
}

/** O candidato foi descartado automaticamente e ninguém o restaurou. */
export function emQuarentena(scoreDetails: unknown): boolean {
  return lerDetalhes(scoreDetails).some(({ rotulo }) => rotulo === ROTULO_QUARENTENA);
}

/** A pessoa já devolveu este candidato à revisão. */
export function restauradoDaQuarentena(scoreDetails: unknown): boolean {
  return lerDetalhes(scoreDetails).some(({ rotulo }) => rotulo === ROTULO_QUARENTENA_RESTAURADA);
}

/** Por que o candidato foi descartado, para mostrar na tela. */
export function motivosQuarentena(scoreDetails: unknown): string[] {
  return lerDetalhes(scoreDetails)
    .map(({ rotulo }) => rotulo)
    .filter(
      (rotulo) =>
        rotulo.startsWith(PREFIXO_MOTIVO_QUARENTENA) && rotulo !== ROTULO_QUARENTENA_RESTAURADA,
    )
    .map((rotulo) => rotulo.slice(PREFIXO_MOTIVO_QUARENTENA.length));
}

/** score_details de um candidato devolvido à revisão: mantém os motivos, sem a marca. */
export function restaurarDaQuarentena(scoreDetails: unknown): DetalheScore[] {
  return [
    ...lerDetalhes(scoreDetails).filter(
      ({ rotulo }) => rotulo !== ROTULO_QUARENTENA && rotulo !== ROTULO_QUARENTENA_RESTAURADA,
    ),
    { rotulo: ROTULO_QUARENTENA_RESTAURADA, pontos: 0 },
  ];
}

/** Avisos de identidade para a revisão, lidos do score_details salvo. */
export function avisosIdentidade(scoreDetails: unknown): string[] {
  const rotulos = new Set(lerDetalhes(scoreDetails).map(({ rotulo }) => rotulo));
  const avisos: string[] = [];
  if (rotulos.has(`${ROTULO_CONFLITO_IDENTIDADE} marca`)) avisos.push("Marca diferente");
  if (rotulos.has(`${ROTULO_CONFLITO_IDENTIDADE} medida`)) avisos.push("Peso/volume diferente");
  if (rotulos.has(ROTULO_PROTECAO_MARCA_AUSENTE)) avisos.push("Sem a marca do produto");
  return avisos;
}
