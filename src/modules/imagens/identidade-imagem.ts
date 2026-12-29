import { normalizarTexto } from "@/shared/texto";
import { equivalentesImagem } from "./consulta-imagem";

export type EstadoDimensaoIdentidade = "MATCH" | "CONFLICT" | "UNKNOWN";
export type EstadoIdentidadeImagem = "COMPATIBLE" | "UNKNOWN" | "CONTRADICTORY";

export type DimensaoIdentidadeImagem =
  | "marca"
  | "familia"
  | "medida"
  | "variante"
  | "sabor"
  | "embalagem"
  | "apresentacao"
  | "multipack";

export interface ComparacaoDimensaoIdentidade {
  estado: EstadoDimensaoIdentidade;
  alvo: string[];
  candidato: string[];
  originaisAlvo: string[];
  originaisCandidato: string[];
  explicitoAlvo: boolean;
  explicitoCandidato: boolean;
  confiancaAlvo: "HIGH" | "MEDIUM" | "NONE";
  confiancaCandidato: "HIGH" | "MEDIUM" | "NONE";
}

export interface DiagnosticoIdentidadeImagem {
  estado: EstadoIdentidadeImagem;
  motivo: "ean_exato" | "conflito_explicito" | "metadados_incompletos" | "compativel";
  dimensoes: Record<DimensaoIdentidadeImagem, ComparacaoDimensaoIdentidade>;
  conflitos: DimensaoIdentidadeImagem[];
}

type MedidaNormalizada = {
  tipo: "massa" | "volume";
  valor: number;
  unidade: "g" | "ml";
  original: string;
};

type IdentidadeExtraida = {
  marca: string[];
  familia: string[];
  medidas: MedidaNormalizada[];
  variante: string[];
  sabor: string[];
  embalagem: string[];
  apresentacao: string[];
  multipack: string[];
};

const FAMILIAS: Array<{ nome: string; aliases: string[] }> = [
  { nome: "leite_condensado", aliases: ["leite condensado", "leite cond"] },
  { nome: "leite_uht", aliases: ["leite uht", "leite longa vida", "leite"] },
  { nome: "lava_roupas", aliases: ["lava roupas", "sabao para roupas", "sabao"] },
  { nome: "energetico", aliases: ["energy drink", "energetico"] },
  { nome: "refrigerante", aliases: ["refrigerante", "refri"] },
  { nome: "amaciante", aliases: ["amaciante"] },
  { nome: "shampoo", aliases: ["shampoo", "xampu"] },
  { nome: "cerveja", aliases: ["cerveja"] },
  { nome: "pizza", aliases: ["pizza"] },
  { nome: "cafe", aliases: ["cafe"] },
  { nome: "detergente", aliases: ["detergente"] },
  { nome: "biscoito", aliases: ["biscoito", "bolacha"] },
  { nome: "suco", aliases: ["suco", "nectar"] },
  { nome: "iogurte", aliases: ["iogurte"] },
  { nome: "massa", aliases: ["macarrao", "massa"] },
];

const VARIANTES: Record<string, string[]> = {
  zero: ["zero", "zero acucar", "sem acucar"],
  tradicional: ["tradicional", "trad"],
  integral: ["integral", "inte"],
  semidesnatado: ["semidesnatado", "semi desnatado", "semi desn"],
  desnatado: ["desnatado", "desn"],
  light: ["light"],
  diet: ["diet"],
  original: ["original"],
};

const SABORES = new Set([
  "baunilha",
  "carne",
  "catupiry",
  "chocolate",
  "coco",
  "costela",
  "frango",
  "laranja",
  "limao",
  "lombo",
  "morango",
  "pessego",
  "tradicional",
  "uva",
]);

const EMBALAGENS: Record<string, string[]> = {
  vacuo: ["vacuo"],
  almofada: ["almofada", "pillow"],
  // Saco e sachê contam como a mesma embalagem ("SC" do ERP serve aos dois).
  sache: ["sache", "sachê", "sachet", "saco"],
};

