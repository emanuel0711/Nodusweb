/**
 * Leitura da planilha de sexta/sábado enviada direto na aba Reativação.
 *
 * Faz o mesmo caminho da importação da aba Ofertas, sem nada próprio:
 * `lerMatrizPlanilha` -> detecção de layout (com os layouts lembrados) ->
 * títulos de seção -> cruzamento com o catálogo (`processarLinhasOfertas*`).
 * Assim o item da sexta chega aqui com os mesmos códigos, fardo, unidade e
 * custo que teria na aba Ofertas, e as regras de matching continuam num
 * lugar só.
 *
 * Diferença deliberada: esta aba não tem a revisão de códigos de Ofertas.
 * Código escolhido com dúvida fica "Sem código" até ser confirmado na linha
 * (`codigoComDuvida`), em vez de ir para o Clube sem ninguém conferir.
 */
import type { Produto } from "@/modules/catalogo/catalogo";
import { aplicarEscolhaManual } from "@/modules/ofertas/decisoes-manuais";
import {
  cruzarLinhaComAgrupamento,
  cruzarOferta,
  garantirIds,
  mudancaComRevisao,
  processarLinhasOfertasEmLotes,
  type Oferta,
} from "@/modules/ofertas/processar-ofertas";
import type { LinhaPlanilha } from "@/modules/planilhas/campos";
import { carregarSobDemanda } from "@/modules/planilhas/carregar-sob-demanda";
import { separarCabecalhosDeSecao, type PerfilLayout } from "@/modules/planilhas/ingestao";
import {
  MOTIVO_LAYOUT_NAO_RECONHECIDO,
  MOTIVO_SEM_PRODUTOS,
  linhasDoLayout,
} from "./ler-campanhas";
import type { ItemOfertaSexta } from "./tipos";

export type LeituraSexta =
  | { tipo: "lida"; nomeArquivo: string; itens: ItemOfertaSexta[] }
  | { tipo: "nao_lida"; nomeArquivo: string; motivo: string };

/**
 * Tira os mapas derivados do catálogo (nome, imagem e decisão de cada código
 * candidato) e a linha bruta da planilha: podem ter centenas de entradas por
 * item, a Reativação não os usa e o estado vai para o `localStorage`. O custo
 * por código fica, porque a conferência de custo acima do Clube depende dele.
 */
function compactarItemSexta(oferta: Oferta & { id: string }): ItemOfertaSexta {
  const {
    decisoesPorCodigo: _decisoes,
    nomesPorCodigo: _nomes,
    imagemPorCodigo: _imagens,
    linhaOrigem: _linha,
    ...compacta
  } = oferta;
  return compacta;
}

/**
 * Refaz, para o modal de revisão de Ofertas, os mapas que `compactarItemSexta`
 * tira do estado salvo: códigos compatíveis com as decisões do cruzamento,
 * nomes, imagens e custos por código. Usa o mesmo cruzamento da importação
 * (linha agrupada pela linha original, as demais pelo nome do item), como a
 * aba Ofertas faz ao reabrir o rascunho. Códigos, nome, preços e revisões do
 * item não mudam; uma escolha manual de códigos continua marcada na lista.
 */
export function itemComMapasDoCatalogo(
  item: ItemOfertaSexta,
  catalogo: Produto[],
): ItemOfertaSexta {
  const linha = {
    PRODUTO: item.nomeOriginal ?? item.nome,
    OFERTA: item.preco,
    CLUBE: item.precoClube,
    LIMITE: item.limiteBruto,
  };
  const refeita =
    item.modoAgrupamento === "grouped" && item.origemId && item.nomeOriginal
      ? cruzarLinhaComAgrupamento(
          linha,
          catalogo,
          item.origemId,
          "grouped",
          item.nomeOriginal,
          item.fardoManual,
        )[0]
      : cruzarOferta(
          { ...linha, PRODUTO: item.nome },
          catalogo,
          item.nome,
          item.excecoes,
          item.fardoManual,
        );
  if (!refeita) return item;
  const decisoesPorCodigo = refeita.decisoesPorCodigo
    ? item.codigosEditados
      ? aplicarEscolhaManual(refeita.decisoesPorCodigo, item.codigos)
      : refeita.decisoesPorCodigo
    : undefined;
  return {
    ...item,
    nomesPorCodigo: { ...refeita.nomesPorCodigo, ...item.nomesPorCodigo },
    imagemPorCodigo: { ...refeita.imagemPorCodigo, ...item.imagemPorCodigo },
    custoPorCodigo: { ...refeita.custoPorCodigo, ...item.custoPorCodigo },
    ...(decisoesPorCodigo ? { decisoesPorCodigo } : {}),
  };
}

