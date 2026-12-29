/**
 * Relatório de conferência da Reativação (todas as linhas, com status e motivo).
 *
 * Importa o `xlsx`: a tela só carrega este arquivo ao baixar o relatório
 * (`carregarSobDemanda`), nunca por import estático.
 */
import * as XLSX from "xlsx";
import { nomeExibido } from "@/modules/ofertas/processar-ofertas";
import { ROTULOS_STATUS } from "./exportar-reativacao";
import type { LinhaReativacao } from "./tipos";

const COLUNAS_RELATORIO = [
  "Status",
  "Item da sexta",
  "Preço Clube sexta",
  "Correspondência",
  "Item da campanha",
  "Arquivo da campanha",
  "Preço normal campanha",
  "Preço Clube campanha",
  "Limite campanha",
  "Tratado",
  "Motivos",
  "Avisos",
] as const;

/** Uma linha por item da sexta, com tudo o que decidiu o status. */
function linhasDoRelatorio(
  linhas: readonly LinhaReativacao[],
): Record<(typeof COLUNAS_RELATORIO)[number], string | number>[] {
  return linhas.map((linha) => ({
    Status: ROTULOS_STATUS[linha.status],
    "Item da sexta": nomeExibido(linha.item),
    "Preço Clube sexta": linha.item.precoClube ?? "",
    Correspondência: linha.correspondencia ?? "",
    "Item da campanha": linha.registro?.descricao.trim() ?? "",
    "Arquivo da campanha": linha.registro?.nomeArquivo ?? "",
    "Preço normal campanha": linha.registro?.precoNormal ?? "",
    "Preço Clube campanha": linha.registro?.precoClube ?? "",
    "Limite campanha": linha.registro?.limiteBruto ?? "",
    Tratado: linha.tratado ? "Sim" : "",
    Motivos: linha.motivos.join(" | "),
    Avisos: linha.avisos.join(" | "),
  }));
}

export function gerarRelatorioReativacao(linhas: readonly LinhaReativacao[]): ArrayBuffer {
  const aba = XLSX.utils.json_to_sheet(linhasDoRelatorio(linhas), {
    header: [...COLUNAS_RELATORIO],
  });
  aba["!freeze"] = { xSplit: 0, ySplit: 1 };
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, aba, "Reativação");
  return XLSX.write(livro, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
}