const APRESENTACOES: Record<string, string[]> = {
  po: ["em po", "po"],
  liquido: ["liquido", "liquida"],
  lata: ["lata"],
  garrafa: ["garrafa", "pet"],
  pote: ["pote"],
  bandeja: ["bandeja", "bdj"],
};

const TERMOS_NAO_MARCA = new Set([
  "produto",
  "embalagem",
  "fundo",
  "branco",
  "com",
  "sem",
  "de",
  "da",
  "do",
  "para",
  "un",
  "und",
  "unidade",
  "unidades",
  "pack",
  "kit",
  "fardo",
  "caixa",
  "cx",
  "grama",
  "gramas",
  "litro",
  "litros",
  "kg",
  "g",
  "gr",
  "ml",
  "l",
  "lt",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "imagem",
  "image",
  "images",
  "cdn",
  "products",
]);

const MEDIDA = /(\d+(?:[.,]\d+)?)\s*(kg|quilos?|g|gr|gramas?|ml|l|lt|litros?)\b/gi;
const MULTIPACK =
  /\b(?:pack|kit|fardo|caixa|cx)\s*(?:com|de)?\s*(\d+)\b|\b(\d+)\s*(?:un|und|unidades|latas|garrafas)\b/gi;

function textoCandidato(titulo: string, url: string): string {
  let caminho = "";
  try {
    caminho = decodeURIComponent(new URL(url).pathname);
  } catch {
    try {
      caminho = decodeURIComponent(url);
    } catch {
      caminho = url;
    }
  }
  return `${titulo} ${caminho}`;
}

function extrairMedidas(texto: string): MedidaNormalizada[] {
  const medidas: MedidaNormalizada[] = [];
  for (const correspondencia of texto.matchAll(MEDIDA)) {
    const numero = Number((correspondencia[1] ?? "").replace(",", "."));
    const unidade = normalizarTexto(correspondencia[2] ?? "");
    if (!Number.isFinite(numero) || numero <= 0) continue;
    const massa = ["kg", "quilo", "quilos", "g", "gr", "grama", "gramas"].includes(unidade);
    medidas.push({
      tipo: massa ? "massa" : "volume",
      valor:
        massa && ["kg", "quilo", "quilos"].includes(unidade)
          ? numero * 1000
          : !massa && ["l", "lt", "litro", "litros"].includes(unidade)
            ? numero * 1000
            : numero,
      unidade: massa ? "g" : "ml",
      original: correspondencia[0],
    });
  }
  return medidas.filter(
    (medida, indice, lista) =>
      lista.findIndex(
        (outra) => outra.tipo === medida.tipo && Math.abs(outra.valor - medida.valor) < 0.001,
      ) === indice,
  );
}

function extrairMapa(textoNormalizado: string, mapa: Record<string, string[]>): string[] {
  return Object.entries(mapa)
    .filter(([, aliases]) =>
      aliases.some((alias) =>
        new RegExp(`\\b${normalizarTexto(alias).replace(/\s+/g, "\\s+")}\\b`).test(
          textoNormalizado,
        ),
      ),
    )
    .map(([nome]) => nome);
}

function extrairFamilia(textoNormalizado: string): string[] {
  const encontrada = FAMILIAS.find(({ aliases }) =>
    aliases.some((alias) =>
      new RegExp(`\\b${normalizarTexto(alias).replace(/\s+/g, "\\s+")}\\b`).test(textoNormalizado),
    ),
  );
  return encontrada ? [encontrada.nome] : [];
}

/** O texto cita a família em qualquer posição ("Biscoito de Leite" cita leite e biscoito). */
export function citaFamilia(texto: string, familia: string): boolean {
  const aliases = FAMILIAS.find(({ nome }) => nome === familia)?.aliases ?? [];
  return extrairMapa(normalizarTexto(texto), { [familia]: aliases }).length > 0;
}

function extrairMultipack(texto: string): string[] {
  const quantidades: string[] = [];
  for (const correspondencia of texto.matchAll(MULTIPACK)) {
    const quantidade = Number(correspondencia[1] ?? correspondencia[2]);
    if (Number.isInteger(quantidade) && quantidade > 1) quantidades.push(String(quantidade));
  }
  return [...new Set(quantidades)];
}

