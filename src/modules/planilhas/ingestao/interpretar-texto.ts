import { ROTULOS_DE_PRECO, type TipoRotuloPreco } from "./precos-rotulados";

/**
 * Leitor de ofertas digitadas em texto livre, uma por linha (ou separadas por
 * ";"), como "arroz blue ville 5kg parbo 18,99 clube 17,99 lim 6 cpf".
 *
 * Só regras fixas: nada é inventado, e o que não encaixa nelas sai como
 * "conferir" ou "nao_lida", com o motivo. Não cruza com o catálogo: a `linha`
 * tem as mesmas chaves que a ingestão de planilhas entrega ao motor de ofertas.
 */
export interface OfertaInterpretada {
  /**
   * O que foi digitado. Fica fora de `linha` de propósito: a busca de limite do
   * motor lê as colunas extras da linha e tiraria um limite falso deste texto.
   */
  trechoOriginal: string;
  situacao: "lida" | "conferir" | "nao_lida";
  motivos: string[];
  /** `null` quando a situação é "nao_lida". */
  linha: LinhaDeTexto | null;
}

/** Linha canônica do motor de ofertas: OFERTA é o preço normal. */
export type LinhaDeTexto = {
  PRODUTO: string;
  OFERTA: number | null;
  CLUBE: number | null;
  LIMITE: string;
};

/** Acima disto é texto corrido colado por engano, não uma oferta. */
const TAMANHO_MAXIMO_TRECHO = 300;

/** Rótulos dos preços: os das planilhas e os que só aparecem em texto digitado. */
const ROTULOS: Readonly<Record<string, TipoRotuloPreco>> = {
  ...ROTULOS_DE_PRECO,
  // No NODUS, "oferta" é o preço de quem não é do Clube.
  oferta: "normal",
  preco: "normal",
  valor: "normal",
  promo: "promocao",
};

const UNIDADE_LIMITE =
  "kgs?|kilos?|quilos?|un|und|unds|unid|unids|unidades?|fardos?|fds?|cx|cxs|caixas?|pct|pcts|pcte|pacotes?|bdjs?|bandejas?|potes?|garrafas?|latas?|litros?|pcs?|pecas?|sacos?|duzias?|dz|macos?|saches?|barras?|frascos?|vidros?|copos?|baldes?";
const POR_CLIENTE = String.raw`\s*(?:(?:por|p\/|\/|x)\s*)?(?:cpf|cliente|pessoa)\b`;
/** Quantidade do limite. Número com centavos ("MAX 30,99") nunca é limite. */
const QUANTIDADE_LIMITE = String.raw`(?:\d{1,3}(?![.,]?\d)|\d{1,3}[.,](?:\d|\d{3})(?=\s*k))`;

/** "lim 6 cpf", "limite de 05 fardos c/6 unds por cpf", "máx 3 und". */
const LIMITE_COM_PALAVRA = new RegExp(
  String.raw`\b(lim|limite|max|maximo)\b\.?\s*:?\s*(?:de\s+)?${QUANTIDADE_LIMITE}` +
    String.raw`(?:\s*(?:${UNIDADE_LIMITE})\b|(?![a-z0-9])|(?=x\s*(?:cpf|cliente|pessoa)))` +
    String.raw`(?:\s*c\/\s*\d+\s*(?:${UNIDADE_LIMITE})\b)?` +
    // As planilhas reais trazem o texto cortado: "LIMITE DE 06KG POR".
    String.raw`(${POR_CLIENTE}|\s*por\b(?!\s*(?:r\s*\$|\d))(?:\s+und?\b)?)?`,
  "g",
);
/** "6 und por cpf", "3 p/ cliente". */
const LIMITE_POR_CLIENTE = new RegExp(
  String.raw`(?<![\d.,a-z])${QUANTIDADE_LIMITE}\s*(?:(?:${UNIDADE_LIMITE})\b)?${POR_CLIENTE}`,
  "g",
);
const SEM_LIMITE = /\bsem\s+limite\b/g;

/** Preço por quantidade: não cabe em preço normal e Clube. */
const PROMOCAO_DE_QUANTIDADE =
  /\bleve\s*\d+|\bpague\s*\d+|\bcompre\b|\bganhe\b|\bsegund[ao]\s+un|\d\s*%\s*(?:off|de\s+desc)|(?<![\d.,])\d{1,3}\s*(?:por|x)\s*(?:r\s*\$\s*\d|\d+[.,]\d{2}(?!\d))|(?<![\d.,])\d{1,3}\s+por\s+\d/;

