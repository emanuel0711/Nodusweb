import { lerPreco, normalizarTexto } from "@/shared/texto";
import { limparCodigo } from "@/shared/codigos";
import type { Produto } from "@/modules/catalogo/catalogo";
import { valorDoCampo, type LinhaPlanilha } from "@/modules/planilhas/campos";
import type { OfertaParaExportar } from "@/modules/planilhas/planilha";
import {
  aplicarRegras,
  converterParaKg,
  ehPorQuilo,
  gramasDaFracaoDePreco,
  lerPrecoPorKg,
  semFracaoDePreco,
  type RegraOferta,
} from "./regras-oferta";
import {
  selecionarCodigosOferta,
  codigoProduto,
  normalizarCodigos,
  extrairExcecoes,
  chaveBaseOferta,
  separarCodigosPorVariante,
} from "./codigos-oferta";
import { aplicarEscolhaManual } from "./decisoes-manuais";
import {
  classificarAgrupamento,
  nomesSeparadosDaOferta,
  MOTIVO_AGRUPAMENTO_MANUAL,
  MOTIVO_SEPARACAO_MANUAL,
  type ClassificacaoAgrupamento,
  type ModoAgrupamento,
} from "./agrupamento-oferta";
import { selecionarComFardos, type FardoManual, type InfoFardo } from "./fardos";

export interface Oferta extends RegraOferta {
  /**
   * Identificador estável da oferta na lista (não vai para o Clube). Recálculos
   * mantêm o mesmo id, então o modal e as ações acham a oferta mesmo depois de
   * a lista ser trocada em segundo plano.
   */
  id?: string;
  nome: string;
  preco: number | null;
  precoClube: number | null;
  limiteBruto: string;
  ean: string;
  codigo: string;
  codigoInterno: string;
  codigos: string[];
  codigosEditados?: boolean;
  revisadoManualmente?: boolean;
  codigoRevisadoManualmente?: boolean;
  imagemRevisadaManualmente?: boolean;
  excecoes: string[][];
  imagem: string;
  encontrado: string | null;
  nota: number;
  motivoRevisao?: string | null;
  linhaOrigem?: LinhaPlanilha;
  nomesPorCodigo?: Record<string, string>;
  imagemPorCodigo?: Record<string, string>;
  estoquePorCodigo?: Record<string, number | null>;
  /** Custo cadastrado de cada código candidato (aviso de custo acima do preço Clube). */
  custoPorCodigo?: Record<string, number | null>;
  /**
   * Conferência manual do custo acima do preço Clube. Guarda os códigos e o
   * preço conferidos: se um deles mudar, o aviso volta.
   */
  custoConferido?: string;
  decisoesPorCodigo?: Record<
    string,
    { nome: string; status: "incluido" | "descartado"; motivos: string[] }
  >;
  /** Linha da planilha que originou a oferta; une as variantes separadas dela. */
  origemId?: string;
  /** Nome da linha antes de qualquer separação. */
  nomeOriginal?: string;
  modoAgrupamento?: ModoAgrupamento;
  agrupamentoDetectado?: ClassificacaoAgrupamento;
  motivoAgrupamento?: string;
  /** Como a oferta foi lida em relação a fardos de bebida (fechado = 1 und). */
  fardo?: InfoFardo;
  /** Escolha manual de fardo; vence as regras automáticas e sobrevive a recálculos. */
  fardoManual?: FardoManual;
  /**
   * Nome editado pelo usuário na aba Ofertas. Só muda o que aparece na tabela e
   * o "Nome" exportado para o Clube: `nome` continua sendo o da planilha e é ele
   * que alimenta o cruzamento com o catálogo, os fardos, a unidade e o limite.
   */
  nomeManual?: string;
}

/** Limite do nome editado, folgado para os nomes do Clube. */
export const TAMANHO_MAXIMO_NOME = 150;

/** Nome mostrado na tabela e exportado: o editado, se houver, senão o da planilha. */
export function nomeExibido(oferta: Pick<Oferta, "nome" | "nomeManual">): string {
  return oferta.nomeManual?.trim() || oferta.nome;
}

/**
 * Aplica um nome digitado pelo usuário. Devolve `null` quando o nome é vazio
 * (só espaços), para a tela desfazer a edição. Igual ao nome da planilha, o
 * nome manual é removido. Nada além do nome muda: códigos, preço, limite,
 * fardo e revisões ficam como estavam.
 */
export function renomearOferta(oferta: Oferta, digitado: string): Oferta | null {
  const nome = digitado.replace(/\s+/g, " ").trim().slice(0, TAMANHO_MAXIMO_NOME);
  if (!nome) return null;
  const { nomeManual: _anterior, ...semNomeManual } = oferta;
  return nome === oferta.nome ? semNomeManual : { ...semNomeManual, nomeManual: nome };
}

/** Linha do arquivo do Clube: usa o nome editado, se houver. */
export function ofertaParaExportar(oferta: Oferta): OfertaParaExportar {
  return {
    name: nomeExibido(oferta),
    price: oferta.preco,
    promotionalPrice: oferta.precoClube,
    limit: oferta.limite,
    imageUrl: oferta.imagem,
    code: normalizarCodigos(oferta.codigos.length ? oferta.codigos : [oferta.codigo]).join(";"),
    codeType: oferta.porQuilo ? "Interno" : "EAN",
    unidade: oferta.unidade,
  };
}

