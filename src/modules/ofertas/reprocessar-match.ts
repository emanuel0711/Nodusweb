/**
 * Refazer o cruzamento de uma oferta depois de editar o nome, sem reenviar a
 * planilha.
 *
 * Renomear continua mudando só o `nomeManual`. Enquanto os códigos forem de
 * outro nome, a oferta fica com o "match desatualizado" até alguém escolher:
 * reprocessar o match, marcar/confirmar códigos ou manter os atuais.
 *
 * O cruzamento é o mesmo da importação (`cruzarLinhaComAgrupamento`), sem regra
 * nova. `nome`, `nomeOriginal`, `linhaOrigem` e `origemId` continuam os da
 * planilha; o nome usado no cruzamento fica à parte, em `nomeCruzado`.
 */
import { normalizarTexto } from "@/shared/texto";
import type { Produto } from "@/modules/catalogo/catalogo";
import type { LinhaPlanilha } from "@/modules/planilhas/campos";
import type { ModoAgrupamento } from "./agrupamento-oferta";
import { chaveBaseOferta, normalizarCodigos } from "./codigos-oferta";
import {
  alterarAgrupamentoOfertas,
  cruzarLinhaComAgrupamento,
  manterAjustesManuais,
  manterRevisoesManuais,
  MOTIVO_CODIGOS_ALTERADOS,
  nomeExibido,
  type Oferta,
} from "./processar-ofertas";

// Estado do reprocessamento, declarado aqui para o motor de cruzamento
// (`processar-ofertas.ts`) não precisar conhecê-lo.
declare module "./processar-ofertas" {
  interface Oferta {
    /**
     * Nome editado que alimentou o último "Reprocessar match". Ausente, os
     * recálculos usam o `nome` da planilha.
     */
    nomeCruzado?: string;
    /**
     * Nome mostrado quando os códigos foram cruzados de novo, escolhidos ou
     * confirmados. Ausente, os códigos são do `nome` da planilha.
     */
    nomeDosCodigos?: string;
  }
}

type NomesDaOferta = Pick<Oferta, "nome" | "nomeManual" | "nomeCruzado" | "nomeDosCodigos">;

/** Nome que alimenta o cruzamento e as memórias (códigos, imagem, revisão) da oferta. */
export function nomeDoCruzamento(oferta: Pick<Oferta, "nome" | "nomeCruzado">): string {
  return oferta.nomeCruzado ?? oferta.nome;
}

export function chaveMemoriaOferta(oferta: Pick<Oferta, "nome" | "nomeCruzado">): string {
  return chaveBaseOferta(nomeDoCruzamento(oferta));
}

/** Nome para o qual os códigos atuais foram achados, escolhidos ou confirmados. */
export function nomeDosCodigosAtuais(oferta: Pick<Oferta, "nome" | "nomeDosCodigos">): string {
  return oferta.nomeDosCodigos ?? oferta.nome;
}

/** O nome mudou depois dos códigos. Só maiúsculas, acentos ou espaços não contam. */
export function matchDesatualizado(oferta: NomesDaOferta): boolean {
  return normalizarTexto(nomeExibido(oferta)) !== normalizarTexto(nomeDosCodigosAtuais(oferta));
}

/** Há códigos escolhidos ou confirmados à mão, que não podem ser trocados sem perguntar. */
export function temSelecaoManual(
  oferta: Pick<
    Oferta,
    "codigos" | "codigosEditados" | "codigoRevisadoManualmente" | "revisadoManualmente"
  >,
): boolean {
  return (
    oferta.codigos.length > 0 &&
    Boolean(
      oferta.codigosEditados || oferta.codigoRevisadoManualmente || oferta.revisadoManualmente,
    )
  );
}

export function mesmaSelecao(a: readonly string[], b: readonly string[]): boolean {
  const chave = (codigos: readonly string[]) =>
    [...new Set(normalizarCodigos([...codigos]))].sort().join(";");
  return chave(a) === chave(b);
}

/**
 * Linha da planilha com outro nome no lugar do original, em qualquer coluna em
 * que ele esteja: um "EXCETO ..." tirado do nome não pode voltar pela célula.
 */
