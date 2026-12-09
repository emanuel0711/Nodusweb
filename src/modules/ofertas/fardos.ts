/**
 * Regras de fardos de bebidas.
 *
 * Há dois jeitos de um fardo existir no catálogo:
 *
 * 1. **Fardo aberto**: o catálogo só tem a unidade avulsa (lata, garrafa).
 *    Um limite em fardos é convertido em unidades pelo multiplicador padrão
 *    de {@link unidadesPorFardo} (Refri 2L = 8, Refri 3L = 6, Refri 200ml = 12,
 *    Lata = 12, Powerade = 6, Chopp 1L = 6).
 *
 * 2. **Fardo fechado**: o catálogo cadastra o fardo inteiro como um único SKU
 *    ("CERV BRAHMA LT 350ML FD C/12", "COCA COLA 350ML PACK C/6").
 *    Nesse caso **1 fardo = 1 und**: o fardo não é dividido em latas e o limite
 *    não é multiplicado, mesmo que a descrição cite a quantidade interna.
 *
 * {@link selecionarComFardos} escolhe entre os dois sem misturá-los: uma oferta
 * avulsa não recebe o código do fardo fechado e uma oferta de fardo só usa
 * unidades avulsas quando o catálogo não tem o fardo fechado. Quando o catálogo
 * não confirma a leitura com segurança, o resultado traz `ambiguo` e a linha vai
 * para "Revisar separação".
 *
 * As regras só valem para bebidas; outros produtos seguem a seleção normal.
 *
 * **Escolha manual** ({@link FardoManual}): quando a regra automática não serve
 * (ex.: cerveja 350ml em fardo de 24 em vez de 12, ou um fardo que deve ser
 * tratado como fechado), o usuário escolhe na tabela. A escolha fica gravada na
 * oferta, vence as heurísticas e é reaplicada sempre que a linha é recalculada
 * (reabrir o rascunho, reagrupar).
 */
import { normalizarTexto } from "@/shared/texto";
import type { Produto } from "@/modules/catalogo/catalogo";
import { selecionarCodigosOferta, type SelecaoCodigos } from "./codigos-oferta";
import { unidadesPorFardo } from "./regras-oferta";

export { unidadesPorFardo };

/** Como a oferta foi resolvida em relação a fardos. */
export interface InfoFardo {
  /** "fechado": o SKU é o fardo inteiro. "avulso": o SKU é a unidade solta. */
  tipo: "fechado" | "avulso";
  /** Quantas unidades do sistema um fardo do limite representa (1 no fardo fechado). */
  unidadesPorFardo: number;
  /** Quantidade física dentro do fardo, quando a oferta ou o catálogo informa. */
  quantidadeInterna: number | null;
  /** Motivo para revisão quando o catálogo não confirma a leitura com segurança. */
  ambiguo?: string;
  /** Verdadeiro quando a leitura veio da escolha manual do usuário. */
  manual?: boolean;
}

/** Escolha manual do usuário para o fardo de uma oferta. */
export type FardoManual =
  /** O SKU é o fardo inteiro: 1 fardo = 1 und, sem multiplicar o limite. */
  | { modo: "fechado" }
  /** O fardo é aberto em unidades avulsas; `unidades` substitui o multiplicador padrão. */
  | { modo: "avulso"; unidades?: number };

const PALAVRAS_BEBIDA =
  /\b(?:refrig|refri|refrigerante|refrigerantes|cerv|cerveja|cervejas|chopp|chope|agua|suco|energetico|isotonico|powerade|gatorade|tonica|refresco|bebida|coca|guarana|pepsi|fanta|sprite|kuat|brahma|skol|heineken|antarctica|itaipava|budweiser|amstel|stella)\b/;
// "LATA"/"LT" também embala milho, atum e leite condensado: só conta como
// bebida quando o texto traz volume (350ML, 2L), nunca peso (1,7KG, 395G).
const LATA = /\b(?:lata|latas|lt)\b/;
const VOLUME = /\d(?:[.,]\d+)?\s*(?:ml|l)\b/i;
const PESO = /\d(?:[.,]\d+)?\s*(?:g|gr|kg)\b/i;

/** Verdadeiro quando o texto descreve uma bebida, onde as regras de fardo se aplicam. */
export function ehBebida(texto: string): boolean {
  const normalizado = normalizarTexto(texto);
  if (PALAVRAS_BEBIDA.test(normalizado)) return true;
  return LATA.test(normalizado) && VOLUME.test(texto) && !PESO.test(texto);
}