/** Leva o nome editado para a oferta recalculada (fardo, reagrupamento, rascunho). */
export function manterNomeManual<T extends Oferta>(
  anterior: Pick<Oferta, "nomeManual">,
  nova: T,
): T {
  return anterior.nomeManual ? { ...nova, nomeManual: anterior.nomeManual } : nova;
}

/**
 * Leva os ajustes manuais que sobrevivem a um recálculo: o nome editado e a
 * conferência do custo. A conferência só vale para os mesmos códigos e preço
 * Clube, então carregá-la nunca esconde um aviso novo.
 */
export function manterAjustesManuais<T extends Oferta>(
  anterior: Pick<Oferta, "nomeManual" | "custoConferido">,
  nova: T,
): T {
  const comNome = manterNomeManual(anterior, nova);
  return anterior.custoConferido
    ? { ...comNome, custoConferido: anterior.custoConferido }
    : comNome;
}

/**
 * Oferta sem preço promocional (coluna CLUBE / PRECO PROMOCIONAL vazia).
 * Decisão do QA (Clube do Horti, item 3): a linha fica em vermelho na tabela e
 * a exportação para o Clube é bloqueada até ela ser removida ou corrigida na
 * planilha, para não sair um item pela metade.
 */
export function semPrecoClube(oferta: Pick<Oferta, "precoClube">): boolean {
  return oferta.precoClube == null || !(oferta.precoClube > 0);
}

export interface ItemComCustoAcima {
  codigo: string;
  nome: string;
  custo: number;
}

/**
 * Códigos da oferta cujo custo cadastrado é maior que o preço Clube (o preço
 * promocional da planilha importada). Vender abaixo do custo não pode passar
 * despercebido: a linha fica sinalizada e a exportação para o Clube espera a
 * conferência. Usa os códigos atuais, então acompanha a seleção manual.
 * Sem preço Clube não há comparação (a linha já fica bloqueada por isso).
 */
export function itensComCustoAcimaDoClube(
  oferta: Pick<Oferta, "codigos" | "precoClube" | "custoPorCodigo" | "nomesPorCodigo">,
): ItemComCustoAcima[] {
  const preco = oferta.precoClube;
  if (preco == null || !(preco > 0)) return [];
  return oferta.codigos.flatMap((codigo) => {
    const custo = oferta.custoPorCodigo?.[codigo];
    return custo != null && Number.isFinite(custo) && custo > preco
      ? [{ codigo, nome: oferta.nomesPorCodigo?.[codigo] ?? `Código ${codigo}`, custo }]
      : [];
  });
}

function assinaturaDoCusto(oferta: Pick<Oferta, "codigos" | "precoClube">): string {
  return JSON.stringify([[...normalizarCodigos(oferta.codigos)].sort(), oferta.precoClube]);
}

/** A oferta tem custo acima do preço Clube e ninguém conferiu ainda. */
export function custoAcimaDoClube(
  oferta: Pick<
    Oferta,
    "codigos" | "precoClube" | "custoPorCodigo" | "nomesPorCodigo" | "custoConferido"
  >,
): boolean {
  return (
    itensComCustoAcimaDoClube(oferta).length > 0 &&
    oferta.custoConferido !== assinaturaDoCusto(oferta)
  );
}

/**
 * Marca o custo como conferido para os códigos e o preço Clube atuais. Mudar
 * códigos ou preço depois faz o aviso voltar.
 */
export function conferirCusto<T extends Oferta>(oferta: T): T {
  return { ...oferta, custoConferido: assinaturaDoCusto(oferta) };
}

/**
 * Leva as marcações de revisão manual ("Marcar como revisado", código e imagem
 * conferidos) para a oferta recalculada ao reabrir o rascunho. Só valem se a
 * escolha conferida continua a mesma: códigos iguais para a revisão do código,
 * imagem igual para a da imagem. Sem isso, recarregar a página apagava as
 * revisões e os itens voltavam para os filtros.
 */
export function manterRevisoesManuais<T extends Oferta>(
  anterior: Pick<
    Oferta,
    | "codigos"
    | "imagem"
    | "revisadoManualmente"
    | "codigoRevisadoManualmente"
    | "imagemRevisadaManualmente"
  >,
  nova: T,
): T {
  const mesmosCodigos =
    JSON.stringify([...normalizarCodigos(anterior.codigos)].sort()) ===
    JSON.stringify([...normalizarCodigos(nova.codigos)].sort());
  const mesmaImagem = (anterior.imagem ?? "").trim() === (nova.imagem ?? "").trim();
  return {
    ...nova,
    ...(anterior.revisadoManualmente && mesmosCodigos && mesmaImagem
      ? { revisadoManualmente: true }
      : {}),
    ...(anterior.codigoRevisadoManualmente && mesmosCodigos
      ? { codigoRevisadoManualmente: true }
      : {}),
    ...(anterior.imagemRevisadaManualmente && mesmaImagem
      ? { imagemRevisadaManualmente: true }
      : {}),
  };
}