export function linhaComNome(oferta: Oferta, nome: string): LinhaPlanilha {
  const nomesDaPlanilha = new Set([oferta.nome, oferta.nomeOriginal ?? oferta.nome]);
  const colunas = Object.entries(oferta.linhaOrigem ?? {}).map(([coluna, valor]) => [
    coluna,
    typeof valor === "string" && nomesDaPlanilha.has(valor.trim()) ? nome : valor,
  ]);
  return {
    ...Object.fromEntries(colunas),
    PRODUTO: nome,
    OFERTA: oferta.preco,
    CLUBE: oferta.precoClube,
    LIMITE: oferta.limiteBruto,
  };
}

/**
 * Roda um recálculo (catálogo novo, rascunho reaberto, fardo) com o nome do
 * último reprocessamento e devolve a oferta com os dados da planilha intactos.
 * Sem isto, o recálculo traria de volta os códigos do nome antigo.
 */
export function recalcularPeloNomeCruzado(
  oferta: Oferta,
  recalcular: (oferta: Oferta) => Oferta,
): Oferta {
  const { nomeCruzado, nomeDosCodigos } = oferta;
  const nomes = nomeDosCodigos === undefined ? {} : { nomeDosCodigos };
  if (nomeCruzado === undefined) return { ...recalcular(oferta), ...nomes };
  const {
    nomeOriginal: _original,
    linhaOrigem: _linha,
    ...recalculada
  } = recalcular({
    ...oferta,
    nome: nomeCruzado,
    linhaOrigem: linhaComNome(oferta, nomeCruzado),
    ...(oferta.nomeOriginal ? { nomeOriginal: nomeCruzado } : {}),
  });
  // A confirmação desfeita pelo reprocessamento continua pendente ao reabrir.
  const aindaSemConfirmar =
    oferta.motivoRevisao === MOTIVO_CODIGOS_ALTERADOS &&
    !recalculada.motivoRevisao &&
    !recalculada.codigoRevisadoManualmente &&
    mesmaSelecao(oferta.codigos, recalculada.codigos);
  return {
    ...recalculada,
    ...nomes,
    nomeCruzado,
    nome: oferta.nome,
    ...(oferta.linhaOrigem ? { linhaOrigem: oferta.linhaOrigem } : {}),
    ...(oferta.nomeOriginal ? { nomeOriginal: oferta.nomeOriginal } : {}),
    ...(aindaSemConfirmar ? { motivoRevisao: MOTIVO_CODIGOS_ALTERADOS } : {}),
  };
}

export type ResultadoReprocessamento =
  { oferta: Oferta; codigosMudaram: boolean; erro?: undefined } | { erro: string };

/**
 * Cruza a oferta de novo pelo nome mostrado. Não grava nada: quem chama compara
 * os códigos e pergunta antes de trocar uma escolha manual.
 *
 * `aplicarEscolhasLembradas` aplica os códigos que a pessoa já escolheu para
 * este nome em outra planilha, como na importação.
 */
