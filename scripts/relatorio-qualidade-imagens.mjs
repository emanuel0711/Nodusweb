import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const arquivo = resolve(process.argv[2] ?? "docs/avaliacoes/imagens/base-avaliacao-imagens.json");
const base = JSON.parse(await readFile(arquivo, "utf8"));
const itens = Array.isArray(base.items) ? base.items : [];
const rotulos = Object.fromEntries(base.allowedQualityLabels.map((rotulo) => [rotulo, 0]));
const categorias = new Set();
const fontes = new Map();
const duracoes = [];
const primeirasUteis = [];
const primeirasValidasInternas = [];
const cache = { nova: 0, cache: 0, compartilhada: 0 };
const fontesObservadas = new Map();
let buscasComResultado = 0;
let buscasComFallback = 0;
let etapasFallback = 0;
let payloadCandidatosBytes = 0;
let candidatosFinaisNaoSelecionados = 0;

for (const item of itens) {
  categorias.add(item.category);
  rotulos[item.qualityLabel] = (rotulos[item.qualityLabel] ?? 0) + 1;
  if (item.metrics && Number.isFinite(item.metrics.totalMs)) duracoes.push(item.metrics.totalMs);
  if (item.metrics?.firstUsefulMs != null) primeirasUteis.push(item.metrics.firstUsefulMs);
  if (item.metrics?.cacheOrigin) cache[item.metrics.cacheOrigin] += 1;
  if ((item.candidates ?? []).length) buscasComResultado += 1;
  candidatosFinaisNaoSelecionados += Math.max(
    0,
    (item.candidates ?? []).length - (item.selectedCandidate ? 1 : 0),
  );
  if ((item.metrics?.fallbackStages ?? 0) > 0) buscasComFallback += 1;
  etapasFallback += item.metrics?.fallbackStages ?? 0;
  const resumos = item.observability
    ? [item.observability.pipeline, ...item.observability.etapas]
    : [];
  payloadCandidatosBytes += item.observability?.pipeline?.payloadCandidatosBytes ?? 0;
  if (item.observability?.pipeline) {
    const inicioPipeline = Date.parse(item.observability.pipeline.iniciadoEm);
    const temposInternos = item.observability.etapas.flatMap((etapa) => {
      if (etapa.primeiroValidoMs == null) return [];
      return [Date.parse(etapa.iniciadoEm) - inicioPipeline + etapa.primeiroValidoMs];
    });
    if (temposInternos.length) primeirasValidasInternas.push(Math.min(...temposInternos));
  }
  for (const resumo of resumos) {
    for (const fonte of resumo.fontes ?? []) {
      const atual = fontesObservadas.get(fonte.fonte) ?? {
        requisicoes: 0,
        duracaoRequisicoesMs: 0,
        bytesRecebidos: 0,
        candidatos: 0,
        validos: 0,
        rejeitados: 0,
        candidatosFinais: 0,
        timeouts: 0,
        cancelamentos: 0,
        erros: 0,
      };
      for (const chave of Object.keys(atual)) atual[chave] += fonte[chave] ?? 0;
      fontesObservadas.set(fonte.fonte, atual);
    }
  }
  for (const candidato of item.candidates ?? []) {
    fontes.set(candidato.source, (fontes.get(candidato.source) ?? 0) + 1);
  }
}

const ordenadas = [...duracoes].sort((a, b) => a - b);
const media = duracoes.length
  ? Math.round(duracoes.reduce((soma, valor) => soma + valor, 0) / duracoes.length)
  : null;
const mediana = ordenadas.length ? ordenadas[Math.ceil(ordenadas.length / 2) - 1] : null;
const p95 = ordenadas.length >= 20 ? ordenadas[Math.ceil(ordenadas.length * 0.95) - 1] : null;
const uteisOrdenadas = [...primeirasUteis].sort((a, b) => a - b);
const medianaPrimeiraUtil = uteisOrdenadas.length
  ? uteisOrdenadas[Math.ceil(uteisOrdenadas.length / 2) - 1]
  : null;
const internasOrdenadas = [...primeirasValidasInternas].sort((a, b) => a - b);
const medianaPrimeiraValidaInterna = internasOrdenadas.length
  ? internasOrdenadas[Math.ceil(internasOrdenadas.length / 2) - 1]
  : null;
const fontesDetalhadas = Object.fromEntries(
  [...fontesObservadas]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fonte, valores]) => [
      fonte,
      {
        ...valores,
        latenciaMediaRequisicaoMs: valores.requisicoes
          ? Math.round(valores.duracaoRequisicoesMs / valores.requisicoes)
          : null,
      },
    ]),
);
const bytesRecebidosRede = [...fontesObservadas.values()].reduce(
  (total, fonte) => total + fonte.bytesRecebidos,
  0,
);

console.log(
  JSON.stringify(
    {
      arquivo,
      totalItens: itens.length,
      categorias: categorias.size,
      rotulos,
      buscasMedidas: duracoes.length,
      latencia: {
        mediaTotalMs: media,
        medianaTotalMs: mediana,
        p95TotalMs: p95,
        buscasComPrimeiraUtil: primeirasUteis.length,
        medianaPrimeiraUtilMs: medianaPrimeiraUtil,
        buscasComPrimeiraValidaInterna: primeirasValidasInternas.length,
        medianaPrimeiraValidaInternaDesdeInicioMs: medianaPrimeiraValidaInterna,
      },
      cobertura: { buscasComResultado, buscasSemResultado: itens.length - buscasComResultado },
      cache,
      cacheProbe: base.collection?.cacheProbe ?? null,
      fallback: { buscasComFallback, etapasFallback },
      payloadCandidatosBytes,
      bytesRecebidosRede,
      candidatosFinaisNaoSelecionados,
      candidatosPorFonte: Object.fromEntries([...fontes].sort(([a], [b]) => a.localeCompare(b))),
      fontes: fontesDetalhadas,
      taxaQualidadeVerificada: null,
      limitacoes: [
        ...(rotulos.UNVERIFIED ? ["Existem itens sem validação humana."] : []),
        ...(duracoes.length < 20 ? ["Amostra insuficiente para calcular p95."] : []),
        "A coleta não inclui perfil de renderização do navegador.",
        "A autenticação do diagnóstico foi isolada; as fontes e o processamento de imagens foram reais.",
      ],
    },
    null,
    2,
  ),
);