const VALOR = String.raw`(?:\d{1,3}\.\d{3},\d{2}|\d{1,5}[.,]\d{2})(?![.,]?\d)`;
/**
 * Preço: valor com centavos ou inteiro com "R$". "1,50L" e "2,01KG" são
 * tamanho; "KG" separado do valor é a unidade do preço ("3,49 kg").
 */
const PRECO = new RegExp(
  String.raw`(?<![\d.,a-z])(?:r\s*\$\s*(${VALOR}|\d{1,5}(?![.,]?\d))|(${VALOR}))` +
    String.raw`(?!\s?(?:g|gr|grs|ml|l|lt|lts|litros?|m|mt|mts|cm|mm|w)\b)`,
  "g",
);
/** Unidade do preço, logo depois do valor. */
const UNIDADE_DO_PRECO =
  /^\s*(?:(?:\/|o\s|por\s|p\/)?\s*(kg|kilo|quilo)\b|\/?\s*(?:un|und|unid|unidade|cada)\b(?!\s*\d))/;

const PALAVRAS_DE_ROTULO = Object.keys(ROTULOS).join("|");
/** Palavra de ligação antes do rótulo: "no clube", "preço clube", "p/ clube". */
const LIGACAO = String.raw`(?:(?:no|na|do|para|pro|p\/|com|preco|valor)\s+)*`;
const ROTULO_ANTES = new RegExp(
  String.raw`(?<![a-z0-9])${LIGACAO}(${PALAVRAS_DE_ROTULO})\s*[:=-]?\s*$`,
);
/** "de" e "por" só vêm antes do valor: em "19,99 por und" o "por" não é rótulo. */
const ROTULO_DEPOIS = new RegExp(
  String.raw`^\s*[-(]?\s*${LIGACAO}(?!(?:de|por)\b)(${PALAVRAS_DE_ROTULO})(?![a-z0-9])`,
);

/** O que pode sobrar entre os preços sem mudar o sentido. */
const LIGACOES_SEM_SENTIDO = /(?<![a-z0-9])(?:e|ou|a|o|so|apenas|cada)(?![a-z0-9])/g;
/** Ocupa, no texto, o lugar do que já foi lido. */
const LIDO = "\u0001";

interface PrecoAchado {
  inicio: number;
  fim: number;
  valor: number;
  porQuilo: boolean;
  rotulo: TipoRotuloPreco | null;
}

/** Sem acento e minúsculo, com cada caractere na mesma posição do original. */
function dobrar(original: string): string {
  return [...original]
    .map((letra) => {
      const simples = letra
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      return simples.length === letra.length ? simples : letra;
    })
    .join("");
}

function apagar(texto: string, inicio: number, fim: number): string {
  return texto.slice(0, inicio) + LIDO.repeat(fim - inicio) + texto.slice(fim);
}

function paraNumero(valor: string): number {
  return Number(valor.includes(",") ? valor.replace(/\./g, "").replace(",", ".") : valor);
}

/**
 * `regras-oferta.ts` converte fardo em unidades só para "fardo(s)", "fd",
 * "caixa" e "cx". O plural digitado vai no singular para não virar unidade solta.
 */
function limiteParaRegras(limite: string): string {
  return limite.replace(/(caixa|cx|fd)s\b/gi, "$1");
}

function lerLimite(original: string, texto: string, motivos: string[]) {
  const limites: string[] = [];
  let restante = texto;
  for (const formato of [LIMITE_COM_PALAVRA, LIMITE_POR_CLIENTE]) {
    for (const achado of restante.matchAll(formato)) {
      const fim = achado.index + achado[0].length;
      limites.push(original.slice(achado.index, fim).trim());
      // "MAX" também é nome de produto ("PAPEL HIGIÊNICO MAX 4 UN").
      if (achado[1]?.startsWith("max") && !/cpf|cliente|pessoa/.test(achado[2] ?? ""))
        motivos.push(`Confira se "${limites.at(-1)}" é o limite ou parte do nome.`);
      restante = apagar(restante, achado.index, fim);
    }
  }
  for (const achado of restante.matchAll(SEM_LIMITE))
    restante = apagar(restante, achado.index, achado.index + achado[0].length);
  if (limites.length > 1) motivos.push("Mais de um limite na mesma oferta.");
  return { limite: limiteParaRegras(limites[0] ?? ""), restante };
}