const QTD = String.raw`(\d{1,2})`;
const UNIDADES = String.raw`(?:un|und|unds|unid|unidades|latas|garrafas|garrafinhas)`;
/** Expressões de fardo no texto original, com a quantidade no primeiro grupo quando houver. */
const EXPRESSOES_FARDO: RegExp[] = [
  new RegExp(
    String.raw`\b(?:fd|fardo|fardos|pack|pck|engradado|cx|caixa)\b\.?\s*(?:com|c\s*\/|c|de)?\s*${QTD}\s*${UNIDADES}?(?=\s|$|[^\p{L}\d])`,
    "giu",
  ),
  new RegExp(String.raw`\bc\s*\/\s*${QTD}\s*${UNIDADES}?(?=\s|$|[^\p{L}\d])`, "giu"),
  new RegExp(String.raw`\b${QTD}\s*x\s*(?=\d+(?:[.,]\d+)?\s*(?:ml|l)\b)`, "giu"),
  new RegExp(String.raw`\b(?:com\s+)?${QTD}\s*${UNIDADES}(?=\s|$|[^\p{L}\d])`, "giu"),
  /\b(?:fd|fardo|fardos|pack|engradado)\b\.?/giu,
];

/**
 * Lê se o texto declara um fardo e quantas unidades ele tem.
 * "FARDO BRAHMA 350ML C/12" → { quantidade: 12 }; "FD COCA 2L" → { quantidade: null };
 * "COCA COLA LATA 350ML" → null.
 */
export function fardoDeclarado(texto: string): { quantidade: number | null } | null {
  if (!ehBebida(texto)) return null;
  let encontrado = false;
  let quantidade: number | null = null;
  for (const expressao of EXPRESSOES_FARDO) {
    for (const m of texto.matchAll(expressao)) {
      encontrado = true;
      const numero = Number(m[1]);
      if (quantidade == null && Number.isInteger(numero) && numero > 1) quantidade = numero;
    }
  }
  return encontrado ? { quantidade } : null;
}

/** Remove as expressões de fardo, mantendo marca, sabor e volume para o matching. */
export function semFardo(texto: string): string {
  let resultado = texto;
  for (const expressao of EXPRESSOES_FARDO) resultado = resultado.replace(expressao, " ");
  return resultado.replace(/\s+/g, " ").trim();
}

interface IndiceFardos {
  avulsos: Produto[];
  /** Fardos fechados com a descrição sem a expressão de fardo, para comparar marca e volume. */
  fechados: Produto[];
  quantidade: Map<Produto, number | null>;
  original: Map<Produto, Produto>;
  porQuantidade: Map<number, Produto[]>;
}

const indices = new WeakMap<Produto[], IndiceFardos>();

function indiceDeFardos(catalogo: Produto[]): IndiceFardos {
  const existente = indices.get(catalogo);
  if (existente) return existente;
  const indice: IndiceFardos = {
    avulsos: [],
    fechados: [],
    quantidade: new Map(),
    original: new Map(),
    porQuantidade: new Map(),
  };
  for (const produto of catalogo) {
    const descricao = produto.description ?? "";
    const fardo = fardoDeclarado(descricao);
    if (!fardo) {
      indice.avulsos.push(produto);
      continue;
    }
    const virtual = { ...produto, description: semFardo(descricao) };
    indice.fechados.push(virtual);
    indice.quantidade.set(virtual, fardo.quantidade);
    indice.original.set(virtual, produto);
  }
  indices.set(catalogo, indice);
  return indice;
}

function fechadosComQuantidade(indice: IndiceFardos, quantidade: number | null): Produto[] {
  if (quantidade == null) return indice.fechados;
  let lista = indice.porQuantidade.get(quantidade);
  if (!lista) {
    lista = indice.fechados.filter((p) => {
      const q = indice.quantidade.get(p);
      return q == null || q === quantidade;
    });
    indice.porQuantidade.set(quantidade, lista);
  }
  return lista;
}

/** Troca os produtos virtuais (sem a expressão de fardo) pelos cadastros reais. */
function comProdutosOriginais(selecao: SelecaoCodigos, indice: IndiceFardos): SelecaoCodigos {
  const original = (p: Produto) => indice.original.get(p) ?? p;
  const produtos = selecao.produtos.map(original);
  const candidatos = selecao.candidatos?.map(original);
  const descricaoPorCodigo = new Map(
    [...(candidatos ?? []), ...produtos].map((p) => [p.ean ?? "", p.description] as const),
  );
  const decisoes = selecao.decisoesPorCodigo
    ? Object.fromEntries(
        Object.entries(selecao.decisoesPorCodigo).map(([codigo, decisao]) => [
          codigo,
          { ...decisao, nome: descricaoPorCodigo.get(codigo) ?? decisao.nome },
        ]),
      )
    : undefined;
  return {
    ...selecao,
    produtos,
    ...(candidatos ? { candidatos } : {}),
    ...(decisoes ? { decisoesPorCodigo: decisoes } : {}),
  };
}

function quantidadeDosSelecionados(selecao: SelecaoCodigos, indice: IndiceFardos): number | null {
  const quantidades = new Set(
    selecao.produtos.map(
      (p) =>
        fardoDeclarado(indice.original.get(p)?.description ?? p.description ?? "")?.quantidade ??
        null,
    ),
  );
  return quantidades.size === 1 ? [...quantidades][0]! : null;
}

/**
 * Seleciona os códigos de uma oferta de bebida respeitando fardos fechados e avulsos.
 * Para produtos que não são bebida, ou vendidos por quilo, é a seleção normal.
 */