/**
 * Aplica ao item salvo uma edição feita no modal de revisão (códigos, nome,
 * confirmação). Mesma regra da aba Ofertas (`mudancaComRevisao`): mudar
 * códigos já confirmados devolve o item para revisão. Os custos por código
 * do item aberto vão junto, para o aviso de custo valer também para um código
 * marcado que não estava entre os candidatos da importação. O resultado é
 * compactado de novo para o estado salvo.
 */
export function aplicarRevisaoNoItem(
  atual: ItemOfertaSexta,
  mudancaPedida: Partial<Oferta>,
  custoPorCodigo: Oferta["custoPorCodigo"],
): ItemOfertaSexta {
  const mudanca = mudancaComRevisao(atual, mudancaPedida);
  return compactarItemSexta({
    ...atual,
    ...mudanca,
    ...(Object.hasOwn(mudanca, "codigos") ? { codigosEditados: true } : {}),
    custoPorCodigo: { ...atual.custoPorCodigo, ...custoPorCodigo },
    id: atual.id,
  });
}

/** Linhas já resolvidas -> itens da sexta cruzados com o catálogo. */
async function itensDasLinhasDaSexta(
  linhasResolvidas: LinhaPlanilha[],
  catalogo: Produto[],
  signal?: AbortSignal,
): Promise<ItemOfertaSexta[]> {
  const { linhas } = separarCabecalhosDeSecao(linhasResolvidas);
  const ofertas = await processarLinhasOfertasEmLotes(linhas, catalogo, signal);
  return garantirIds(ofertas).map((oferta) => {
    // `garantirIds` sempre preenche o id; o tipo de `Oferta` só não sabe disso.
    if (!oferta.id) throw new Error("Item da sexta ficou sem id depois de garantirIds.");
    return compactarItemSexta({ ...oferta, id: oferta.id });
  });
}

export async function lerPlanilhaSexta(
  arquivo: File,
  perfis: PerfilLayout[],
  catalogo: Produto[],
  signal?: AbortSignal,
): Promise<LeituraSexta> {
  const naoLida = (motivo: string): LeituraSexta => ({
    tipo: "nao_lida",
    nomeArquivo: arquivo.name,
    motivo,
  });
  // Fora do try: falha ao baixar o leitor não é defeito do arquivo, e quem chama avisa.
  const { lerMatrizPlanilha } = await carregarSobDemanda(
    () => import("@/modules/planilhas/planilha"),
  );
  let leitura;
  try {
    leitura = await lerMatrizPlanilha(arquivo, { preservarColunaA: true });
  } catch (erro) {
    return naoLida(
      erro instanceof Error && erro.message ? erro.message : "Não foi possível ler o arquivo.",
    );
  }
  if (!leitura.linhas.length) return naoLida(MOTIVO_SEM_PRODUTOS);
  const linhas = linhasDoLayout(leitura, perfis);
  if (!linhas) return naoLida(MOTIVO_LAYOUT_NAO_RECONHECIDO);
  const itens = await itensDasLinhasDaSexta(linhas, catalogo, signal);
  if (!itens.length) return naoLida(MOTIVO_SEM_PRODUTOS);
  return { tipo: "lida", nomeArquivo: arquivo.name, itens };
}