/**
 * Acha na lista atual a oferta `alvo`. Primeiro pelo objeto, depois pelo id
 * (o recálculo mantém o id). Uma oferta com id que não está mais na lista
 * (removida ou separada pelo agrupamento) não é achada: cair em outra linha
 * com o mesmo nome editaria a linha errada. Só ofertas antigas, sem id, são
 * procuradas pela mesma linha da planilha e o mesmo nome.
 */
export function acharOferta(ofertas: readonly Oferta[], alvo: Oferta): Oferta | undefined {
  if (ofertas.includes(alvo)) return alvo;
  if (alvo.id) return ofertas.find((oferta) => oferta.id === alvo.id);
  return ofertas.find(
    (oferta) =>
      oferta.nome === alvo.nome &&
      (oferta.linhaOrigem === alvo.linhaOrigem ||
        JSON.stringify(oferta.linhaOrigem ?? null) === JSON.stringify(alvo.linhaOrigem ?? null)),
  );
}

/**
 * Conferências de custo lembradas por oferta (nome base -> assinaturas de
 * códigos + preço Clube conferidos). Reenviar a mesma planilha mantém o que
 * já foi conferido; preço ou códigos diferentes pedem nova conferência.
 */
export type MemoriaCustos = Record<string, string[]>;

export function lembrarConferenciaDeCusto(memoria: MemoriaCustos, oferta: Oferta): MemoriaCustos {
  const chave = chaveBaseOferta(oferta.nome);
  const assinatura = assinaturaDoCusto(oferta);
  const atuais = memoria[chave] ?? [];
  if (atuais.includes(assinatura)) return memoria;
  // Guarda só as mais recentes, para a memória não crescer sem limite.
  return { ...memoria, [chave]: [...atuais, assinatura].slice(-5) };
}

export function aplicarConferenciasDeCusto<T extends Oferta>(
  memoria: MemoriaCustos,
  ofertas: readonly T[],
): T[] {
  return ofertas.map((oferta) => {
    if (!custoAcimaDoClube(oferta)) return oferta;
    const assinatura = assinaturaDoCusto(oferta);
    return memoria[chaveBaseOferta(oferta.nome)]?.includes(assinatura)
      ? { ...oferta, custoConferido: assinatura }
      : oferta;
  });
}

/**
 * Confere o custo da oferta `alvo` na lista. Procura pelo id, não pelo objeto
 * nem pela posição: o modal guarda uma cópia da oferta, e a posição muda se
 * a lista for recalculada ou reagrupada enquanto o modal está aberto.
 */
export function conferirCustoPorId<T extends Oferta>(ofertas: readonly T[], alvo: Oferta): T[] {
  const atual = acharOferta(ofertas, alvo);
  return ofertas.map((oferta) => (oferta === atual ? conferirCusto(oferta) : oferta));
}

export function itemComEstoqueZerado(item: Oferta): boolean {
  return (
    item.codigos.length > 0 &&
    item.codigos.every((codigo) => {
      const estoque = item.estoquePorCodigo?.[codigo];
      return estoque != null && estoque <= 0;
    })
  );
}
const NOMES = [
  "PRODUTO",
  "Produto",
  "Nome do Produto",
  "Nome",
  "Descrição",
  "Descricao",
  "Mercadoria",
];
const PRECOS = ["OFERTA", "Preço Normal", "Preco Normal", "Preço", "Preco", "Valor"];
const PRECOS_CLUBE = ["CLUBE", "Preço Clube", "Preco Clube", "Preço promocional"];

function valorExato(linha: LinhaPlanilha, nomes: string[]): unknown {
  for (const nome of nomes) {
    const encontrado = Object.entries(linha).find(
      ([chave, valor]) =>
        normalizarTexto(chave) === normalizarTexto(nome) && String(valor ?? "").trim() !== "",
    );
    if (encontrado) return encontrado[1];
  }
  return null;
}

/**
 * O que o leitor atual (o mesmo de `cruzarOferta`) acha numa linha: nome,
 * preço e preço Clube. A ingestão usa isto para não mexer em nenhuma planilha
 * que já é lida hoje. Não muda nada no cruzamento.
 * `precoIlegivel`: a célula de preço tem número, mas `lerPreco` não a
 * entende (ex.: "PROMOÇÃO 21,99 CLUBE 19,99", "27,90 / 25,90").
 */
export function camposLidosPeloLeitorAtual(linha: LinhaPlanilha): {
  nome: boolean;
  preco: boolean;
  precoClube: boolean;
  precoComDigito: boolean;
  precoIlegivel: boolean;
} {
  const preco = valorExato(linha, PRECOS);
  const precoClube = valorExato(linha, PRECOS_CLUBE);
  const comDigito = [preco, precoClube].filter((valor) => /\d/.test(String(valor ?? "")));
  return {
    nome: String(valorDoCampo(linha, NOMES) || "").trim() !== "",
    preco: preco !== null,
    precoClube: precoClube !== null,
    precoComDigito: comDigito.length > 0,
    precoIlegivel: comDigito.some((valor) => lerPreco(valor) === null),
  };
}

/** Colunas de limite procuradas por `cruzarOferta`, na mesma ordem. */
const LIMITES = ["Limite por cliente", "Limite por CPF", "LIMITE", "Limite"];

