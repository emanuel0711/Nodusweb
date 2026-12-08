/** Leitura e geração das planilhas usadas pelo sistema. */
import * as XLSX from "xlsx";
import { normalizarTexto } from "@/shared/texto";

import type { LinhaPlanilha } from "./campos";
export {
  valorDaColuna,
  valorDoCampo,
  categoriaPeloNomeDoArquivo,
  type LinhaPlanilha,
} from "./campos";

function decodificarCsv(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes).replace(/^\uFEFF/, "");
  }
}

function descobrirSeparador(texto: string): string {
  const linhas = texto
    .split(/\r?\n/)
    .filter((linha) => linha.trim())
    .slice(0, 10);
  const contar = (s: string) => linhas.reduce((n, linha) => n + linha.split(s).length - 1, 0);
  return (
    [";", "\t", ","]
      .map((separador) => ({ separador, total: contar(separador) }))
      .sort((a, b) => b.total - a.total)[0]?.separador || ";"
  );
}

const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";

function acharLinhaDoCabecalho(matriz: unknown[][]): number {
  for (let i = 0; i < Math.min(matriz.length, 25); i++) {
    const nomes = (matriz[i] ?? []).map((c) => normalizarTexto(String(c ?? "")));
    if (nomes.some((n) => /^(produto|nome|nome do produto|descricao|mercadoria)$/.test(n)))
      return i;
  }
  for (let i = 0; i < Math.min(matriz.length, 25); i++) {
    const linha = matriz[i] ?? [];
    const preenchidas = linha.filter(temTexto);
    if (preenchidas.length >= 2 && preenchidas.some((c) => /[a-zA-ZÀ-ÿ]/.test(String(c)))) return i;
  }
  return 0;
}

/** Lê CSV/XLSX e ignora a coluna A do CSV, conforme a regra do projeto. */
export async function lerPlanilha(
  arquivo: File,
  opcoes: { preservarColunaA?: boolean } = {},
): Promise<LinhaPlanilha[]> {
  const buffer = await arquivo.arrayBuffer();
  const ehCsv = /\.csv$/i.test(arquivo.name);
  const textoCsv = ehCsv ? decodificarCsv(buffer) : "";
  const workbook = ehCsv
    ? XLSX.read(textoCsv, { type: "string", raw: true, FS: descobrirSeparador(textoCsv) })
    : XLSX.read(buffer, { type: "array" });
  const nomeAba = workbook.SheetNames[0];
  if (!nomeAba || !workbook.Sheets[nomeAba]) return [];

  const matriz = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[nomeAba], {
    header: 1,
    defval: "",
    raw: true,
    blankrows: false,
  });
  if (!matriz.length) return [];
  const cabecalho = acharLinhaDoCabecalho(matriz);
  const usados = new Set<string>();
  const colunas = (matriz[cabecalho] ?? []).map((celula, indice) => {
    let nome = String(celula ?? "").trim() || `Coluna ${indice + 1}`;
    while (usados.has(nome)) nome = `${nome} (${indice + 1})`;
    usados.add(nome);
    return nome;
  });

  const indicesAtivos = colunas
    .map((_, indice) => indice)
    .filter((indice) => !(ehCsv && !opcoes.preservarColunaA && indice === 0));
  return matriz
    .slice(cabecalho + 1)
    .filter((linha) => linha.some(temTexto))
    .map((linha) => {
      const registro: LinhaPlanilha = {};
      indicesAtivos.forEach((indice) => {
        // defineProperty, e não atribuição: um cabeçalho como "__proto__" ou
        // "constructor" vindo da planilha vira coluna comum, sem trocar o
        // protótipo do registro nem sumir silenciosamente.
        Object.defineProperty(registro, colunas[indice]!, {
          value: linha[indice] ?? "",
          enumerable: true,
          writable: true,
          configurable: true,
        });
      });
      Object.defineProperty(registro, "__valoresAtivos", {
        value: indicesAtivos.map((indice) => linha[indice] ?? ""),
        enumerable: false,
      });
      return registro;
    });
}