function removerExpressoes(texto: string, expressoes: string[]): string {
  let resultado = texto;
  for (const expressao of [...expressoes].sort((a, b) => b.length - a.length)) {
    const normalizada = normalizarTexto(expressao);
    if (!normalizada) continue;
    resultado = resultado.replace(
      new RegExp(`\\b${normalizada.replace(/\s+/g, "\\s+")}\\b`, "g"),
      " ",
    );
  }
  return resultado;
}

function extrairMarca(
  textoOriginal: string,
  identidade: Omit<IdentidadeExtraida, "marca">,
): string[] {
  const primeiraMedida = new RegExp(MEDIDA.source, "i").exec(textoOriginal);
  const prefixoComercial =
    primeiraMedida?.index != null ? textoOriginal.slice(0, primeiraMedida.index) : textoOriginal;
  let texto = normalizarTexto(prefixoComercial.replace(MULTIPACK, " ")).replace(/\b\d+\b/g, " ");
  const aliasesFamilia = FAMILIAS.flatMap((familia) => familia.aliases);
  const expressoes = [
    ...aliasesFamilia,
    ...Object.values(VARIANTES).flat(),
    ...Object.values(EMBALAGENS).flat(),
    ...Object.values(APRESENTACOES).flat(),
    ...SABORES,
    ...identidade.familia,
  ];
  texto = removerExpressoes(texto, expressoes);
  const tokens = [
    ...new Set(
      texto
        .split(/\s+/)
        .filter(Boolean)
        .filter((token) => !TERMOS_NAO_MARCA.has(token)),
    ),
  ];
  return tokens.length > 0 && tokens.length <= 4 ? tokens : [];
}

function extrairIdentidade(texto: string): IdentidadeExtraida {
  const normalizado = normalizarTexto(texto);
  const medidas = extrairMedidas(texto);
  const familia = extrairFamilia(normalizado);
  const variante = extrairMapa(normalizado, VARIANTES);
  const sabor = [...SABORES].filter((item) => new RegExp(`\\b${item}\\b`).test(normalizado));
  const embalagem = extrairMapa(normalizado, EMBALAGENS);
  const apresentacao = extrairMapa(normalizado, APRESENTACOES);
  const multipack = extrairMultipack(texto);
  const parcial = { familia, medidas, variante, sabor, embalagem, apresentacao, multipack };
  return { ...parcial, marca: extrairMarca(texto, parcial) };
}

function serializarMedidas(medidas: MedidaNormalizada[]): string[] {
  return medidas.map((medida) => `${medida.valor}${medida.unidade}`);
}

function mesmosValores(alvo: string[], candidato: string[]): boolean {
  return alvo.length === candidato.length && alvo.every((valor) => candidato.includes(valor));
}

function compararListas(
  alvo: string[],
  candidato: string[],
  confianca: "HIGH" | "MEDIUM" = "HIGH",
  opcoes?: {
    originaisAlvo?: string[];
    originaisCandidato?: string[];
    explicitoAlvo?: boolean;
    explicitoCandidato?: boolean;
  },
): ComparacaoDimensaoIdentidade {
  const explicitoAlvo = opcoes?.explicitoAlvo ?? alvo.length > 0;
  const explicitoCandidato = opcoes?.explicitoCandidato ?? candidato.length > 0;
  const base = {
    alvo,
    candidato,
    originaisAlvo: opcoes?.originaisAlvo ?? alvo,
    originaisCandidato: opcoes?.originaisCandidato ?? candidato,
    explicitoAlvo,
    explicitoCandidato,
    confiancaAlvo: alvo.length ? confianca : ("NONE" as const),
    confiancaCandidato: candidato.length ? confianca : ("NONE" as const),
  };
  if (!alvo.length || !candidato.length) return { estado: "UNKNOWN", ...base };
  return {
    estado: mesmosValores(alvo, candidato) ? "MATCH" : "CONFLICT",
    ...base,
  };
}