/** Campos de uma linha de oferta lidos exatamente como `cruzarOferta` os lê. */
export interface CamposDaLinha {
  nome: string;
  preco: number | null;
  precoClube: number | null;
  limiteBruto: string;
}

/**
 * Nome, preço normal, preço Clube e limite de uma linha, com as mesmas colunas
 * e o mesmo leitor de números de `cruzarOferta`, sem cruzar com o catálogo.
 * Outras telas (ex.: Reativação) usam isto para ler planilhas de oferta sem
 * duplicar a regra de quais colunas valem. A coluna EAN não é lida: no modelo
 * de cartazes ela traz o aviso de vigência.
 */
export function lerCamposDaLinha(linha: LinhaPlanilha): CamposDaLinha {
  return {
    nome: String(valorDoCampo(linha, NOMES) || "").trim(),
    preco: lerPreco(valorExato(linha, PRECOS)),
    precoClube: lerPreco(valorExato(linha, PRECOS_CLUBE)),
    limiteBruto: String(valorDoCampo(linha, LIMITES) ?? "").trim(),
  };
}

/** Linhas cuja célula de preço tem número que não virou preço (aviso após a importação). */
export function contarPrecosIlegiveis(linhas: readonly LinhaPlanilha[]): number {
  return linhas.filter((linha) => camposLidosPeloLeitorAtual(linha).precoIlegivel).length;
}

/**
 * Cruza uma linha (ou um dos nomes separados dela) com o catálogo: códigos,
 * imagem, preço, limite e unidade. Bebidas passam pelas regras de fardo de
 * `fardos.ts`, que definem se o limite em fardos é multiplicado.
 */