function acharPrecos(texto: string): PrecoAchado[] {
  const precos: PrecoAchado[] = [];
  for (const achado of texto.matchAll(PRECO)) {
    const inicio = achado.index;
    let fim = inicio + achado[0].length;
    const comMoeda = achado[1] !== undefined;
    const colado = /^k/.test(texto.slice(fim));
    // "2,01KG" sem "R$" nem rótulo antes é o peso da embalagem.
    if (colado && !comMoeda && !ROTULO_ANTES.test(texto.slice(0, inicio))) continue;
    const unidade = texto.slice(fim).match(UNIDADE_DO_PRECO);
    if (unidade) fim += unidade[0].length;
    precos.push({
      inicio,
      fim,
      valor: paraNumero((achado[1] ?? achado[2])!),
      porQuilo: Boolean(unidade?.[1]),
      rotulo: null,
    });
  }
  return precos;
}

/**
 * Dá a cada preço o rótulo vizinho. O rótulo pode vir antes ("clube 17,99") ou
 * depois ("17,99 clube"); em "18,99 normal 17,99 clube" os dois sentidos
 * encaixam, e quem decide é o fim: texto que começa por preço e termina em
 * rótulo tem os rótulos depois.
 */
function rotularPrecos(texto: string, precos: PrecoAchado[]): string {
  const primeiro = precos[0];
  const ultimo = precos.at(-1);
  if (!primeiro || !ultimo) return texto;
  const depoisPrimeiro =
    !ROTULO_ANTES.test(texto.slice(0, primeiro.inicio)) &&
    ROTULO_DEPOIS.test(texto.slice(ultimo.fim));
  let restante = texto;
  const antes = (preco: PrecoAchado) => {
    const achado = restante.slice(0, preco.inicio).match(ROTULO_ANTES);
    if (!achado) return;
    preco.rotulo = ROTULOS[achado[1]!]!;
    preco.inicio -= achado[0].length;
  };
  const depois = (preco: PrecoAchado) => {
    const achado = restante.slice(preco.fim).match(ROTULO_DEPOIS);
    if (!achado) return;
    preco.rotulo = ROTULOS[achado[1]!]!;
    preco.fim += achado[0].length;
  };
  for (const preco of precos) restante = apagar(restante, preco.inicio, preco.fim);
  for (const ligar of depoisPrimeiro ? [depois, antes] : [antes, depois])
    for (const preco of precos) {
      if (preco.rotulo) continue;
      ligar(preco);
      restante = apagar(restante, preco.inicio, preco.fim);
    }
  return restante;
}

/** Decide preço normal e Clube; toda dúvida vira motivo de conferência. */
function escolherPrecos(precos: readonly PrecoAchado[], motivos: string[]) {
  const comRotulo = (...tipos: TipoRotuloPreco[]) =>
    precos.filter(({ rotulo }) => rotulo !== null && tipos.includes(rotulo));
  const clubes = comRotulo("clube");
  if (precos.length > 2) {
    motivos.push("Mais de dois preços: diga qual é o normal e qual é o Clube.");
    // O preço com o rótulo Clube não tem dúvida; o normal fica para o usuário.
    return { normal: null, clube: clubes.length === 1 ? clubes[0]!.valor : null };
  }
  if (precos.length === 1) {
    const { valor, rotulo } = precos[0]!;
    if (rotulo === "clube") {
      motivos.push("Falta o preço normal.");
      return { normal: null, clube: valor };
    }
    motivos.push("Um preço só: entrou como preço normal, falta o preço Clube.");
    return { normal: valor, clube: null };
  }
  // Com Clube no texto, "por" e "promoção" são o preço de quem não é do Clube.
  const doClube = clubes.length ? clubes : comRotulo("por", "promocao");
  const outro = precos.find((preco) => preco !== doClube[0]);
  if (doClube.length === 1 && outro) {
    if (doClube[0]!.valor >= outro.valor) motivos.push("Clube não é menor que o preço normal.");
    return { normal: outro.valor, clube: doClube[0]!.valor };
  }
  motivos.push("Dois preços sem dizer qual é o Clube: o menor entrou como Clube.");
  const valores = precos.map(({ valor }) => valor);
  return { normal: Math.max(...valores), clube: Math.min(...valores) };
}

/**
 * Tira a pontuação das pontas (e o negrito do WhatsApp, "*arroz*") sem mexer na
 * que é do nome ("L+P-", "INTE, SEMI").
 */