function compararMarca(alvo: string[], candidato: string[]): ComparacaoDimensaoIdentidade {
  const base = compararListas(alvo, candidato, "MEDIUM");
  if (!alvo.length || !candidato.length) return base;
  const alvoTexto = alvo.join(" ");
  const candidatoTexto = candidato.join(" ");
  const corresponde =
    alvoTexto === candidatoTexto ||
    (alvo.length === 1 && candidato.includes(alvo[0]!)) ||
    (candidato.length === 1 && alvo.includes(candidato[0]!));
  return { ...base, estado: corresponde ? "MATCH" : "CONFLICT" };
}

/** Marca do produto e marcas conhecidas do catálogo (`lexico-marcas.ts`). */
export interface OpcoesIdentidadeImagem {
  marca?: readonly string[];
  marcasConhecidas?: ReadonlySet<string>;
}

function palavrasDoTexto(texto: string): Set<string> {
  return new Set(
    normalizarTexto(texto)
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );
}

/**
 * Comparação de marca pelo léxico do catálogo. Bate quando alguma palavra da
 * marca aparece no nome ou endereço achado. Só conflita quando o achado traz
 * outra marca conhecida, que não está na descrição do produto; sem marca
 * nenhuma no achado, fica desconhecida (vai para revisão).
 */
function compararMarcaPorLexico(
  descricaoProduto: string,
  textoAchado: string,
  marca: readonly string[],
  marcasConhecidas: ReadonlySet<string>,
): ComparacaoDimensaoIdentidade {
  const palavrasAchado = palavrasDoTexto(textoAchado);
  const palavrasProduto = palavrasDoTexto(descricaoProduto);
  const outrasMarcas = [...palavrasAchado].filter(
    (token) => marcasConhecidas.has(token) && !palavrasProduto.has(token),
  );
  const presentes = marca.filter((token) => palavrasAchado.has(token));
  const alvo = [...marca];
  const candidato = presentes.length ? presentes : outrasMarcas;
  const base = compararListas(alvo, candidato, "MEDIUM");
  if (!alvo.length || !candidato.length) return base;
  return { ...base, estado: presentes.length ? "MATCH" : "CONFLICT" };
}

/** Palavras que não descrevem o produto (embalagem, conectivos, unidades). */
const FORA_DOS_DESCRITORES = new Set([
  ...TERMOS_NAO_MARCA,
  "bandeja",
  "dos",
  "das",
  "garrafa",
  "lata",
  "pet",
  "pote",
  "sache",
  "vidro",
]);

/**
 * Palavras do produto que o achado não traz. Aceita abreviação de um lado e
 * palavra inteira do outro ("hidrat" e "hidratacao").
 */
export function descritoresAusentes(descricaoProduto: string, textoAchado: string): string[] {
  const achado = [...palavrasDoTexto(textoAchado)];
  const presente = (palavra: string) =>
    equivalentesImagem(palavra).some((forma) =>
      achado.some(
        (outra) => outra.startsWith(forma) || (outra.length >= 4 && forma.startsWith(outra)),
      ),
    );
  return [...palavrasDoTexto(descricaoProduto)].filter(
    (palavra) =>
      palavra.length >= 3 &&
      !/\d/.test(palavra) &&
      !FORA_DOS_DESCRITORES.has(palavra) &&
      !presente(palavra),
  );
}

function compararMedidas(
  alvo: MedidaNormalizada[],
  candidato: MedidaNormalizada[],
): ComparacaoDimensaoIdentidade {
  const alvoSerializado = serializarMedidas(alvo);
  const candidatoSerializado = serializarMedidas(candidato);
  if (!alvo.length || !candidato.length) {
    return compararListas(alvoSerializado, candidatoSerializado, "HIGH", {
      originaisAlvo: alvo.map((medida) => medida.original),
      originaisCandidato: candidato.map((medida) => medida.original),
    });
  }
  const corresponde = alvo.some((medidaAlvo) =>
    candidato.some(
      (medidaCandidato) =>
        medidaAlvo.tipo === medidaCandidato.tipo &&
        Math.abs(medidaAlvo.valor - medidaCandidato.valor) < 0.001,
    ),
  );
  return {
    ...compararListas(alvoSerializado, candidatoSerializado, "HIGH", {
      originaisAlvo: alvo.map((medida) => medida.original),
      originaisCandidato: candidato.map((medida) => medida.original),
    }),
    estado: corresponde ? "MATCH" : "CONFLICT",
  };
}

