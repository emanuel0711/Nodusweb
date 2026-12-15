/**
 * Monta a tabela da aba Reativação: um status por item da sexta/sábado.
 *
 * É uma função pura do rascunho de Ofertas, do lote lido e das decisões
 * manuais. Trocar um arquivo do lote ou desfazer uma escolha só recalcula;
 * nada é gravado no item da sexta.
 */
import { normalizarCodigos, type PalavraColada } from "@/modules/ofertas/codigos-oferta";
import { conferirCusto, custoAcimaDoClube } from "@/modules/ofertas/processar-ofertas";
import { cruzarItemComCampanhas, descreverPalavrasColadas } from "./cruzar-campanhas";
import { resolverPrecoReativacao } from "./resolver-preco";
import {
  STATUS_REATIVACAO,
  type ContagemStatus,
  type DecisoesReativacao,
  type ItemOfertaSexta,
  type LinhaReativacao,
  type RegistroCampanha,
  type TipoCorrespondencia,
} from "./tipos";

export const DECISOES_VAZIAS: DecisoesReativacao = {
  escolhas: {},
  tratados: [],
  custosConferidos: {},
};

/** Mesmo critério da exportação de Ofertas: códigos marcados ou o código único. */
export function itemTemCodigo(item: Pick<ItemOfertaSexta, "codigos" | "codigo">): boolean {
  return normalizarCodigos(item.codigos.length ? item.codigos : [item.codigo]).length > 0;
}

/** O item da sexta com o preço Clube da campanha, para as regras de custo de Ofertas. */
function itemComPrecoDaCampanha(
  item: ItemOfertaSexta,
  precoClube: number,
  decisoes: DecisoesReativacao,
): ItemOfertaSexta {
  // A conferência feita na aba Ofertas valia para o preço da sexta; aqui só
  // conta a conferência feita nesta aba, para o preço da campanha.
  const { custoConferido: _conferidoEmOfertas, ...semConferencia } = item;
  const conferido = decisoes.custosConferidos[item.id];
  return conferido
    ? { ...semConferencia, precoClube, custoConferido: conferido }
    : { ...semConferencia, precoClube };
}

type BaseLinha = Pick<
  LinhaReativacao,
  "item" | "repetidos" | "candidatos" | "quaseCandidatos" | "tratado"
>;

/** Status de um item com registro definido (achado ou escolhido). */
function linhaComRegistro(
  base: BaseLinha,
  registro: RegistroCampanha,
  correspondencia: TipoCorrespondencia,
  decisoes: DecisoesReativacao,
  avisosDoCruzamento: readonly string[],
): LinhaReativacao {
  const preco = resolverPrecoReativacao(registro, base.item.precoClube);
  const comum = { ...base, registro, correspondencia, preco };
  if (!preco.valido)
    return {
      ...comum,
      status: "preco_invalido",
      motivos: preco.motivos,
      avisos: [...avisosDoCruzamento],
      custoAcima: false,
    };
  if (!itemTemCodigo(base.item))
    return {
      ...comum,
      status: "sem_codigo",
      motivos: ["Item sem código de produto na aba Ofertas: corrija lá antes de reativar"],
      avisos: [...avisosDoCruzamento, ...preco.avisos],
      custoAcima: false,
    };
  const custoAcima = custoAcimaDoClube(
    itemComPrecoDaCampanha(base.item, preco.precoClube, decisoes),
  );
  const avisos = custoAcima
    ? [
        ...avisosDoCruzamento,
        ...preco.avisos,
        "Custo cadastrado acima do preço Clube da campanha: confira antes de exportar",
      ]
    : [...avisosDoCruzamento, ...preco.avisos];
  return { ...comum, status: "pronto", motivos: [], avisos, custoAcima };
}

/**
 * Achado só pela marca colada a outra palavra: vai para o Clube como os
 * demais, mas a troca fica escrita na linha para o usuário conferir.
 */
function avisosDoCruzamento(palavrasColadas: readonly PalavraColada[]): string[] {
  if (!palavrasColadas.length) return [];
  return [
    `Achado lendo palavra colada a outra na campanha (${descreverPalavrasColadas(palavrasColadas)}): confira o produto`,
  ];
}

