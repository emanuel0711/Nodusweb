/**
 * Saídas da aba Reativação: o arquivo do Clube (só linhas prontas) e o
 * relatório de conferência (todas as linhas, com status e motivo).
 *
 * O arquivo do Clube sai pelo mesmo gerador da aba Ofertas
 * (`gerarPlanilhaDoClube`), com o nome, códigos, imagem e unidade do item da
 * sexta e o preço normal, preço Clube e limite da campanha: depois da sexta é
 * a campanha que continua valendo.
 */
import * as XLSX from "xlsx";
import { ofertaParaExportar, nomeExibido } from "@/modules/ofertas/processar-ofertas";
import { aplicarRegras } from "@/modules/ofertas/regras-oferta";
import type { OfertaParaExportar } from "@/modules/planilhas/planilha";
import { erroPeriodoClube, partesDataHora } from "@/shared/data-hora";
import type { LinhaReativacao, StatusReativacao } from "./tipos";

export const ROTULOS_STATUS: Record<StatusReativacao, string> = {
  pronto: "Pronto",
  ambiguo: "Ambíguo",
  preco_invalido: "Preço inválido",
  sem_codigo: "Sem código",
  so_sexta: "Só sexta",
};

/** Linha que vai para o arquivo do Clube: só "Pronto" (achado ou escolhido). */
export function linhaExportavel(linha: LinhaReativacao): boolean {
  return linha.status === "pronto" && linha.registro !== null && linha.preco?.valido === true;
}

/**
 * Limite da campanha convertido pela mesma regra da aba Ofertas
 * (`aplicarRegras`): "10 FARDOS" vira unidades pelo fardo que o item da sexta
 * já resolveu (incluindo a escolha manual de fardo), e Kg continua Kg.
 */
export function limiteDaCampanha(linha: LinhaReativacao): number | null {
  const { item, registro } = linha;
  if (!registro) return null;
  return aplicarRegras(
    item.nome,
    registro.limiteBruto,
    item.codigoInterno,
    item.ean,
    item.porQuilo ? "KG" : "UN",
    item.fardo?.unidadesPorFardo,
  ).limite;
}

export function linhaParaExportar(linha: LinhaReativacao): OfertaParaExportar {
  if (!linhaExportavel(linha) || !linha.preco?.valido)
    throw new Error(`"${linha.item.nome}" não está pronto para exportar.`);
  return ofertaParaExportar({
    ...linha.item,
    preco: linha.preco.precoNormal,
    precoClube: linha.preco.precoClube,
    limite: limiteDaCampanha(linha),
  });
}

export interface CamposExportacaoReativacao {
  carrossel: string;
  ativarEm: string;
  inativarEm: string;
}

/** Primeiro motivo que impede gerar o arquivo do Clube, ou `null`. */
export function motivoBloqueioReativacao(
  linhas: readonly LinhaReativacao[],
  campos: CamposExportacaoReativacao,
): string | null {
  const exportaveis = linhas.filter(linhaExportavel);
  if (!exportaveis.length) return "Nenhum item pronto para reativar.";
  if (!campos.carrossel.trim() || !campos.ativarEm || !campos.inativarEm)
    return "Preencha Carrossel, Ativação automática e Inativar em.";
  if (!partesDataHora(campos.ativarEm))
    return "Data da Ativação automática inválida. Use DD/MM/AAAA e HH:mm (24 h).";
  if (!partesDataHora(campos.inativarEm))
    return "Data de Inativar em inválida. Use DD/MM/AAAA e HH:mm (24 h).";
  const periodo = erroPeriodoClube(campos.ativarEm, campos.inativarEm);
  if (periodo) return periodo;
  const custoAcima = exportaveis.filter((linha) => linha.custoAcima).length;
  if (custoAcima)
    return `${custoAcima} item(ns) com custo acima do preço Clube da campanha. Confira cada um antes de exportar.`;
  return null;
}

/** Quantas linhas ficam fora do arquivo do Clube, por status (para a confirmação). */
export function resumoForaDaExportacao(
  linhas: readonly LinhaReativacao[],
): Partial<Record<StatusReativacao, number>> {
  const fora: Partial<Record<StatusReativacao, number>> = {};
  for (const linha of linhas)
    if (!linhaExportavel(linha)) fora[linha.status] = (fora[linha.status] ?? 0) + 1;
  return fora;
}

export const COLUNAS_RELATORIO = [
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
export function linhasDoRelatorio(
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