export function cruzarOferta(
  linha: LinhaPlanilha,
  catalogo: Produto[],
  nomeAlternativo?: string,
  excecoesAdicionais: string[][] = [],
  fardoManual?: FardoManual,
): Oferta | null {
  const nome = nomeAlternativo ?? String(valorDoCampo(linha, NOMES) || "").trim();
  if (!nome) return null;
  let preco = lerPreco(valorExato(linha, PRECOS)),
    precoClube = lerPreco(valorExato(linha, PRECOS_CLUBE));
  // "ALHO A GRANEL A CADA 100G": o 100G é a fração do preço, não o tamanho.
  const gramasDoPreco = gramasDaFracaoDePreco(nome);
  const nomeBusca = semFracaoDePreco(nome);
  const limiteBruto = String(
    valorDoCampo(linha, ["Limite por cliente", "Limite por CPF", "LIMITE", "Limite"]) ?? "",
  ).trim();
  const excecoes = [...extrairExcecoes(linha, nome), ...excecoesAdicionais];
  const textoEAN = String(valorDoCampo(linha, ["EAN", "Código de barras", "GTIN"]) ?? "").trim();
  // O modelo de cartazes usa a coluna EAN para avisos de vigência.
  // A linha original é preservada; outros valores inválidos continuam exigindo revisão.
  const avisoDeVigencia = /^oferta\s+(?:dispon[ií]vel|v[aá]lida)\b|\bvig[eê]ncia\b/i.test(textoEAN);
  const modeloCartaz = Object.keys(linha).some((chave) => normalizarTexto(chave) === "referencia");
  const eanOrigem = modeloCartaz || avisoDeVigencia ? "" : textoEAN;
  const internoOrigem = String(
    valorDoCampo(linha, ["Código Interno", "Cód. Interno", "Código da balança"]) ?? "",
  ).trim();
  let base = catalogo;
  if (eanOrigem) {
    const codigos = normalizarCodigos([eanOrigem]);
    base = catalogo.filter((p) => codigos.includes(String(p.ean ?? "").trim()));
    if (codigos.some((c) => !base.some((p) => p.ean === c))) base = [];
  } else if (internoOrigem)
    base = catalogo.filter((p) => limparCodigo(p.internal_code) === limparCodigo(internoOrigem));
  let porQuilo = ehPorQuilo(nome, limiteBruto, "", "");
  let { selecao, fardo } = selecionarComFardos(
    nomeBusca,
    base,
    porQuilo,
    excecoes,
    precoClube ?? preco,
    fardoManual,
  );
  if (
    !selecao.codigos.length &&
    !eanOrigem &&
    !porQuilo &&
    selecao.motivo?.startsWith("Nenhum código")
  ) {
    const porPeso = base.filter((p) => /^(kg|quilo|quilograma)$/i.test(p.unit ?? ""));
    const alternativa = selecionarCodigosOferta(
      nomeBusca,
      porPeso,
      true,
      excecoes,
      precoClube ?? preco,
    );
    if (alternativa.codigos.length) {
      selecao = alternativa;
      fardo = null;
      porQuilo = true;
    }
  }
  const itemComImagem = selecao.produtos.find((produto) => produto.image_url?.trim());
  const item = itemComImagem ?? selecao.produtos[0];
  // O Clube recebe preço por Kg: converte quando a planilha trouxe o preço da fração.
  let motivoPreco: string | null = null;
  if (gramasDoPreco) {
    const referencia = selecao.produtos.find((p) => (p.unit_price ?? 0) > 0)?.unit_price;
    const leitura = lerPrecoPorKg(preco ?? precoClube, gramasDoPreco, referencia);
    if (leitura.porFracao) {
      preco = converterParaKg(preco, gramasDoPreco);
      precoClube = converterParaKg(precoClube, gramasDoPreco);
    } else if (leitura.duvida)
      motivoPreco = `Preço "a cada ${gramasDoPreco}g" sem preço de referência no catálogo: confira se é por Kg.`;
  }
  const candidatos = selecao.candidatos ?? selecao.produtos;
  const regras = aplicarRegras(
    nome,
    limiteBruto,
    porQuilo ? (selecao.codigos[0] ?? "") : "",
    porQuilo ? "" : (selecao.codigos[0] ?? ""),
    porQuilo ? "KG" : "UN",
    fardo?.unidadesPorFardo,
  );
  return {
    nome,
    preco,
    precoClube,
    limiteBruto,
    ...regras,
    ean: porQuilo ? "" : (selecao.codigos[0] ?? ""),
    codigoInterno: porQuilo ? (selecao.codigos[0] ?? "") : "",
    codigos: selecao.codigos,
    codigo: selecao.codigos.join(";"),
    codigosEditados: false,
    excecoes,
    imagem: item?.image_url ?? "",
    encontrado:
      selecao.produtos
        .map((p) => p.description)
        .filter((v, i, a) => a.indexOf(v) === i)
        .join(" / ") || null,
    nota: selecao.nota,
    motivoRevisao: selecao.motivo ?? motivoPreco,
    linhaOrigem: linha,
    nomesPorCodigo: Object.fromEntries(
      candidatos
        .map((p) => [porQuilo ? limparCodigo(p.internal_code) : p.ean!, p.description])
        .filter(([codigo]) => Boolean(codigo)),
    ),
    imagemPorCodigo: Object.fromEntries(
      candidatos
        .map((p) => [porQuilo ? limparCodigo(p.internal_code) : p.ean!, p.image_url?.trim() ?? ""])
        .filter(([codigo]) => Boolean(codigo)),
    ),
    estoquePorCodigo: Object.fromEntries(
      candidatos
        .map((p) => [porQuilo ? limparCodigo(p.internal_code) : p.ean!, p.stock_quantity ?? null])
        .filter(([codigo]) => Boolean(codigo)),
    ),
    custoPorCodigo: Object.fromEntries(
      candidatos
        .map((p) => [porQuilo ? limparCodigo(p.internal_code) : p.ean!, p.cost ?? null])
        .filter(([codigo]) => Boolean(codigo)),
    ),
    ...(selecao.decisoesPorCodigo ? { decisoesPorCodigo: selecao.decisoesPorCodigo } : {}),
    ...(fardo ? { fardo } : {}),
    ...(fardoManual ? { fardoManual } : {}),
  };
}
/** Une duas ofertas em uma, somando códigos únicos e mantendo a menor nota. */
function mesclarOfertas(anterior: Oferta | undefined, oferta: Oferta): Oferta {
  const codigos = normalizarCodigos([...(anterior?.codigos ?? []), ...oferta.codigos]);
  return {
    ...(anterior ?? oferta),
    codigos,
    codigo: codigos.join(";"),
    nomesPorCodigo: { ...anterior?.nomesPorCodigo, ...oferta.nomesPorCodigo },
    imagemPorCodigo: { ...anterior?.imagemPorCodigo, ...oferta.imagemPorCodigo },
    estoquePorCodigo: { ...anterior?.estoquePorCodigo, ...oferta.estoquePorCodigo },
    custoPorCodigo: { ...anterior?.custoPorCodigo, ...oferta.custoPorCodigo },
    decisoesPorCodigo: { ...anterior?.decisoesPorCodigo, ...oferta.decisoesPorCodigo },
    nota: Math.min(anterior?.nota ?? 1, oferta.nota),
    motivoRevisao: anterior?.motivoRevisao || oferta.motivoRevisao || null,
  };
}

/**
 * Junta linhas irmãs da mesma oferta base, com mesmo preço, limite e exceções.
 * Ofertas com códigos editados ou sem código nunca são fundidas.
 */
export function agruparOfertasIrmas(ofertas: Oferta[]): Oferta[] {
  const grupos = new Map<string, Oferta>();
  for (const oferta of ofertas) {
    const chave =
      oferta.codigosEditados || !oferta.codigos.length
        ? "individual:" + grupos.size
        : JSON.stringify([
            chaveBaseOferta(oferta.nome),
            oferta.preco,
            oferta.precoClube,
            oferta.limite,
            oferta.limiteBruto,
            oferta.unidade,
            oferta.excecoes,
          ]);
    grupos.set(chave, mesclarOfertas(grupos.get(chave), oferta));
  }
  return [...grupos.values()];
}

/**
 * Cruza uma linha da planilha respeitando o modo de agrupamento.
 * "auto" e "split" separam variantes explícitas; "grouped" reúne os códigos
 * de todas elas em uma única oferta com o nome original.
 */
