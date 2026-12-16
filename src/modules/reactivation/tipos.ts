/**
 * Tipos da aba Reativação.
 *
 * Fluxo: a planilha SEXTA E SÁBADO aberta na aba Ofertas (o rascunho ativo)
 * é cruzada com um lote de planilhas de campanha do Clube (CLUBE FRIOS,
 * CLUBE BEBIDAS, ARROZ/ÓLEO/AÇÚCAR/LEITE...). O preço da sexta/sábado é
 * relâmpago e substitui por dois dias o preço da campanha; depois dele, cada
 * item que também está numa campanha volta ao preço Clube daquela campanha.
 * Todo item da sexta termina com um status explícito: nada é descartado em
 * silêncio e nenhum preço é inventado.
 */
import type { Oferta } from "@/modules/ofertas/processar-ofertas";
import type { PalavraColada } from "@/modules/ofertas/codigos-oferta";

/** Item da planilha de sexta/sábado, como está no rascunho da aba Ofertas. */
export type ItemOfertaSexta = Oferta & { id: string };

/** Uma linha de uma planilha de campanha do Clube. */
export interface RegistroCampanha {
  /** Estável dentro do lote: `<arquivo>#<ordem>`. Usado pela escolha manual. */
  id: string;
  nomeArquivo: string;
  /** Posição do item entre os produtos do arquivo (1 = primeiro). */
  ordemNoArquivo: number;
  /** DESCRICAO como veio da planilha. */
  descricao: string;
  /** PRECO NORMAL. */
  precoNormal: number | null;
  /** PRECO PROMOCIONAL (preço Clube da campanha). */
  precoClube: number | null;
  /** REFERENCIA: limite por cliente, em texto ("LIMITE DE 10 FARDOS POR CPF"). */
  limiteBruto: string;
}

export type SituacaoArquivoCampanha = "lido" | "nao_lido";

/** Resultado da leitura de um arquivo do lote. */
export interface ArquivoCampanha {
  nomeArquivo: string;
  situacao: SituacaoArquivoCampanha;
  /** Motivo quando `nao_lido` (layout não reconhecido, arquivo vazio...). */
  motivo: string | null;
  registros: RegistroCampanha[];
  /** Linhas sem nome de produto, que não viram registro (ex.: linhas em branco). */
  linhasIgnoradas: number;
}

/** Como as palavras do produto (marca, tipo) se relacionam. */
export type RelacaoPalavras =
  /** Mesmas palavras. */
  | "iguais"
  /** A campanha tem só parte das palavras da sexta: é mais genérica e cobre o item. */
  | "campanha_mais_generica"
  /**
   * A campanha tem palavras a mais: pode valer só para uma marca, linha ou
   * sabor que a sexta não nomeia. Nunca é escolhida sozinha.
   */
  | "campanha_mais_especifica";

/** Tamanho (g, ml, un) da sexta em relação à campanha. */
export type RelacaoTamanho =
  | "igual"
  /** Um dos lados não informa tamanho: 330ML e 473ML seriam igualmente possíveis. */
  | "nao_informado"
  /** Listas de tamanhos que se cruzam só em parte. */
  | "parcial";

/** Variantes (ZERO, COM GÁS, INTEGRAL...) da sexta em relação à campanha. */
export type RelacaoVariante =
  | "igual"
  /** A campanha cobre todas as variantes da sexta (campanha TRAD E ZERO, sexta ZERO). */
  | "coberta"
  /** A campanha cobre só parte das variantes da sexta (ou não nomeia nenhuma). */
  | "parcial";

/** Um registro de campanha que pode ser o mesmo produto do item da sexta. */
export interface CandidatoCampanha {
  registro: RegistroCampanha;
  palavras: RelacaoPalavras;
  tamanho: RelacaoTamanho;
  variante: RelacaoVariante;
  /** Palavras, tamanho e variante batem sem dúvida. */
  confiavel: boolean;
}

/** Mesmo produto em outro tamanho ou variante: só aparece como dica no "Só sexta". */
export interface QuaseCandidato {
  registro: RegistroCampanha;
  motivo: string;
}

/**
 * Como o registro foi achado. "palavra_colada": só bateu depois de ler a
 * marca grudada a outra palavra ("NEWBRAZ" = "RAPNEWBRAZ"), mesma regra da
 * aba Ofertas.
 */
export type TipoCorrespondencia = "exata" | "normalizada" | "palavra_colada" | "manual";