export function montarLinhaReativacao(
  item: ItemOfertaSexta,
  registros: readonly RegistroCampanha[],
  decisoes: DecisoesReativacao,
): LinhaReativacao {
  const cruzamento = cruzarItemComCampanhas(item.nome, registros);
  const base: BaseLinha = {
    item,
    repetidos: cruzamento.tipo === "encontrado" ? cruzamento.repetidos : [],
    candidatos: cruzamento.tipo === "ambiguo" ? cruzamento.candidatos : [],
    quaseCandidatos: cruzamento.tipo === "nenhum" ? cruzamento.quaseCandidatos : [],
    tratado: false,
  };

  // Escolha manual: só vale enquanto o registro escolhido ainda está no lote
  // (arquivo removido = a escolha deixa de valer e a linha volta ao automático).
  const idEscolhido = decisoes.escolhas[item.id];
  const escolhido = idEscolhido
    ? registros.find((registro) => registro.id === idEscolhido)
    : undefined;
  if (escolhido) return linhaComRegistro(base, escolhido, "manual", decisoes, []);

  if (cruzamento.tipo === "encontrado")
    return linhaComRegistro(
      base,
      cruzamento.registro,
      cruzamento.correspondencia,
      decisoes,
      avisosDoCruzamento(cruzamento.palavrasColadas),
    );
  const semRegistro = {
    registro: null,
    correspondencia: null,
    preco: null,
    avisos: [],
    custoAcima: false,
  };
  if (cruzamento.tipo === "ambiguo")
    return { ...base, ...semRegistro, status: "ambiguo", motivos: cruzamento.motivos };
  return {
    ...base,
    ...semRegistro,
    status: "so_sexta",
    motivos: ["Item não encontrado em nenhuma planilha do lote"],
    tratado: decisoes.tratados.includes(item.id),
  };
}

export function montarReativacao(
  itens: readonly ItemOfertaSexta[],
  registros: readonly RegistroCampanha[],
  decisoes: DecisoesReativacao,
): LinhaReativacao[] {
  return itens.map((item) => montarLinhaReativacao(item, registros, decisoes));
}

export function contarStatus(linhas: readonly LinhaReativacao[]): ContagemStatus {
  const contagem = Object.fromEntries(
    STATUS_REATIVACAO.map((status) => [status, 0]),
  ) as ContagemStatus;
  for (const linha of linhas) contagem[linha.status]++;
  return contagem;
}

/** Linhas que ainda pedem uma ação (o "Só sexta" tratado não conta). */
export function contarPendentes(linhas: readonly LinhaReativacao[]): number {
  return linhas.filter((linha) => linha.status !== "pronto" && !linha.tratado).length;
}

/** Escolhe um registro para o item (resolve "Ambíguo" ou troca o achado). */
export function escolherRegistro(
  decisoes: DecisoesReativacao,
  idItem: string,
  idRegistro: string,
): DecisoesReativacao {
  return { ...decisoes, escolhas: { ...decisoes.escolhas, [idItem]: idRegistro } };
}

export function desfazerEscolha(decisoes: DecisoesReativacao, idItem: string): DecisoesReativacao {
  const { [idItem]: _removida, ...escolhas } = decisoes.escolhas;
  return { ...decisoes, escolhas };
}

export function marcarTratado(
  decisoes: DecisoesReativacao,
  idItem: string,
  tratado: boolean,
): DecisoesReativacao {
  const outros = decisoes.tratados.filter((id) => id !== idItem);
  return { ...decisoes, tratados: tratado ? [...outros, idItem] : outros };
}

/**
 * "Custo conferido" para os códigos e o preço Clube atuais da linha. Usa a
 * mesma assinatura da aba Ofertas (`conferirCusto`): mudar preço ou código
 * faz o aviso voltar.
 */
export function conferirCustoDaLinha(
  decisoes: DecisoesReativacao,
  linha: LinhaReativacao,
): DecisoesReativacao {
  if (!linha.preco?.valido) return decisoes;
  // `conferirCusto` sempre preenche a assinatura; o `?? ""` só satisfaz o tipo opcional.
  const conferido =
    conferirCusto(itemComPrecoDaCampanha(linha.item, linha.preco.precoClube, decisoes))
      .custoConferido ?? "";
  return {
    ...decisoes,
    custosConferidos: { ...decisoes.custosConferidos, [linha.item.id]: conferido },
  };
}