export function cruzarLinhaComAgrupamento(
  linha: LinhaPlanilha,
  catalogo: Produto[],
  origemId: string,
  modo: ModoAgrupamento = "auto",
  nomeOriginal = String(valorDoCampo(linha, NOMES) || "").trim(),
  fardoManual?: FardoManual,
): Oferta[] {
  if (!nomeOriginal) return [];
  const separadas = nomesSeparadosDaOferta(nomeOriginal, catalogo)
    .map((nome) => cruzarOferta(linha, catalogo, nome, [], fardoManual))
    .filter((o): o is Oferta => o !== null);
  const metadados = (classificacao: ClassificacaoAgrupamento, motivo: string): Partial<Oferta> => ({
    origemId,
    nomeOriginal,
    modoAgrupamento: modo,
    agrupamentoDetectado: classificacao,
    motivoAgrupamento: motivo,
  });

  if (modo === "grouped" && separadas.length > 1) {
    const unida = separadas.reduce<Oferta | undefined>(mesclarOfertas, undefined)!;
    const encontrado = [...new Set(separadas.map((o) => o.encontrado).filter(Boolean))];
    return [
      {
        ...unida,
        nome: nomeOriginal,
        imagem: separadas.find((o) => o.imagem)?.imagem ?? "",
        encontrado: encontrado.join(" / ") || null,
        ...metadados("grouped", MOTIVO_AGRUPAMENTO_MANUAL),
      },
    ];
  }

  const lida = classificarAgrupamento(nomeOriginal, separadas);
  // Um fardo que o catálogo não confirma com segurança vai para "Revisar separação".
  const fardoAmbiguo = separadas.find((o) => o.fardo?.ambiguo)?.fardo?.ambiguo;
  const { classificacao, motivo } = fardoAmbiguo
    ? { classificacao: "review" as const, motivo: fardoAmbiguo }
    : lida;
  const motivoFinal =
    modo === "split" && separadas.length > 1
      ? MOTIVO_SEPARACAO_MANUAL
      : modo === "grouped"
        ? MOTIVO_AGRUPAMENTO_MANUAL
        : motivo;
  return separadas.map((oferta) => ({
    ...oferta,
    ...metadados(classificacao, motivoFinal),
    motivoRevisao:
      oferta.motivoRevisao || (classificacao === "review" && modo === "auto" ? motivo : null),
  }));
}

/**
 * Troca o modo de agrupamento de uma oferta e de suas irmãs da mesma linha.
 * Retorna a lista atualizada ou um erro quando não é possível separar.
 */
export const MOTIVO_SEPARACAO_POR_VARIANTE =
  "Separado pelas variantes dos itens marcados (uma linha por variante).";

/**
 * Reparte os códigos marcados de uma oferta, uma linha por variante
 * excludente (decisão do emanuel, 11/12/2026: `LEITE DALIA 1L` com integral,
 * semi e desnatado marcados vira três linhas mesmo sem o nome citar as
 * variantes). Cada linha leva o limite e o preço da original, os códigos da
 * sua variante (EAN principal e adicionais juntos) e o nome com a variante.
 * Nada é marcado: só o que já estava na oferta é repartido. Devolve `null`
 * quando os códigos não formam duas variantes distintas sem ambiguidade.
 */