/** O que o cruzamento achou para um item, antes de conferir preço e código. */
export type ResultadoCruzamento =
  | {
      tipo: "encontrado";
      registro: RegistroCampanha;
      correspondencia: Exclude<TipoCorrespondencia, "manual">;
      /** O mesmo produto com o mesmo preço em outros arquivos do lote. */
      repetidos: RegistroCampanha[];
      /** Palavras da sexta lidas como outra palavra do lote (vazio se nenhuma). */
      palavrasColadas: PalavraColada[];
    }
  | { tipo: "ambiguo"; candidatos: CandidatoCampanha[]; motivos: string[] }
  | { tipo: "nenhum"; quaseCandidatos: QuaseCandidato[] };

/** Status final de cada item da sexta na aba Reativação. */
export type StatusReativacao =
  /** Um registro, preço Clube válido e código de produto: vai para o Clube. */
  | "pronto"
  /** Vários candidatos, preços diferentes ou cobertura parcial: o usuário escolhe. */
  | "ambiguo"
  /** Registro achado, mas o preço da campanha falta ou não passa na conferência. */
  | "preco_invalido"
  /** Registro e preço válidos, mas o item da sexta está sem código na aba Ofertas. */
  | "sem_codigo"
  /** Nenhum registro no lote: o item entrou só na sexta/sábado. */
  | "so_sexta";

export const STATUS_REATIVACAO: readonly StatusReativacao[] = [
  "pronto",
  "ambiguo",
  "preco_invalido",
  "sem_codigo",
  "so_sexta",
];

/** Problema que impede usar o preço Clube da campanha. */
export type ProblemaPreco =
  | "sem_preco_clube"
  | "sem_preco_normal"
  | "clube_nao_menor_que_normal"
  | "clube_abaixo_do_minimo"
  | "preco_por_fracao";

/** Resultado da conferência do preço do registro escolhido. */
export type PrecoReativacao =
  | { valido: true; precoNormal: number; precoClube: number; avisos: string[] }
  | { valido: false; problemas: ProblemaPreco[]; motivos: string[] };

/** Decisões manuais da aba, por id do item da sexta. */
export interface DecisoesReativacao {
  /** Registro escolhido pelo usuário para um item ambíguo (ou para trocar o achado). */
  escolhas: Record<string, string>;
  /** Itens "Só sexta" marcados como tratados: continuam fora da exportação. */
  tratados: string[];
  /**
   * "Custo conferido" por item: guarda códigos + preço Clube conferidos, como
   * na aba Ofertas. Se um deles mudar, o aviso de custo volta.
   */
  custosConferidos: Record<string, string>;
  /**
   * Código com dúvida confirmado nesta aba, por item: guarda os códigos
   * confirmados. Se o código do item mudar, a confirmação deixa de valer.
   */
  codigosConfirmados: Record<string, string>;
}

/**
 * De onde vêm os itens da sexta/sábado: a planilha enviada direto nesta aba
 * (já cruzada com o catálogo) ou o rascunho ativo da aba Ofertas.
 */
export type FonteSexta =
  { tipo: "arquivo"; nomeArquivo: string; itens: ItemOfertaSexta[] } | { tipo: "ofertas" };

/** Uma linha da tabela da aba Reativação. */
export interface LinhaReativacao {
  item: ItemOfertaSexta;
  status: StatusReativacao;
  /** Registro usado no preço (achado ou escolhido); `null` em "Só sexta" e "Ambíguo". */
  registro: RegistroCampanha | null;
  correspondencia: TipoCorrespondencia | null;
  repetidos: RegistroCampanha[];
  candidatos: CandidatoCampanha[];
  quaseCandidatos: QuaseCandidato[];
  preco: PrecoReativacao | null;
  /** Por que a linha não está pronta (vazio quando está). */
  motivos: string[];
  /** Avisos que não bloqueiam (ex.: Clube da campanha abaixo do preço da sexta). */
  avisos: string[];
  /** "Só sexta" marcado como tratado pelo usuário. */
  tratado: boolean;
  /**
   * O código veio do cruzamento automático com o catálogo com dúvida (nota
   * baixa ou motivo de revisão) e ninguém o conferiu: a linha não exporta até
   * o código ser confirmado.
   */
  codigoComDuvida: boolean;
  /**
   * Custo cadastrado acima do preço Clube da campanha, ainda não conferido.
   * Mesma regra da aba Ofertas: a exportação espera a conferência.
   */
  custoAcima: boolean;
}

export type ContagemStatus = Record<StatusReativacao, number>;
