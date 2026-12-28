import { getRequest } from "@tanstack/react-start/server";
import { analisarImagem } from "./analise-imagem";
import { requisitarExterno } from "./requisicao-externa";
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
  categoria: z.string().max(120).nullable().optional(),
  observabilidadeId: z.string().max(80).optional(),
});

const TIMEOUT_MS = 7_000;
const MAX_BYTES_IMAGEM = 6 * 1024 * 1024;
const MAX_BYTES_HTML = 1024 * 1024;
const MAX_BRUTOS = 12;
const MAX_VALIDOS = 5;
const CONCORRENCIA_ANALISE = 3;

const UNIDADES =
  /\b(?:kg|quilo|quilos|un|und|unidade|unidades|pct|pacote|cx|caixa|bandeja|bdj)\b/gi;
const MEDIDAS = /\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litro|litros|un|und)\b/gi;
const CODIGO_INTERNO = /\b\d{3,6}\b/g;
const TERMOS_FRACOS = new Set([
  "carne",
  "frango",
  "cong",
  "congelado",
  "congelada",
  "resf",
  "resfriado",
  "resfriada",
  "temp",
  "temperado",
  "temperada",
]);

type FonteFabricante = {
  marca: string;
  aliases: string[];
  baseUrl: string;
  paginas: string[];
};

const FABRICANTES: FonteFabricante[] = [
  {
    marca: "AGROSUL",
    aliases: ["AGROSUL"],
    baseUrl: "https://www.agrosul.com.br",
    paginas: ["/produtos", "/"],
  },
  {
    marca: "AVE SERRA",
    aliases: ["AVE SERRA", "AVESERRA"],
    baseUrl: "https://aveserra.com.br",
    paginas: ["/produtos/", "/"],
  },
  { marca: "LAR", aliases: ["LAR"], baseUrl: "https://www.lar.ind.br", paginas: ["/produtos/"] },
  {
    marca: "AURORA",
    aliases: ["AURORA"],
    baseUrl: "https://www.auroraalimentos.com.br",
    paginas: ["/produtos/"],
  },
  {
    marca: "SEARA",
    aliases: ["SEARA"],
    baseUrl: "https://www.seara.com.br",
    paginas: ["/produtos/", "/categoria/aves/"],
  },
  {
    marca: "SADIA",
    aliases: ["SADIA"],
    baseUrl: "https://www.sadia.com.br",
    paginas: ["/produtos/", "/produtos/aves/linha-frango-facil/"],
  },
  {
    marca: "PERDIGAO",
    aliases: ["PERDIGAO", "PERDIGÃO"],
    baseUrl: "https://www.perdigao.com.br",
    paginas: ["/produtos/", "/produtos/frango/"],
  },
  {
    marca: "LANGUIRU",
    aliases: ["LANGUIRU"],
    baseUrl: "https://www.languiru.com.br",
    paginas: ["/", "/produtos/"],
  },
];

type CandidatoFabricante = { url: string; titulo: string; source: string };