export function reprocessarMatch(
  oferta: Oferta,
  catalogo: Produto[],
  aplicarEscolhasLembradas: (oferta: Oferta) => Oferta = (nova) => nova,
): ResultadoReprocessamento {
  const nome = nomeExibido(oferta);
  const cruzadas = cruzarLinhaComAgrupamento(
    linhaComNome(oferta, nome),
    catalogo,
    oferta.origemId ?? "",
    oferta.modoAgrupamento === "grouped" ? "grouped" : "auto",
    nome,
    oferta.fardoManual,
  );
  // Uma linha não vira várias aqui: as irmãs da mesma linha da planilha
  // (`origemId`) já existem e seriam duplicadas.
  if (cruzadas.length !== 1)
    return {
      erro: `O nome editado cita ${cruzadas.length} produtos. Deixe um produto só no nome ou marque os códigos em "Ver códigos compatíveis".`,
    };
  const doMotor = cruzadas[0]!;
  // Com a mesma chave, a escolha lembrada é a do nome anterior: a que está sendo refeita.
  const cruzada =
    chaveBaseOferta(nome) === chaveMemoriaOferta(oferta)
      ? doMotor
      : aplicarEscolhasLembradas(doMotor);
  const codigosMudaram = !mesmaSelecao(oferta.codigos, cruzada.codigos);

  const {
    origemId: _origemId,
    nomeOriginal: _nomeOriginal,
    modoAgrupamento: _modo,
    linhaOrigem: _linha,
    ...dadosDoMatch
  } = cruzada;
  // Linha separada continua "Separado": a classificação é do conjunto das irmãs.
  const { agrupamentoDetectado, motivoAgrupamento } =
    oferta.agrupamentoDetectado === "split" || oferta.modoAgrupamento === "split"
      ? oferta
      : cruzada;
  const comIdentidade: Oferta = {
    ...dadosDoMatch,
    nome: oferta.nome,
    nomeDosCodigos: nome,
    ...(nome === oferta.nome ? {} : { nomeCruzado: nome }),
    ...(oferta.id ? { id: oferta.id } : {}),
    ...(oferta.linhaOrigem ? { linhaOrigem: oferta.linhaOrigem } : {}),
    ...(oferta.origemId ? { origemId: oferta.origemId } : {}),
    ...(oferta.nomeOriginal ? { nomeOriginal: oferta.nomeOriginal } : {}),
    ...(oferta.modoAgrupamento ? { modoAgrupamento: oferta.modoAgrupamento } : {}),
    ...(agrupamentoDetectado ? { agrupamentoDetectado } : {}),
    ...(motivoAgrupamento === undefined ? {} : { motivoAgrupamento }),
  };
  const nova = manterAjustesManuais(oferta, comIdentidade);

  if (!codigosMudaram)
    return {
      codigosMudaram,
      oferta: manterRevisoesManuais(oferta, {
        ...nova,
        codigosEditados: Boolean(oferta.codigosEditados || nova.codigosEditados),
        imagem: oferta.imagem || nova.imagem,
      }),
    };

  // Mesma regra de marcar códigos no modal: a imagem acompanha o produto; uma
  // imagem que não é do catálogo só fica se o produto novo não tiver a dele.
  const imagemEraDoCatalogo = Object.values(oferta.imagemPorCodigo ?? {}).includes(oferta.imagem);
  const estavaConfirmada = oferta.codigoRevisadoManualmente || oferta.revisadoManualmente;
  return {
    codigosMudaram,
    oferta: {
      ...nova,
      imagem: nova.imagem || (imagemEraDoCatalogo ? "" : oferta.imagem),
      // Decisão de 10/12/2026: códigos confirmados que mudam voltam para revisão.
      ...(estavaConfirmada
        ? {
            codigoRevisadoManualmente: false,
            revisadoManualmente: false,
            motivoRevisao: nova.motivoRevisao || MOTIVO_CODIGOS_ALTERADOS,
          }
        : {}),
    },
  };
}

/**
 * `alterarAgrupamentoOfertas` sem perder de qual nome são os códigos. Ao separar
 * pelos códigos marcados, cada linha nova passa a valer pelo próprio nome:
 * herdar o nome da original daria a todas a mesma chave de memória.
 */
export function reagruparOfertas(
  ofertas: Oferta[],
  alvo: Oferta,
  modo: ModoAgrupamento,
  catalogo: Produto[],
): ReturnType<typeof alterarAgrupamentoOfertas> {
  const resultado = alterarAgrupamentoOfertas(ofertas, alvo, modo, catalogo);
  const desatualizada = matchDesatualizado(alvo);
  const trocas = new Map(
    resultado.novas.map((nova) => {
      const { nomeCruzado, nomeDosCodigos, ...semNomes } = nova;
      if (nomeCruzado === undefined && nomeDosCodigos === undefined) return [nova, nova];
      const nome = nomeExibido(nova);
      return [
        nova,
        desatualizada
          ? { ...semNomes, nomeDosCodigos: nomeDosCodigosAtuais(alvo) }
          : {
              ...semNomes,
              nomeDosCodigos: nome,
              ...(nomeCruzado === undefined ? {} : { nomeCruzado: nome }),
            },
      ];
    }),
  );
  return {
    ...resultado,
    ofertas: resultado.ofertas.map((oferta) => trocas.get(oferta) ?? oferta),
    novas: resultado.novas.map((nova) => trocas.get(nova)!),
  };
}