export function separarOfertaPorVariantesEscolhidas(oferta: Oferta): Oferta[] | null {
  const descricoes = Object.fromEntries(
    oferta.codigos.map((codigo) => [
      codigo,
      oferta.nomesPorCodigo?.[codigo] ?? oferta.decisoesPorCodigo?.[codigo]?.nome,
    ]),
  );
  const grupos = separarCodigosPorVariante(oferta.nome, oferta.codigos, descricoes);
  if (!grupos) return null;
  const custoConferido = oferta.custoConferido === assinaturaDoCusto(oferta);
  // A variante entra antes de um "EXCETO ..." do nome, que continua valendo.
  const comVariante = (nome: string, variantes: string) => {
    const corte = nome.search(/\s*\(?\s*\bexceto\b/i);
    return corte < 0
      ? `${nome} ${variantes}`.trim()
      : `${nome.slice(0, corte)} ${variantes}${nome.slice(corte)}`.replace(/\s+/g, " ").trim();
  };
  const { id, ...semId } = oferta;
  return grupos.map((grupo, indice) => {
    const imagem =
      grupo.codigos
        .map((codigo) => oferta.imagemPorCodigo?.[codigo])
        .find((url): url is string => Boolean(url?.trim())) ?? (indice === 0 ? oferta.imagem : "");
    const filha: Oferta = {
      ...semId,
      ...(indice === 0 && id ? { id } : {}),
      nome: comVariante(oferta.nome, grupo.variantes),
      ...(oferta.nomeManual ? { nomeManual: comVariante(oferta.nomeManual, grupo.variantes) } : {}),
      codigos: grupo.codigos,
      codigo: grupo.codigos.join(";"),
      ean: oferta.porQuilo ? "" : grupo.codigos[0]!,
      codigoInterno: oferta.porQuilo ? grupo.codigos[0]! : "",
      codigosEditados: true,
      encontrado:
        [...new Set(grupo.codigos.map((codigo) => descricoes[codigo]).filter(Boolean))].join(
          " / ",
        ) || oferta.encontrado,
      imagem,
      ...(oferta.decisoesPorCodigo
        ? { decisoesPorCodigo: aplicarEscolhaManual(oferta.decisoesPorCodigo, grupo.codigos) }
        : {}),
      origemId: oferta.origemId ?? id ?? `variantes-${oferta.nome}`,
      nomeOriginal: oferta.nomeOriginal ?? oferta.nome,
      modoAgrupamento: "split",
      agrupamentoDetectado: "split",
      motivoAgrupamento: MOTIVO_SEPARACAO_POR_VARIANTE,
    };
    delete filha.custoConferido;
    // O custo conferido para todos os códigos vale para cada parte deles.
    return custoConferido ? conferirCusto(filha) : filha;
  });
}

export function alterarAgrupamentoOfertas(
  ofertas: Oferta[],
  alvo: Oferta,
  modo: ModoAgrupamento,
  catalogo: Produto[],
): { ofertas: Oferta[]; novas: Oferta[]; erro?: string } {
  const indice = ofertas.indexOf(alvo);
  if (indice < 0) return { ofertas, novas: [] };
  const origemId = alvo.origemId ?? `manual-${indice}-${Date.now()}`;
  const nomeOriginal = alvo.nomeOriginal ?? alvo.nome;
  const linha: LinhaPlanilha = alvo.linhaOrigem ?? {
    PRODUTO: nomeOriginal,
    OFERTA: alvo.preco,
    CLUBE: alvo.precoClube,
    LIMITE: alvo.limiteBruto,
  };
  let novas = cruzarLinhaComAgrupamento(
    linha,
    catalogo,
    origemId,
    modo,
    nomeOriginal,
    alvo.fardoManual,
  );
  // Sem variantes no nome, separa pelas variantes dos códigos marcados.
  const porVariante =
    modo === "split" && novas.length < 2 ? separarOfertaPorVariantesEscolhidas(alvo) : null;
  if (porVariante) novas = porVariante;
  else if (modo === "split" && novas.length < 2)
    return {
      ofertas,
      novas: [],
      erro: "Não encontrei produtos distintos suficientes para separar esta oferta com segurança.",
    };
  if (!novas.length) return { ofertas, novas: [] };
  // Um nome editado descreve a oferta inteira: continua quando o resultado é uma
  // oferta só; ao separar em produtos distintos, cada um volta ao próprio nome.
  if (novas.length === 1) novas[0] = manterAjustesManuais(alvo, novas[0]!);
  const irmas = new Set(
    alvo.origemId ? ofertas.filter((o) => o.origemId === alvo.origemId) : [alvo],
  );
  const primeiro = ofertas.findIndex((o) => irmas.has(o));
  const resultado = ofertas.filter((o) => !irmas.has(o));
  resultado.splice(primeiro, 0, ...novas);
  return { ofertas: resultado, novas };
}

/**
 * Aplica (ou remove, com `null`) a escolha manual de fardo de uma oferta.
 * Recalcula códigos e limite com a escolha, preserva os dados de agrupamento
 * e tira a linha de "Revisar separação" quando a dúvida era só do fardo.
 */
export function aplicarFardoManual(
  oferta: Oferta,
  escolha: FardoManual | null,
  catalogo: Produto[],
): Oferta {
  const linha: LinhaPlanilha = {
    ...oferta.linhaOrigem,
    PRODUTO: oferta.nome,
    OFERTA: oferta.preco,
    CLUBE: oferta.precoClube,
    LIMITE: oferta.limiteBruto,
  };
  const recalculada = cruzarOferta(
    linha,
    catalogo,
    oferta.nome,
    oferta.excecoes,
    escolha ?? undefined,
  );
  if (!recalculada) return oferta;
  const duvidaEraDoFardo =
    oferta.agrupamentoDetectado === "review" &&
    Boolean(oferta.fardo?.ambiguo) &&
    oferta.motivoAgrupamento === oferta.fardo?.ambiguo;
  const novaDuvida = recalculada.fardo?.ambiguo;
  const { fardoManual: _anterior, ...semEscolha } = recalculada;
  return {
    ...semEscolha,
    ...(oferta.nomeManual ? { nomeManual: oferta.nomeManual } : {}),
    ...(oferta.custoConferido ? { custoConferido: oferta.custoConferido } : {}),
    ...(escolha ? { fardoManual: escolha } : {}),
    ...(oferta.id ? { id: oferta.id } : {}),
    ...(oferta.linhaOrigem ? { linhaOrigem: oferta.linhaOrigem } : {}),
    imagem: oferta.imagem || recalculada.imagem,
    ...(oferta.origemId ? { origemId: oferta.origemId } : {}),
    ...(oferta.nomeOriginal ? { nomeOriginal: oferta.nomeOriginal } : {}),
    ...(oferta.modoAgrupamento ? { modoAgrupamento: oferta.modoAgrupamento } : {}),
    agrupamentoDetectado: novaDuvida
      ? "review"
      : duvidaEraDoFardo
        ? "single"
        : (oferta.agrupamentoDetectado ?? "single"),
    motivoAgrupamento: novaDuvida
      ? novaDuvida
      : duvidaEraDoFardo
        ? "Fardo definido manualmente."
        : (oferta.motivoAgrupamento ?? ""),
    motivoRevisao: recalculada.motivoRevisao || novaDuvida || null,
  };
}

function novoIdOferta(): string {
  return globalThis.crypto?.randomUUID?.() ?? `oferta-${Date.now()}-${Math.random()}`;
}

/** Dá um id às ofertas que ainda não têm (planilha nova, rascunho antigo). */
export function garantirIds<T extends Oferta>(ofertas: T[]): T[] {
  return ofertas.map((oferta) => (oferta.id ? oferta : { ...oferta, id: novoIdOferta() }));
}

/**
 * Uma oferta recalculada (catálogo recarregado) continua sendo a mesma: mantém
 * o id e a linha da planilha de origem. Antes a linha virava um objeto novo e
 * o modal aberto deixava de achar a oferta, descartando cliques sem aviso.
 */
export function manterIdentidade<T extends Oferta>(
  anterior: Pick<Oferta, "id" | "linhaOrigem">,
  nova: T,
): T {
  return {
    ...nova,
    ...(anterior.id ? { id: anterior.id } : {}),
    ...(anterior.linhaOrigem ? { linhaOrigem: anterior.linhaOrigem } : {}),
  };
}

export const MOTIVO_CODIGOS_ALTERADOS =
  "Os códigos mudaram depois da confirmação. Confira e confirme de novo.";

function mesmosCodigosOferta(a: readonly string[], b: readonly string[]): boolean {
  const esquerda = [...new Set(normalizarCodigos([...a]))].sort();
  const direita = [...new Set(normalizarCodigos([...b]))].sort();
  return esquerda.length === direita.length && esquerda.every((c, i) => c === direita[i]);
}

/**
 * Decisão do emanuel (10/12/2026): mudar os códigos de uma oferta já
 * confirmada ("Confirmar códigos" ou "Confirmar revisão") devolve a linha para
 * revisão até ela ser confirmada de novo. A própria confirmação, uma mudança
 * sem códigos novos e ofertas nunca confirmadas passam sem alteração.
 */
export function mudancaComRevisao(atual: Oferta, mudanca: Partial<Oferta>): Partial<Oferta> {
  if (!Object.hasOwn(mudanca, "codigos") || mudanca.codigoRevisadoManualmente === true)
    return mudanca;
  if (!atual.codigoRevisadoManualmente && !atual.revisadoManualmente) return mudanca;
  const codigos = mudanca.codigos ?? [];
  if (mesmosCodigosOferta(atual.codigos, codigos)) return mudanca;
  return {
    ...mudanca,
    codigoRevisadoManualmente: false,
    revisadoManualmente: false,
    motivoRevisao: codigos.length
      ? MOTIVO_CODIGOS_ALTERADOS
      : (mudanca.motivoRevisao ?? MOTIVO_CODIGOS_ALTERADOS),
  };
}

/**
 * `map` que cede a thread a cada `orcamentoMs` de trabalho, para recálculos
 * grandes (rascunho reaberto) não travarem cliques e digitação.
 */
export async function mapearEmLotes<T, R>(
  itens: readonly T[],
  transformar: (item: T, indice: number) => R,
  orcamentoMs = 12,
  signal?: AbortSignal,
): Promise<R[]> {
  const resultado: R[] = [];
  let inicioLote = performance.now();
  for (const [indice, item] of itens.entries()) {
    if (performance.now() - inicioLote >= orcamentoMs) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      inicioLote = performance.now();
    }
    resultado.push(transformar(item, indice));
  }
  return resultado;
}