function compactar(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}
function limparDescricao(descricao: string): string {
  return compactar(
    normalizarTexto(descricao)
      .replace(MEDIDAS, " ")
      .replace(UNIDADES, " ")
      .replace(CODIGO_INTERNO, " ")
      .replace(/\b(?:aprox|aproximadamente|emb|embalado|embalada)\b/gi, " "),
  );
}
function detectarFabricante(descricao: string): FonteFabricante | null {
  const alvo = ` ${normalizarTexto(descricao)} `;
  return (
    FABRICANTES.find((fabricante) =>
      fabricante.aliases.some((alias) => alvo.includes(` ${normalizarTexto(alias)} `)),
    ) ?? null
  );
}
function removerMarca(termo: string, fabricante: FonteFabricante): string {
  let resultado = ` ${termo} `;
  for (const alias of fabricante.aliases) {
    const normalizado = normalizarTexto(alias);
    resultado = resultado.replace(
      new RegExp(`\\b${normalizado.replace(/\s+/g, "\\s+")}\\b`, "gi"),
      " ",
    );
  }
  return compactar(resultado);
}
function palavrasRelevantes(texto: string): string[] {
  return normalizarTexto(texto)
    .split(/\s+/)
    .filter((palavra) => palavra.length >= 3)
    .filter((palavra) => !TERMOS_FRACOS.has(palavra));
}
function cobertura(termo: string, alvo: string): number {
  const termos = palavrasRelevantes(termo);
  if (!termos.length) return 0;
  const normalizado = normalizarTexto(alvo);
  return termos.filter((palavra) => normalizado.includes(palavra)).length / termos.length;
}
type EstadoBusca = { falhaTransitoria: boolean };
async function fetchComTimeout(
  url: string,
  estado: EstadoBusca,
  init?: RequestInit,
  medidor?: MedidorBuscaImagem,
  fonte?: string,
): Promise<Response | null> {
  const { resposta, transitoria } = await requisitarExterno(url, {
    timeoutMs: TIMEOUT_MS,
    maxBytes: MAX_BYTES_HTML,
    init: { ...init, signal: getRequest().signal },
    medidor,
    fonte,
  });
  if (transitoria) estado.falhaTransitoria = true;
  return resposta;
}
function atributo(tag: string, nome: string): string {
  const match = tag.match(new RegExp(`${nome}\\s*=\\s*["']([^"']+)["']`, "i"));
  return match?.[1]?.trim() ?? "";
}
function limparHtml(texto: string): string {
  return compactar(
    texto
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"'),
  );
}
function resolverUrl(valor: string, baseUrl: string): string | null {
  if (!valor || valor.startsWith("data:")) return null;
  try {
    return new URL(valor.replace(/&amp;/gi, "&"), baseUrl).toString();
  } catch {
    return null;
  }
}
export function extrairImagensHtml(
  html: string,
  paginaUrl: string,
  termo: string,
  source: string,
): CandidatoFabricante[] {
  const candidatos = new Map<string, CandidatoFabricante>();
  // Só a abertura fica na regex: procurar o ">" nela seria quadrático em páginas malformadas.
  const abertura = /<img\b/gi;
  for (let match = abertura.exec(html); match; match = abertura.exec(html)) {
    const indice = match.index;
    const fim = html.indexOf(">", indice);
    if (fim < 0) break;
    const tag = html.slice(indice, fim + 1);
    abertura.lastIndex = fim + 1;
    const src =
      atributo(tag, "src") ||
      atributo(tag, "data-src") ||
      atributo(tag, "data-lazy-src") ||
      atributo(tag, "data-original");
    const url = resolverUrl(src, paginaUrl);
    if (!url || candidatos.has(url)) continue;
    const alt = atributo(tag, "alt") || atributo(tag, "title");
    // A tag não entra inteira: as regex de limparHtml só são seguras em trechos curtos.
    const contexto = limparHtml(
      `${html.slice(Math.max(0, indice - 260), indice)}<img>${html.slice(fim + 1, fim + 261)}`,
    );
    const titulo = compactar(`${alt} ${contexto}`);
    if (cobertura(termo, titulo) < 0.5) continue;
    candidatos.set(url, { url, titulo: alt || contexto, source });
    if (candidatos.size >= MAX_BRUTOS) break;
  }
  return [...candidatos.values()];
}
export function extrairJsonLd(
  html: string,
  paginaUrl: string,
  termo: string,
  source: string,
): CandidatoFabricante[] {
  const candidatos: CandidatoFabricante[] = [];
  const abertura = /<script/gi;
  const fechamento = /<\/script>/gi;
  for (let match = abertura.exec(html); match; match = abertura.exec(html)) {
    const fimTag = html.indexOf(">", match.index);
    if (fimTag < 0) break;
    abertura.lastIndex = fimTag + 1;
    if (!/type=["']application\/ld\+json["']/i.test(html.slice(match.index, fimTag))) continue;
    fechamento.lastIndex = fimTag + 1;
    const fim = fechamento.exec(html);
    if (!fim) break;
    abertura.lastIndex = fechamento.lastIndex;
    const bruto = html.slice(fimTag + 1, fim.index).trim();
    if (!bruto) continue;
    try {
      const dados = JSON.parse(bruto) as unknown;
      const fila: unknown[] = [dados];
      // Itera sem shift(), que move a fila inteira a cada passo; itens incluídos também são visitados.
      for (const atual of fila) {
        if (Array.isArray(atual)) {
          fila.push(...atual);
          continue;
        }
        if (!atual || typeof atual !== "object") continue;
        const objeto = atual as Record<string, unknown>;
        const tipo = String(objeto["@type"] ?? "").toLowerCase();
        const nome = String(objeto["name"] ?? "");
        const imagemValor = objeto["image"];
        if (tipo.includes("product") && nome && cobertura(termo, nome) >= 0.5) {
          const imagens = Array.isArray(imagemValor) ? imagemValor : [imagemValor];
          for (const imagem of imagens) {
            const url = resolverUrl(String(imagem ?? ""), paginaUrl);
            if (url) candidatos.push({ url, titulo: nome, source });
          }
        }
        for (const valor of Object.values(objeto))
          if (valor && typeof valor === "object") fila.push(valor);
      }
    } catch {
      // Alguns sites publicam JSON-LD inválido; a extração por HTML ainda roda.
    }
  }
  return candidatos;
}
async function buscarNoFabricante(
  fabricante: FonteFabricante,
  termo: string,
  estado: EstadoBusca,
  medidor?: MedidorBuscaImagem,
): Promise<CandidatoFabricante[]> {
  const termoSemMarca = removerMarca(termo, fabricante) || termo;
  const paginas = [
    `${fabricante.baseUrl}/?s=${encodeURIComponent(termoSemMarca)}`,
    ...fabricante.paginas.map((pagina) => new URL(pagina, fabricante.baseUrl).toString()),
  ];
  const source = `oficial_${normalizarTexto(fabricante.marca).replace(/\s+/g, "_")}`;
  const unicos = new Map<string, CandidatoFabricante>();
  for (const paginaUrl of [...new Set(paginas)].slice(0, 3)) {
    const resposta = await fetchComTimeout(
      paginaUrl,
      estado,
      {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": "Mozilla/5.0 (compatible; NodusCatalogBot/1.0)",
          "Accept-Language": "pt-BR,pt;q=0.9",
        },
      },
      medidor,
      source,
    );
    if (!resposta?.ok) continue;
    const html = await resposta.text();
    const encontrados = [
      ...extrairJsonLd(html, paginaUrl, termoSemMarca, source),
      ...extrairImagensHtml(html, paginaUrl, termoSemMarca, source),
    ];
    for (const candidato of encontrados) {
      if (!unicos.has(candidato.url)) unicos.set(candidato.url, candidato);
      if (unicos.size >= MAX_BRUTOS) break;
    }
    if (unicos.size >= MAX_BRUTOS) break;
  }
  const candidatos = [...unicos.values()];
  medidor?.registrarCandidatos(source, candidatos.length);
  return candidatos;
}
async function analisarComConcorrencia(
  candidatos: CandidatoFabricante[],
  estado: EstadoBusca,
  medidor?: MedidorBuscaImagem,
): Promise<CandidatoImagemServidor[]> {
  const resultados: CandidatoImagemServidor[] = [];
  let indice = 0;
  async function trabalhador() {
    while (indice < candidatos.length && resultados.length < MAX_VALIDOS) {
      const candidato = candidatos[indice++]!;
      const resultado = await analisarImagem(candidato.url, {
        timeoutMs: TIMEOUT_MS,
        maxBytes: MAX_BYTES_IMAGEM,
        signal: getRequest().signal,
        medidor,
        fonte: candidato.source,
      });
      if (!resultado.analise) {
        if (resultado.transitoria) estado.falhaTransitoria = true;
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
export const buscarCandidatosFabricante = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((dados: unknown) => entrada.parse(dados))
  .handler(async ({ data }) => {
    const medidor = criarMedidorBuscaImagem({
      buscaId: data.observabilidadeId ?? criarIdObservabilidadeImagem(),
      etapa: "fabricante",
    });
    const fabricante = detectarFabricante(data.descricao);
    if (!fabricante) {
      const observabilidade = medidor.finalizar({
        chaveBusca: "descricao",
        candidatosFinais: 0,
        payloadCandidatosBytes: tamanhoJsonBytes([]),
      });
      return {
        fabricante: null as string | null,
        candidatos: [] as CandidatoImagemServidor[],
        falhaTransitoria: false,
        ...(observabilidade ? { observabilidade } : {}),
      };
    }
    const termo = limparDescricao(data.descricao);
    const estado: EstadoBusca = { falhaTransitoria: false };
    const brutos = await buscarNoFabricante(fabricante, termo, estado, medidor);
    const candidatos = await analisarComConcorrencia(brutos, estado, medidor);
    const observabilidade = medidor.finalizar({
      chaveBusca: "descricao",
      candidatosFinais: candidatos.length,
      fontesFinais: candidatos.map((candidato) => candidato.source),
      payloadCandidatosBytes: tamanhoJsonBytes(candidatos),
    });
    return {
      fabricante: fabricante.marca,
      candidatos,
      falhaTransitoria: estado.falhaTransitoria,
      ...(observabilidade ? { observabilidade } : {}),
    };
  });