export function selecionarComFardos(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][] = [],
  preco: number | null = null,
  manual?: FardoManual,
): { selecao: SelecaoCodigos; fardo: InfoFardo | null } {
  const normal = () => selecionarCodigosOferta(nome, catalogo, porQuilo, excecoes, preco);
  if (porQuilo || (!ehBebida(nome) && !manual)) return { selecao: normal(), fardo: null };

  const indice = indiceDeFardos(catalogo);
  const declarado = fardoDeclarado(nome);
  const nomeLimpo = semFardo(nome);
  const selecionarFechados = (quantidade: number | null) => {
    const lista = fechadosComQuantidade(indice, quantidade);
    if (!lista.length) return null;
    const selecao = selecionarCodigosOferta(nomeLimpo, lista, false, excecoes, preco);
    return selecao.codigos.length ? comProdutosOriginais(selecao, indice) : null;
  };

  if (manual) return selecionarComEscolhaManual(manual);

  /** A escolha do usuário vence as heurísticas; só pede revisão se o catálogo não tiver o que foi escolhido. */
  function selecionarComEscolhaManual(escolha: FardoManual): {
    selecao: SelecaoCodigos;
    fardo: InfoFardo;
  } {
    const quantidadeDeclarada = declarado?.quantidade ?? null;
    if (escolha.modo === "fechado") {
      const fechado = selecionarFechados(quantidadeDeclarada) ?? selecionarFechados(null);
      if (fechado)
        return {
          selecao: fechado,
          fardo: {
            tipo: "fechado",
            unidadesPorFardo: 1,
            quantidadeInterna: quantidadeDeclarada ?? quantidadeDosSelecionados(fechado, indice),
            manual: true,
          },
        };
      const avulso = selecionarCodigosOferta(nomeLimpo, indice.avulsos, false, excecoes, preco);
      return {
        selecao: avulso.codigos.length ? avulso : normal(),
        fardo: {
          tipo: "fechado",
          unidadesPorFardo: 1,
          quantidadeInterna: quantidadeDeclarada,
          manual: true,
          ambiguo:
            "Você escolheu fardo fechado, mas o catálogo não tem o fardo cadastrado como um produto. Confira o código.",
        },
      };
    }
    const avulso = selecionarCodigosOferta(nomeLimpo, indice.avulsos, false, excecoes, preco);
    return {
      selecao: avulso.codigos.length ? avulso : normal(),
      fardo: {
        tipo: "avulso",
        unidadesPorFardo: escolha.unidades ?? quantidadeDeclarada ?? unidadesPorFardo(nome),
        quantidadeInterna: escolha.unidades ?? quantidadeDeclarada,
        manual: true,
      },
    };
  }

  if (declarado) {
    // 1º: o fardo fechado com a mesma quantidade — 1 fardo = 1 und.
    const fechado = selecionarFechados(declarado.quantidade);
    if (fechado)
      return {
        selecao: fechado,
        fardo: {
          tipo: "fechado",
          unidadesPorFardo: 1,
          quantidadeInterna: declarado.quantidade ?? quantidadeDosSelecionados(fechado, indice),
        },
      };
    // 2º: o catálogo só tem a unidade avulsa — o fardo é aberto e o limite é multiplicado.
    const avulso = selecionarCodigosOferta(nomeLimpo, indice.avulsos, false, excecoes, preco);
    if (avulso.codigos.length) {
      const outroFardo = declarado.quantidade != null ? selecionarFechados(null) : null;
      const padrao = unidadesPorFardo(nome);
      return {
        selecao: avulso,
        fardo: {
          tipo: "avulso",
          unidadesPorFardo: declarado.quantidade ?? padrao,
          quantidadeInterna: declarado.quantidade,
          ...(outroFardo
            ? {
                ambiguo: `A oferta cita fardo com ${declarado.quantidade} unidades, mas o catálogo tem o fardo fechado com outra quantidade. Confira se a oferta é do fardo ou da unidade.`,
              }
            : declarado.quantidade != null && declarado.quantidade !== padrao
              ? {
                  ambiguo: `A oferta cita fardo com ${declarado.quantidade} unidades e o padrão deste produto é ${padrao}. Confira o limite.`,
                }
              : {}),
        },
      };
    }
    return { selecao: normal(), fardo: null };
  }

  // Oferta avulsa: nunca usa o fardo fechado quando existe a unidade solta.
  const avulso = selecionarCodigosOferta(nome, indice.avulsos, false, excecoes, preco);
  if (avulso.codigos.length)
    return {
      selecao: avulso,
      fardo: { tipo: "avulso", unidadesPorFardo: unidadesPorFardo(nome), quantidadeInterna: null },
    };
  const fechado = selecionarFechados(null);
  if (fechado)
    return {
      selecao: fechado,
      fardo: {
        tipo: "fechado",
        unidadesPorFardo: 1,
        quantidadeInterna: quantidadeDosSelecionados(fechado, indice),
        ambiguo:
          "A oferta não cita fardo, mas o catálogo só tem o fardo fechado deste produto. Confira se a oferta é do fardo inteiro.",
      },
    };
  return { selecao: avulso, fardo: null };
}
