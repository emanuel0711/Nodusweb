/**
 * Regras da exportação da aba Reativação: quais linhas vão para o arquivo do
 * Clube (só as prontas), com que valores, e o que bloqueia a exportação.
 *
 * O arquivo do Clube sai pelo mesmo gerador da aba Ofertas
 * (`gerarPlanilhaDoClube`), com o nome, códigos, imagem e unidade do item da
 * sexta e o preço normal, preço Clube e limite da campanha: depois da sexta é
 * a campanha que continua valendo.
 */
import { ofertaParaExportar } from "@/modules/ofertas/processar-ofertas";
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