function processarLinha(linha: LinhaPlanilha, catalogo: Produto[], indice: number): Oferta[] {
  return cruzarLinhaComAgrupamento(linha, catalogo, `linha-${indice}`);
}

export function processarLinhasOfertas(linhas: LinhaPlanilha[], catalogo: Produto[]): Oferta[] {
  return agruparOfertasIrmas(
    linhas.flatMap((linha, indice) => processarLinha(linha, catalogo, indice)),
  );
}

/** Preserva o contrato síncrono e cede a thread entre linhas na importação da UI. */
export async function processarLinhasOfertasEmLotes(
  linhas: LinhaPlanilha[],
  catalogo: Produto[],
  signal?: AbortSignal,
): Promise<Oferta[]> {
  const ofertas: Oferta[] = [];
  for (const [indice, linha] of linhas.entries()) {
    signal?.throwIfAborted();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    ofertas.push(...processarLinha(linha, catalogo, indice));
  }
  return agruparOfertasIrmas(ofertas);
}
/** Códigos válidos por catálogo carregado e modo (Kg/unidade), montados uma vez. */
const codigosPermitidos = new WeakMap<Produto[], Map<boolean, Set<string>>>();
function permitidosNoCatalogo(catalogo: Produto[], porQuilo: boolean): Set<string> {
  let porModo = codigosPermitidos.get(catalogo);
  if (!porModo) {
    porModo = new Map();
    codigosPermitidos.set(catalogo, porModo);
  }
  let permitidos = porModo.get(porQuilo);
  if (!permitidos) {
    permitidos = new Set(catalogo.map((p) => codigoProduto(p, porQuilo)).filter(Boolean));
    porModo.set(porQuilo, permitidos);
  }
  return permitidos;
}
export function validarCodigosNoCatalogo(oferta: Oferta, catalogo: Produto[]): boolean {
  const permitidos = permitidosNoCatalogo(catalogo, oferta.porQuilo);
  const codigos = normalizarCodigos(oferta.codigos);
  return codigos.length > 0 && codigos.every((c) => permitidos.has(c));
}