export function analisarIdentidadeImagem(
  descricaoProduto: string,
  tituloCandidato: string,
  urlCandidato: string,
  eanExato: boolean,
  opcoes: OpcoesIdentidadeImagem = {},
): DiagnosticoIdentidadeImagem {
  const alvo = extrairIdentidade(descricaoProduto);
  const textoAchado = textoCandidato(tituloCandidato, urlCandidato);
  const candidato = extrairIdentidade(textoAchado);
  const dimensoes: DiagnosticoIdentidadeImagem["dimensoes"] = {
    marca: opcoes.marcasConhecidas
      ? compararMarcaPorLexico(
          descricaoProduto,
          textoAchado,
          opcoes.marca ?? [],
          opcoes.marcasConhecidas,
        )
      : compararMarca(alvo.marca, candidato.marca),
    familia: compararListas(alvo.familia, candidato.familia),
    medida: compararMedidas(alvo.medidas, candidato.medidas),
    variante: compararListas(alvo.variante, candidato.variante, "MEDIUM"),
    sabor: compararListas(alvo.sabor, candidato.sabor, "MEDIUM"),
    embalagem: compararListas(alvo.embalagem, candidato.embalagem),
    apresentacao: compararListas(alvo.apresentacao, candidato.apresentacao, "MEDIUM"),
    multipack: compararListas(
      alvo.multipack.length ? alvo.multipack : ["1"],
      candidato.multipack.length ? candidato.multipack : ["1"],
      "HIGH",
      {
        explicitoAlvo: alvo.multipack.length > 0,
        explicitoCandidato: candidato.multipack.length > 0,
      },
    ),
  };

  if (eanExato) {
    return { estado: "COMPATIBLE", motivo: "ean_exato", dimensoes, conflitos: [] };
  }

  const conflitos = (
    Object.entries(dimensoes) as Array<[DimensaoIdentidadeImagem, ComparacaoDimensaoIdentidade]>
  )
    .filter(([, comparacao]) => comparacao.estado === "CONFLICT")
    .map(([dimensao]) => dimensao);
  if (conflitos.length) {
    return { estado: "CONTRADICTORY", motivo: "conflito_explicito", dimensoes, conflitos };
  }

  const evidenciasAlvo: DimensaoIdentidadeImagem[] = [
    "marca",
    "familia",
    "medida",
    "variante",
    "sabor",
    "embalagem",
    "apresentacao",
  ];
  const incompleta = evidenciasAlvo.some((dimensao) => {
    const comparacao = dimensoes[dimensao];
    return (
      (comparacao.alvo.length > 0 || comparacao.candidato.length > 0) &&
      comparacao.estado === "UNKNOWN"
    );
  });
  const correspondencias = Object.values(dimensoes).filter(
    (item) => item.estado === "MATCH",
  ).length;
  // Com o léxico, a marca bate com mais facilidade; por isso uma palavra do
  // produto que falta no achado ("hialuronico" contra "Kids") manda para
  // revisão em vez de aprovar sozinho.
  const faltamDescritores =
    opcoes.marcasConhecidas !== undefined &&
    descritoresAusentes(descricaoProduto, textoAchado).length > 0;
  if (incompleta || faltamDescritores || correspondencias < 2) {
    return { estado: "UNKNOWN", motivo: "metadados_incompletos", dimensoes, conflitos: [] };
  }

  return { estado: "COMPATIBLE", motivo: "compativel", dimensoes, conflitos: [] };
}

export function candidatoElegivelAprovacaoAutomatica(
  candidato: {
    score: number;
    eanExato: boolean;
    identidade?: DiagnosticoIdentidadeImagem;
  },
  pontuacaoMinima: number,
): boolean {
  if (candidato.score < pontuacaoMinima) return false;
  if (candidato.eanExato) return true;
  return candidato.identidade?.estado === "COMPATIBLE";
}
