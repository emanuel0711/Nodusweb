import { readFile, writeFile } from "node:fs/promises";

const [arquivoAtual, arquivoExperimental, destino] = process.argv.slice(2);
if (!arquivoAtual || !arquivoExperimental) {
  throw new Error("Informe os arquivos atual e experimental.");
}

const ler = async (arquivo) => JSON.parse(await readFile(arquivo, "utf8"));
const [atual, experimental] = await Promise.all([ler(arquivoAtual), ler(arquivoExperimental)]);

function mediana(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

function percentilNoventaCinco(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  return ordenados[Math.ceil(ordenados.length * 0.95) - 1];
}

function resumir(coleta) {
  const pipelines = coleta.itens.map((item) => item.observabilidade?.pipeline).filter(Boolean);
  const etapas = coleta.itens.flatMap((item) => item.observabilidade?.etapas ?? []);
  const bases = etapas.filter((etapa) => etapa.etapa === "base");
  const varejistas = etapas.filter((etapa) => etapa.etapa === "varejistas");
  const eanPictures = bases.flatMap((etapa) =>
    etapa.fontes.filter((fonte) => fonte.fonte === "ean_pictures"),
  );
  const primeirosValidos = bases
    .map((etapa) => etapa.primeiroValidoMs)
    .filter((valor) => valor != null);
  const primeirosUteis = pipelines
    .map((etapa) => etapa.primeiroExibivelMs)
    .filter((valor) => valor != null);
  const fontesFinais = {};
  for (const item of coleta.itens) {
    for (const candidato of item.candidatos) {
      fontesFinais[candidato.source] = (fontesFinais[candidato.source] ?? 0) + 1;
    }
  }

  const zaffari = {
    buscasComRateLimit: 0,
    respostasRateLimit: 0,
    requisicoesAposPrimeiroRateLimit: 0,
    latenciaAposPrimeiroRateLimitMs: 0,
    validosAposPrimeiroRateLimit: 0,
  };
  for (const etapa of varejistas) {
    const fonte = etapa.fontes.find((item) => item.fonte === "zaffari");
    if (!fonte) continue;
    const respostas = etapa.requisicoes.filter(
      (requisicao) => requisicao.fonte === "zaffari" && requisicao.statusHttp === 429,
    );
    zaffari.respostasRateLimit += respostas.length;
    if (!respostas.length) continue;
    zaffari.buscasComRateLimit += 1;
    const primeira = respostas[0];
    const fimPrimeira = primeira.inicioMs + primeira.duracaoMs;
    zaffari.requisicoesAposPrimeiroRateLimit +=
      fonte.requisicoesAposRateLimit ??
      etapa.requisicoes.filter(
        (requisicao) => requisicao.fonte === "zaffari" && requisicao.inicioMs >= fimPrimeira,
      ).length;
    zaffari.latenciaAposPrimeiroRateLimitMs +=
      fonte.latenciaAposPrimeiroRateLimitMs ?? Math.max(0, etapa.duracaoTotalMs - fimPrimeira);
    zaffari.validosAposPrimeiroRateLimit += fonte.validosAposRateLimit ?? 0;
  }

  const latencias = coleta.itens.map((item) => item.duracaoObservadaMs);
  return {
    itens: coleta.itens.length,
    medianaLatenciaTotalMs: mediana(latencias),
    p95LatenciaTotalMs: percentilNoventaCinco(latencias),
    medianaPrimeiroValidoTecnicoMs: mediana(primeirosValidos),
    medianaPrimeiroUtilPipelineMs: mediana(primeirosUteis),
    itensComResultado: coleta.itens.filter((item) => item.candidatos.length).length,
    candidatosFinais: coleta.itens.reduce((total, item) => total + item.candidatos.length, 0),
    aprovacoesTecnicas: coleta.itens.filter((item) => (item.candidatos[0]?.score ?? 0) >= 50)
      .length,
    estagiosFallback: pipelines.reduce((total, etapa) => total + etapa.estagiosFallback, 0),
    fontesFinais,
    eanPictures: {
      requisicoes: eanPictures.reduce((total, fonte) => total + fonte.requisicoes, 0),
      timeouts: eanPictures.reduce((total, fonte) => total + fonte.timeouts, 0),
      candidatosValidos: eanPictures.reduce((total, fonte) => total + fonte.validos, 0),
      contribuicoesFinais: eanPictures.reduce((total, fonte) => total + fonte.candidatosFinais, 0),
    },
    zaffari,
  };
}

function assinatura(candidatos) {
  return candidatos.map(({ url, source, score }) => ({ url, source, score }));
}

const diferencas = atual.itens.flatMap((itemAtual) => {
  const itemExperimental = experimental.itens.find((item) => item.id === itemAtual.id);
  if (!itemExperimental) return [{ id: itemAtual.id, motivo: "ausente_no_experimento" }];
  const candidatosAtuais = assinatura(itemAtual.candidatos);
  const candidatosExperimentais = assinatura(itemExperimental.candidatos);
  if (JSON.stringify(candidatosAtuais) === JSON.stringify(candidatosExperimentais)) return [];
  return [
    {
      id: itemAtual.id,
      atual: candidatosAtuais,
      experimental: candidatosExperimentais,
      rotuloHumano: itemAtual.qualityLabel,
    },
  ];
});

const relatorio = {
  geradoEm: new Date().toISOString(),
  observacao:
    "Execuções sequenciais na mesma máquina e rede. Variações externas das fontes podem afetar latências e candidatos dinâmicos.",
  atual: resumir(atual),
  experimental: resumir(experimental),
  diferencasCandidatos: diferencas,
};

const texto = `${JSON.stringify(relatorio, null, 2)}\n`;
if (destino) await writeFile(destino, texto);
process.stdout.write(texto);
