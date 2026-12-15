/**
 * Conferência do preço de reativação.
 *
 * O preço que volta depois da sexta/sábado é o preço Clube (PRECO
 * PROMOCIONAL) da campanha achada, nunca o preço da sexta: o relâmpago acabou
 * e a campanha continua. Por isso nenhum valor é completado com outro: preço
 * que falta ou não passa na conferência vira "Preço inválido", com o motivo,
 * para corrigir na planilha da campanha.
 */
import { gramasDaFracaoDePreco } from "@/modules/ofertas/regras-oferta";
import { formatarPreco } from "@/modules/ofertas/precos";
import { FRACAO_MINIMA_CLUBE } from "@/modules/ofertas/verificar-leitura";
import type { PrecoReativacao, ProblemaPreco, RegistroCampanha } from "./tipos";

const MOTIVOS: Record<ProblemaPreco, string> = {
  sem_preco_clube: "Campanha sem preço Clube (PRECO PROMOCIONAL) legível",
  sem_preco_normal: "Campanha sem preço normal (PRECO NORMAL) legível",
  clube_nao_menor_que_normal: "Preço Clube igual ou maior que o preço normal na campanha",
  clube_abaixo_do_minimo: `Preço Clube abaixo de ${Math.round(FRACAO_MINIMA_CLUBE * 100)}% do preço normal na campanha`,
  // O Clube recebe preço por Kg; converter "a cada 100G" depende do catálogo
  // (aba Ofertas). Aqui a linha vai para revisão em vez de exportar a fração.
  preco_por_fracao: 'Preço "a cada ...G" na campanha: confira o preço por Kg antes de reativar',
};

function precoLegivel(valor: number | null): valor is number {
  return valor != null && Number.isFinite(valor) && valor > 0;
}

/**
 * Confere o preço do registro escolhido. `precoSexta` (preço Clube relâmpago)
 * só gera aviso: a campanha costuma ser mais cara que a sexta; mais barata é
 * possível, mas merece um olhar.
 */
export function resolverPrecoReativacao(
  registro: RegistroCampanha,
  precoSexta: number | null,
): PrecoReativacao {
  const problemas: ProblemaPreco[] = [];
  const { precoNormal, precoClube } = registro;
  if (!precoLegivel(precoClube)) problemas.push("sem_preco_clube");
  if (!precoLegivel(precoNormal)) problemas.push("sem_preco_normal");
  if (precoLegivel(precoClube) && precoLegivel(precoNormal)) {
    if (precoClube >= precoNormal) problemas.push("clube_nao_menor_que_normal");
    else if (precoClube < precoNormal * FRACAO_MINIMA_CLUBE)
      problemas.push("clube_abaixo_do_minimo");
  }
  if (gramasDaFracaoDePreco(registro.descricao)) problemas.push("preco_por_fracao");
  if (problemas.length || !precoLegivel(precoClube) || !precoLegivel(precoNormal))
    return { valido: false, problemas, motivos: problemas.map((problema) => MOTIVOS[problema]) };

  const avisos: string[] = [];
  if (precoLegivel(precoSexta) && precoClube < precoSexta)
    avisos.push(
      `Preço Clube da campanha (${formatarPreco(precoClube)}) menor que o da sexta (${formatarPreco(precoSexta)})`,
    );
  return { valido: true, precoNormal, precoClube, avisos };
}