function aparar(pedaco: string): string {
  return pedaco
    .replace(/^(?:[\s|:,=)*]|[-–—./]+\s)+/, "")
    .replace(/(?:[\s|:,=(*]|\s[-–—./]+)+$/, "")
    .trim();
}

/** Nome: o texto que sobrou. Sobra depois de um preço ou limite pede conferência. */
function lerNome(original: string, texto: string, motivos: string[]): string {
  const pedacos: string[] = [];
  for (const achado of texto.matchAll(new RegExp(`[^${LIDO}]+`, "g"))) {
    const semLigacoes = pedacos.length
      ? achado[0].replace(LIGACOES_SEM_SENTIDO, (palavra) => " ".repeat(palavra.length))
      : achado[0];
    if (!/[a-z0-9%$&+]/.test(semLigacoes)) continue;
    pedacos.push(aparar(original.slice(achado.index, achado.index + achado[0].length)));
  }
  if (pedacos.length > 1)
    motivos.push(
      `Texto fora do nome: ${pedacos
        .slice(1)
        .map((p) => `"${p}"`)
        .join(", ")}.`,
    );
  return pedacos.join(" ");
}

function conferirNome(nome: string, motivos: string[]): void {
  const dobrado = dobrar(nome);
  if (/\b(?:clube|lim|limite|cpf)\b|r\s*\$/.test(dobrado))
    motivos.push("Sobrou palavra de preço ou limite no nome.");
  if (/(?:^|\s)\d+(?:[.,]\d+)?$/.test(dobrado))
    motivos.push("O nome termina em um número solto: pode ser preço ou limite.");
  if (nome.split(" ").length < 2) motivos.push("Nome com uma palavra só.");
}

function interpretarTrecho(trechoOriginal: string): OfertaInterpretada {
  const naoLida = (motivo: string): OfertaInterpretada => ({
    trechoOriginal,
    situacao: "nao_lida",
    motivos: [motivo],
    linha: null,
  });
  // Marcadores de lista: "- arroz", "• arroz", "1) arroz".
  const original = trechoOriginal
    .normalize("NFC")
    .replaceAll(LIDO, " ")
    .replace(/\s+/g, " ")
    .replace(/^\s*(?:[-–—•*]+\s+|\d{1,3}\)\s*)/, "")
    .trim();
  if (original.length > TAMANHO_MAXIMO_TRECHO)
    return naoLida("Texto longo demais para uma oferta: use uma linha por produto.");
  const texto = dobrar(original);
  if (PROMOCAO_DE_QUANTIDADE.test(texto))
    return naoLida("Promoção por quantidade não vira preço normal e Clube.");

  const motivos: string[] = [];
  const { limite, restante } = lerLimite(original, texto, motivos);
  const precos = acharPrecos(restante).filter(({ valor }) => valor > 0);
  if (!precos.length) return naoLida("Nenhum preço com centavos (ex.: 18,99).");
  let nome = lerNome(original, rotularPrecos(restante, precos), motivos);
  if (!/[a-zà-ÿ]{2,}/i.test(nome)) return naoLida("Falta o nome do produto.");
  conferirNome(nome, motivos);
  const { normal, clube } = escolherPrecos(precos, motivos);
  if (precos.some(({ porQuilo }) => porQuilo) && !/\b(?:kg|kilo|quilo)\b/.test(dobrar(nome))) {
    // "banana 3,49 kg": o KG do preço é a unidade de venda, que o motor lê do nome.
    if (/\d\s*(?:kg|g|gr|ml|l|lt)\b/.test(dobrar(nome)))
      motivos.push("Preço por kg em produto com peso no nome.");
    else nome = `${nome} KG`;
  }
  return {
    trechoOriginal,
    situacao: motivos.length ? "conferir" : "lida",
    motivos,
    linha: { PRODUTO: nome, OFERTA: normal, CLUBE: clube, LIMITE: limite },
  };
}

/**
 * Lê o texto digitado. Só quebra de linha e ";" separam ofertas: "X E Y" fica
 * inteiro, para a regra de revisão manual dessas linhas continuar valendo.
 */
export function interpretarTextoDeOfertas(texto: string): OfertaInterpretada[] {
  return texto
    .split(/[\r\n;]+/)
    .map((trecho) => trecho.trim())
    .filter(Boolean)
    .map(interpretarTrecho);
}