export interface OfertaParaExportar {
  name: string;
  price: number | null;
  promotionalPrice: number | null;
  limit: number | null;
  imageUrl: string;
  code: string;
  codeType: "Interno" | "EAN";
  unidade: "Kg" | "Unidade";
}
export interface OpcoesExportacaoClube {
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

/** Gera uma URL quadrada com contain para o app não cortar o produto. */
export function imagemQuadrada(url: string): string {
  const valor = String(url ?? "").trim();
  return valor
    ? `https://wsrv.nl/?url=${encodeURIComponent(valor)}&w=500&h=500&fit=contain&bg=white&output=webp`
    : "";
}

/**
 * Coluna P ("Sobrescrever lojas") vai sempre como "SIM", em todas as linhas,
 * por decisão do emanuel (2026-12-08). Antes era "Não".
 */
export const SOBRESCREVER_LOJAS_CLUBE = "SIM";

export const COLUNAS_DO_CLUBE = [
  "Nome",
  "Carrossel",
  "Check-In",
  "Preço",
  "Preço promocional",
  "Limite por cliente",
  "Dias para Resgate após ativação",
  "Unidade",
  "Não exigir ativação no App",
  "Ativar em",
  "Inativar em",
  "URL da imagem",
  "Tipo do código",
  "Códigos dos produtos",
  "Tipo Promocional",
  "Sobrescrever lojas",
  "Lojas",
];

function normalizarCodigosParaExportacao(codigos: string): string {
  return String(codigos ?? "")
    .split(/[;,|\n]+/)
    .map((codigo) => codigo.trim())
    .filter(Boolean)
    .join(";");
}
function carrosselParaExportacao(valor: string): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
function formatarMoedaPlanilha(celula: XLSX.CellObject | undefined) {
  if (celula) celula.z = '"R$"\\ #,##0.00';
}

/** Exporta exatamente o formato esperado pelo Clube. */
export function gerarPlanilhaDoClube(
  ofertas: OfertaParaExportar[],
  opcoes: OpcoesExportacaoClube,
): ArrayBuffer {
  const dados = ofertas.map((oferta) => ({
    Nome: oferta.name,
    Carrossel: carrosselParaExportacao(opcoes.carrossel),
    "Check-In": "Não",
    Preço: oferta.price ?? 0,
    "Preço promocional": oferta.promotionalPrice ?? 0,
    "Limite por cliente": oferta.limit ?? 0,
    "Dias para Resgate após ativação": 1,
    Unidade: oferta.unidade === "Kg" ? "Quilograma" : "Unidade",
    "Não exigir ativação no App": "Ativação automática",
    "Ativar em": opcoes.ativarEm,
    "Inativar em": opcoes.inativarEm,
    "URL da imagem": imagemQuadrada(oferta.imageUrl),
    "Tipo do código": oferta.codeType,
    "Códigos dos produtos": normalizarCodigosParaExportacao(oferta.code),
    "Tipo Promocional": "De / por",
    "Sobrescrever lojas": SOBRESCREVER_LOJAS_CLUBE,
    Lojas: "",
  }));
  const aba = XLSX.utils.json_to_sheet(dados, { header: COLUNAS_DO_CLUBE });
  aba["!freeze"] = { xSplit: 0, ySplit: 1 };
  aba["!autofilter"] = { ref: `A1:Q${Math.max(1, dados.length + 1)}` };
  aba["!cols"] = COLUNAS_DO_CLUBE.map((c) => ({ wch: Math.min(38, Math.max(14, c.length + 2)) }));
  for (let linha = 2; linha <= dados.length + 1; linha++) {
    formatarMoedaPlanilha(aba[`D${linha}`]);
    formatarMoedaPlanilha(aba[`E${linha}`]);
  }
  const arquivo = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(arquivo, aba, "Descontos");
  const conteudo = XLSX.write(arquivo, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return conteudo;
}

export function exportarModeloDoClube(
  ofertas: OfertaParaExportar[],
  opcoes: OpcoesExportacaoClube,
  nomeArquivo = "modelo para o clube.xlsx",
): string {
  const conteudo = gerarPlanilhaDoClube(ofertas, opcoes);
  const url = URL.createObjectURL(
    new Blob([conteudo], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return nomeArquivo;
}
