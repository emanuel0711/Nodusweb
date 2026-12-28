/** Matching determinístico: só devolve códigos presentes no catálogo recebido. */
import { normalizarTexto } from "@/shared/texto";
import { ehPorQuilo } from "./regras-oferta";
import { limparCodigo, limparEan } from "@/shared/codigos";
import type { Produto } from "@/modules/catalogo/catalogo";

const IGNORADOS = new Set([
  "a",
  "as",
  "o",
  "os",
  "e",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "em",
  "no",
  "na",
  "ao",
  "com",
  "sem",
  "un",
  "und",
  "unds",
  "unidade",
  "unidades",
  "kg",
  "pct",
  "pcte",
  "c",
  "carne",
  "bovino",
  "peca",
  "int",
  "congelado",
  "cong",
  "resfriado",
  "resfriada",
  "capa",
  "lt",
  "lata",
  "pet",
  "grf",
  "garrafa",
  // Garrafão é só o tamanho da embalagem, como garrafa e GRF.
  "garrafao",
  "liq",
  "liquido",
  "somente",
  "uht",
  "bandeja",
  "pacote",
  "osso",
  "nov",
  "jovem",
  "hibrido",
  // "A granel" descreve a venda por peso, como "kg" (ALHO A GRANEL = ALHO KG).
  "granel",
]);
const SABORES = new Set([
  "alfazema",
  "brisa",
  "primavera",
  "verao",
  "lirios",
  "calabresa",
  "galinha",
  "picanha",
  "mussarela",
  "lombo",
  "frango",
  "requeijao",
  "iogurte",
  "jones",
  "baunilha",
  "laranja",
  "uva",
  "limao",
  "morango",
  "abacaxi",
  "maracuja",
  "manga",
  "goiaba",
  "acerola",
  "caju",
  "pessego",
  "tangerina",
  "jabuticaba",
  "guarana",
  "frutas",
  "vermelhas",
  "citrico",
  "citricas",
  "coco",
  "melancia",
  "melao",
  "kiwi",
  "banana",
  "maca",
  "pera",
  "salada",
  "tropical",
  "tropicais",
  "acai",
  "mangarito",
  "verde",
  "silvestres",
  "cereja",
  "groselha",
  "framboesa",
  "amora",
  "blueberry",
  "cranberry",
  "big",
  "apple",
  "energy",
  "drink",
  // Variedades de vinho que podem compartilhar uma oferta por marca e volume.
  "tinto",
  "rose",
  "rosado",
  "seco",
  "suave",
  "meio",
  "demi",
  "bordo",
  "cabernet",
  "sauvignon",
  "merlot",
  "moscatel",
  "chardonnay",
  "malbec",
  "niagara",
  "prosecco",
  "capim",
  "neutro",
  "clear",
  "care",
  "antibac",
  "isis",
  "italia",
  "lavanda",
  "erva",
  "doce",
  "chocolate",
  "fresh",
  "active",
  "flor",
  "floral",
  "talco",
  "marine",
  "eucalipto",
  "citronela",
]);
/**
 * Tipos de produto que também são sabor ("BISCOITO ... IOGURTE"), por isso
 * ficam em `SABORES`. No começo da oferta são o tipo, não um sabor.
 */
const TIPOS_TAMBEM_SABOR = new Set(["iogurte", "requeijao"]);
/** Grafias de pote no ERP. Só valem como iguais em sugestões desmarcadas. */
const GRAFIAS_DE_POTE = ["pote", "pt"];
const VARIEDADES_HORTIFRUTI = new Set(["isis", "italia"]);
const ALIASES: Record<string, string> = {
  abs: "absorvente",
  cr: "creme",
  higien: "higienico",
  sanit: "sanitario",
  // "ÁGUA SANITÁRIA" na oferta, "AGUA SANIT" no ERP.
  sanitaria: "sanitario",
  conc: "concentrado",
  sh: "shampoo",
  alm: "almofada",
  refrig: "refrigerante",
  refri: "refrigerante",
  cerv: "cerveja",
  heinekn: "heineken",
  heineknen: "heineken",
  bov: "bovino",
  bovina: "bovino",
  congel: "congelado",
  congelada: "congelado",
  congelados: "congelado",
  congeladas: "congelado",
  cong: "congelado",
  resf: "resfriado",
  resfriada: "resfriado",
  resfriados: "resfriado",
  resfriadas: "resfriado",
  inte: "integral",
  integ: "integral",
  desn: "desnatado",
  bdj: "bandeja",
  bd: "balde",
  qj: "queijo",
  prim: "primeira",
  seg: "segunda",
  parbolizado: "parboilizado",
  fat: "fatiado",
  inst: "instantaneo",
  energet: "energetico",
  trad: "tradicional",
  tradic: "tradicional",
  parbo: "parboilizado",
  parb: "parboilizado",
  parboil: "parboilizado",
  bco: "branco",
  acuc: "acucar",
  sab: "sabao",
  amac: "amaciante",
  ref: "refresco",
  beb: "bebida",
  hamb: "hamburguer",
  achoc: "achocolatado",
  bisc: "biscoito",
  rosado: "rose",
  hamburger: "hamburguer",
  ovos: "ovo",
  temp: "temperado",
  temperada: "temperado",
  temperados: "temperado",
  temperadas: "temperado",
  st: "santa",
  // Erros de digitação vistos em planilhas de oferta. Vale para os dois lados
  // do cruzamento (oferta e catálogo), então o catálogo pode manter a grafia
  // errada ("MACA FUGI KG") sem perder o match. Acrescente aqui novos casos.
  aborinha: "abobrinha",
  abobrinha: "abobrinha",
  fugi: "fuji",
  eisenhban: "eisenbahn",
  acholatado: "achocolatado",
  // Sinônimos e plurais entre planilha e ERP (QA Clube do Horti, item 16,
  // regra global): "LINGUIÇA" na oferta = "LING" no ERP; "VERDES" = "VERDE".
  ling: "linguica",
  verdes: "verde",
  // Planilhas de 20.11 a 13.12: "PERNIL SUINO" = "CARNE SUINA PERNIL";
  // "HORTI FLACH" = "HORT FLACH".
  suina: "suino",
  horti: "hort",
};

/**
 * Kits e combos ("KIT ...", "2L+PEPSI 2L") só entram quando a própria oferta
 * fala em kit ou combina itens com "+". QA Clube do Horti, item 12, regra global.
 */
function ehKitOuCombo(texto: string): boolean {
  return /\bkit\b/i.test(normalizarTexto(texto)) || texto.includes("+");
}

/**
 * Estilos de cerveja. Sem estilo na oferta, vale a Pilsen (ou o cadastro sem
 * estilo): QA Clube do Horti, item 13, regra global. Os outros estilos ficam
 * visíveis para seleção manual.
 */
const ESTILOS_CERVEJA =
  /\b(?:pilsen|pilsner|ipa|apa|pale ale|red ale|ale|weiss|weizen|weizenbier|witbier|wit|unfiltered|stout|porter|bock|dunkel|session|amber|sour|lager|hilda)\b/;
// Lager é o estilo comum das cervejas de massa, junto com a Pilsen.
const ESTILO_PADRAO_CERVEJA = /^(?:pilsen|pilsner|lager)$/;
function estiloDaCerveja(texto: string): string | null {
  return semExcecoes(texto).match(ESTILOS_CERVEJA)?.[0] ?? null;
}

const MEDIDA_CANONICA = /^\d+(?:d\d+)?(?:g|ml|un)$/;
/**
 * O cadastro descreve o mesmo produto da oferta: a primeira palavra útil da
 * descrição é uma palavra da oferta ("FARINHA TRIGO ALFA" para "FARINHA DE
 * TRIGO"). Afasta produtos de outro tipo que só citam a oferta como sabor
 * ("GELEIA MARCA 250G MORANGO" para "MORANGO 250G").
 */
function comecaPelaOferta(descricao: string, tokensOferta: string[]): boolean {
  const primeira = semExcecoes(descricao)
    .split(/\s+/)
    .find((palavra) => palavra && !IGNORADOS.has(palavra));
  return primeira != null && tokensOferta.includes(primeira);
}
/**
 * Marca (ou linha) do cadastro que a oferta não nomeia: as palavras antes da
 * primeira medida que não estão na oferta. O ERP descreve "TIPO MARCA MEDIDA
 * ..." ("FARINHA TRIGO ORQUIDEA 1KG TIPO 1" -> "orquidea"). Sem medida na
 * descrição, devolve `null` (não dá para separar a marca).
 */
function marcaNaoNomeada(descricao: string, tokensOferta: string[]): string | null {
  const palavras = semVariantes(semExcecoes(descricao)).split(/\s+/).filter(Boolean);
  const medida = palavras.findIndex((palavra) => MEDIDA_CANONICA.test(palavra));
  if (medida < 0) return null;
  return palavras
    .slice(0, medida)
    .filter(
      (palavra) =>
        !IGNORADOS.has(palavra) &&
        !tokensOferta.includes(palavra) &&
        // Tamanhos (P, G), números e siglas curtas não são marca.
        palavra.length > 2 &&
        !/^\d/.test(palavra) &&
        // Sabor, variedade, formato e preparo não são marca.
        !SABORES.has(palavra) &&
        !VARIEDADES_HORTIFRUTI.has(palavra) &&
        !FORMATOS_DE_PRODUTO.has(palavra) &&
        !PREPAROS_DE_PRODUTO.has(palavra) &&
        !APRESENTACOES_DE_PRODUTO.has(palavra) &&
        !["po", "sabor", "suco", "refresco"].includes(palavra),
    )
    .join(" ");
}
const DESCRITORES_OPCIONAIS_NA_APROXIMACAO = new Set(["mini", "molho", "maco"]);
const FORMATOS_DE_PRODUTO = new Set([
  "file",
  "filezinho",
  "bife",
  "desfiado",
  "fatiado",
  "moido",
  "sassami",
  "parafuso",
  "penne",
  "talharim",
  "tubo",
  "espaguete",
  "2em1",
  "ceramidas",
  "detox",
]);
const PREPAROS_DE_PRODUTO = new Set([
  "empanado",
  "temperado",
  "condimentado",
  "marinado",
  "recheado",
  "defumado",
]);
const APRESENTACOES_DE_PRODUTO = new Set(["refil"]);
/**
 * Carne/proteína base do produto. O ERP às vezes a omite quando a marca só
 * tem uma versão ("EMPANADO STEAK NOBRE 100G" é de frango).
 */
const PROTEINAS_BASE = new Set([
  "frango",
  "galinha",
  "peru",
  "chester",
  "suino",
  "peixe",
  "tilapia",
]);
export type Variante =
  | "tradicional"
  | "zero"
  | "com_gas"
  | "sem_gas"
  | "com_alcool"
  | "sem_alcool"
  | "branco"
  | "parboilizado"
  | "refinado"
  | "demerara"
  | "integral"
  | "semidesnatado"
  | "desnatado";
const FAMILIAS: Variante[][] = [
  ["tradicional", "zero"],
  ["com_gas", "sem_gas"],
  ["com_alcool", "sem_alcool"],
  ["branco", "parboilizado"],
  ["refinado", "demerara"],
  ["integral", "semidesnatado", "desnatado"],
];
const PADROES: Record<Variante, RegExp> = {
  tradicional: /\btradicional\b/g,
  // "ZERO AÇÚCAR" (oferta), "SEM AÇÚCAR" e "SUGAR FREE" (ERP) são a mesma variante.
  zero: /\bzero(?:\s+acucar)?\b|\bsem\s+acucar\b|\bsugar\s+free\b/g,
  com_gas: /\bcom gas\b/g,
  sem_gas: /\bsem gas\b/g,
  com_alcool: /\bcom alcool\b/g,
  sem_alcool: /\bsem alcool\b|\b0\s+0\b/g,
  branco: /\bbranco\b/g,
  parboilizado: /\bparboilizado\b/g,
  refinado: /\brefinado\b/g,
  demerara: /\bdemerara\b/g,
  integral: /\bintegral\b/g,
  semidesnatado: /\bsemi(?:desnatado)?\b/g,
  desnatado: /(?<!\bsemi )\bdesnatado\b/g,
};

/** Converte antes de remover pontuação, preservando 1,5 L e 0.8 kg. */
const cacheTexto = new Map<string, string>();
function textoCanonico(valor: string): string {
  const salvo = cacheTexto.get(valor);
  if (salvo !== undefined) return salvo;
  let unidadesCompletas = valor
    .toLowerCase()
    // Apóstrofo não separa palavras: "GOTAS D'OR" = "GOTAS DOR".
    .replace(/['’´`]/g, "")
    // Separa marcas e palavras coladas a algarismos ("3Corações"), mas
    // preserva formatos curtos como "2em1".
    .replace(/(\d)(?=[a-zà-ÿ]{4,}\b)/gi, "$1 ")
    // Promoções leve/pague descrevem a embalagem comercial; o segundo número
    // é preço/bonificação, não outra medida do produto.
    // Aceita rolos e unidades depois de cada número (L32RL P30RL).
    .replace(/\b(?:l|lv)\s*(\d+)\s*(?:rl?|un)?\s*(?:p|pg)\s*\d+(?:\s*(?:rl?|un))?\b/gi, " $1un ")
    // O ERP alterna M e MT para medidas lineares. Mantém dimensões como
    // 45X4M e rolos como 60M equivalentes a 45X4MT e 60MT.
    .replace(/(\d+(?:[.,]\d+)?)\s*mt\b/g, "$1m")
    // L32R e L32RL são formas do mesmo "leve trinta e dois rolos".
    .replace(/\bl\s*(\d+)\s*r(?:l)?\b/gi, "$1un");
  // Derivados lácteos aparecem no material comercial em ml e no ERP em g.
  // A equivalência fica restrita a esses produtos para não misturar massa e
  // volume em outras categorias.
  if (/\b(?:creme\s+(?:de\s+)?leite|leite\s+condensado)\b/.test(unidadesCompletas))
    unidadesCompletas = unidadesCompletas.replace(/(\d+(?:[.,]\d+)?)\s*ml\b/g, "$1g");
  // Em listas como "15L, 30L, 50 e 100L", reaproveita a unidade anterior.
  // O laço cobre várias medidas consecutivas sem confundir a vírgula decimal.
  const unidadeOmitida =
    /(\d+(?:[.,]\d+)?)\s*(kg|ml|g|l)(\s*(?:[,;/]|\be\b)\s*)(\d+(?:[.,]\d+)?)(?!\d|\s*(?:kg|ml|g|l)\b)(?=\s*(?:[,;/]|\be\b|$))/gi;
  let anterior = "";
  while (unidadesCompletas !== anterior) {
    anterior = unidadesCompletas;
    unidadesCompletas = unidadesCompletas.replace(
      unidadeOmitida,
      (_trecho, numero: string, unidade: string, separador: string, proximo: string) =>
        `${numero}${unidade}${separador}${proximo}${unidade}`,
    );
  }
  const medidas = unidadesCompletas.replace(
    /(\d+(?:[.,]\d+)?)\s*(kg|ml|g|l)\b/g,
    (_, numero: string, unidade: string) => {
      // Em g e ml, separador seguido de 3 dígitos é de milhar: "1.150g" e
      // "1,150g" = 1150g, igual a "1,15kg". Em kg e L continua decimal.
      const milhar = (unidade === "g" || unidade === "ml") && /^\d{1,3}[.,]\d{3}$/.test(numero);
      const valor = milhar ? numero.replace(/[.,]/, "") : numero.replace(",", ".");
      const n = Number(valor) * (unidade === "kg" || unidade === "l" ? 1000 : 1);
      return (
        " " +
        Number(n.toFixed(6)).toString().replace(".", "d") +
        (unidade === "kg" || unidade === "g" ? "g" : "ml") +
        " "
      );
    },
  );
  const quantidades = medidas.replace(
    /(\d+)\s*(?:un|und|unid|unidade|unidades|rl|rolo|rolos)\b/gi,
    (_, numero: string) => ` ${Number(numero)}un `,
  );
  const resultado = normalizarTexto(quantidades)
    .replace(/\bcouve\s+verde\b/g, "couve manteiga")
    .split(" ")
    .map((t) => ALIASES[t] ?? t)
    .join(" ")
    .replace(/\bleite cond\b/g, "leite condensado")
    // "HIG" sozinho também é higiene ("HIG INTIMA"); só no papel é higiênico.
    .replace(/\bpapel hig\b/g, "papel higienico")
    // Nomes distintos usados pelo varejo e pelo ERP para a mesma categoria.
    .replace(/\bsabao (?:em )?po\b/g, "lava roupas po")
    .replace(/\bc gas\b/g, "com gas")
    .replace(/\bs gas\b/g, "sem gas")
    .replace(/\bc alcool\b/g, "com alcool")
    // "PACK. S/ACUCAR" no ERP é a versão zero; sem isto entrava no pack tradicional.
    .replace(/\bs acucar\b/g, "sem acucar")
    .replace(/\bc acucar\b/g, "com acucar")
    .replace(/\bs alcool\b/g, "sem alcool")
    .replace(/\bcom e sem gas\b/g, "com gas e sem gas")
    .replace(/\bcom e sem alcool\b/g, "com alcool e sem alcool")
    // Manteiga: "TABLETE" na oferta = "BARRA"/"TAB" no ERP. "PT" é pote, outra
    // embalagem. Fora da manteiga (chocolate, goiabada, pastilha sanitária)
    // BARRA e TABLETE continuam palavras diferentes.
    .replace(/^manteiga\b.*$/, (texto) => texto.replace(/\b(?:barra|tab)\b/g, "tablete"));
  if (cacheTexto.size >= 60000) cacheTexto.clear();
  cacheTexto.set(valor, resultado);
  return resultado;
}

function semExcecoes(valor: string): string {
  return textoCanonico(valor)
    .split(/\bexceto\b/)[0]!
    .trim();
}
const cacheMedidas = new Map<string, string[]>();
/** Medidas do texto em g, ml e un ("1L" = "1000ml", "1,150G" = "1150g"), sem as exceções. */
export function medidas(valor: string): string[] {
  const texto = semExcecoes(valor);
  const salva = cacheMedidas.get(texto);
  if (salva) return salva;
  const resultado = [...new Set(texto.match(/\b\d+(?:d\d+)?(?:g|ml|un)\b/g) ?? [])].sort();
  if (cacheMedidas.size >= 60000) cacheMedidas.clear();
  cacheMedidas.set(texto, resultado);
  return resultado;
}

/**
 * Compara a medida como critério próprio. Uma lista de medidas na oferta
 * representa alternativas (15 L, 30 L, 50 L e 100 L), enquanto cada produto
 * do catálogo precisa conter apenas uma delas.
 */
function medidasCompativeis(tamanhos: string[], descricao: string): boolean {
  if (!tamanhos.length) return true;
  const encontradas = medidas(descricao);
  return tamanhos.length > 1
    ? tamanhos.some((tamanho) => encontradas.includes(tamanho))
    : tamanhos.every((tamanho) => encontradas.includes(tamanho));
}
const CORES_VINHO = new Set(["tinto", "branco", "rose"]);
const CASTAS_VINHO = new Set([
  "bordo",
  "cabernet",
  "sauvignon",
  "merlot",
  "moscatel",
  "chardonnay",
  "malbec",
  "niagara",
  "prosecco",
]);
const GENERICOS_VINHO = new Set([
  "vinho",
  "vinhos",
  "mesa",
  "fino",
  "nacional",
  "bebida",
  "tinto",
  "branco",
  "rose",
  "seco",
  "suave",
  "meio",
  "demi",
  ...CASTAS_VINHO,
]);

function ehVinho(valor: string): boolean {
  return /\bvinhos?\b/.test(semExcecoes(valor));
}

/** A expansão de vinho só é segura quando a oferta identifica uma marca ou linha. */
function vinhoTemMarcaOuLinha(nome: string): boolean {
  if (!ehVinho(nome)) return false;
  return semExcecoes(nome)
    .split(/\s+/)
    .some(
      (token) =>
        token.length > 1 &&
        !IGNORADOS.has(token) &&
        !GENERICOS_VINHO.has(token) &&
        !/^\d+(?:d\d+)?(?:g|ml|un)$/.test(token),
    );
}

function tipoVinho(valor: string): "seco" | "suave" | "meio_seco" | null {
  const texto = semExcecoes(valor);
  if (/\b(?:meio|demi) seco\b/.test(texto)) return "meio_seco";
  if (/\bsuave\b/.test(texto)) return "suave";
  if (/\bseco\b/.test(texto)) return "seco";
  return null;
}

function vinhoCompativel(nome: string, descricao: string): boolean {
  if (!ehVinho(nome)) return true;
  const oferta = semExcecoes(nome);
  const produto = semExcecoes(descricao);
  const corDesejada = [...CORES_VINHO].find((cor) => oferta.split(" ").includes(cor));
  const corEncontrada = [...CORES_VINHO].find((cor) => produto.split(" ").includes(cor));
  if (corDesejada && corDesejada !== corEncontrada) return false;
  const tipoDesejado = tipoVinho(nome);
  if (tipoDesejado && tipoDesejado !== tipoVinho(descricao)) return false;
  const castasDesejadas = [...CASTAS_VINHO].filter((casta) => oferta.split(" ").includes(casta));
  return castasDesejadas.every((casta) => produto.split(" ").includes(casta));
}

export function saboresSolicitados(nome: string): boolean {
  const texto = semExcecoes(nome);
  if (/\bsabores\b/.test(texto)) return true;
  const variedadesMencionadas = texto
    .split(" ")
    .filter((token) => VARIEDADES_HORTIFRUTI.has(token));
  if (new Set(variedadesMencionadas).size > 1) return true;
  // Uma marca/linha explícita pode reunir as variações de vinho, respeitando
  // cor, tipo e casta quando esses dados aparecem na oferta.
  if (ehVinho(nome)) return vinhoTemMarcaOuLinha(nome);
  // Regra confirmada nos exemplos: Frisco sem sabor especificado reúne a família.
  const familiaComSabores =
    /\bfrisco\b|\bred horse\b|\bdetergente ype\b|\blava roupas\b.*\bbrilhante\b|\bamaciante\b.*\baquafast\b|\bmassa isabela\b.*\bsemola\b|\bmacarrao instantaneo\b|\bsopao apti\b|\binseticida mat inset\b|\bfralda\b.*\bpom pom\b.*\bjumbo\b|\bkit\b.*\bshampoo\b.*\bcond\b/.test(
      texto,
    );
  const tipoComVariedades =
    /^(?:amaciante|pizza)\b/.test(texto) &&
    texto
      .split(" ")
      .some(
        (t) =>
          !IGNORADOS.has(t) &&
          !["amaciante", "pizza", "concentrado", "sabores"].includes(t) &&
          !/^\d+(?:d\d+)?(?:g|ml|un)$/.test(t),
      );
  const bebidaSemSabor =
    /\b(?:refrigerante|energetico|suco|refresco)\b/.test(texto) &&
    !texto.split(" ").some((token) => SABORES.has(token));
  return (
    bebidaSemSabor ||
    ((familiaComSabores || tipoComVariedades) && !texto.split(" ").some((t) => SABORES.has(t)))
  );
}

function expansaoSemMedidaPermitida(nome: string): boolean {
  return /\bfralda\b.*\bpom pom\b.*\bjumbo\b/.test(semExcecoes(nome));
}

function alternativasExplicitas(nome: string): string[] {
  const semExcecao = nome.split(/\bexceto\b/i)[0]!.trim();
  const aoLeite = semExcecao.match(
    /^(.*\b(?:chocolate|bombom|wafer|biscoito)\b.*\s)(\S+)\s+e\s+ao\s+leite(.*)$/i,
  );
  if (aoLeite) {
    const prefixo = aoLeite[1] ?? "";
    const sufixo = aoLeite[3] ?? "";
    const excecao = nome.match(/\bexceto\b.*$/i)?.[0] ?? "";
    return [aoLeite[2]!, "leite"].map((alternativa) =>
      `${prefixo}${alternativa}${sufixo} ${excecao}`.replace(/\s+/g, " ").trim(),
    );
  }
  const partes = semExcecao.match(/^(.*\s)?(\S+)\s+ou\s+(\S+)(.*)$/i);
  if (!partes) return [nome];
  const prefixo = partes[1] ?? "";
  const sufixo = partes[4] ?? "";
  const excecao = nome.match(/\bexceto\b.*$/i)?.[0] ?? "";
  return [partes[2]!, partes[3]!].map((alternativa) =>
    `${prefixo}${alternativa}${sufixo} ${excecao}`.replace(/\s+/g, " ").trim(),
  );
}

const cacheVariantes = new Map<string, Variante[]>();
export function variantesDoTexto(valor: string): Set<Variante> {
  const texto = semExcecoes(valor);
  let resultado = cacheVariantes.get(texto);
  if (!resultado) {
    resultado = (Object.keys(PADROES) as Variante[]).filter((v) =>
      new RegExp(PADROES[v].source).test(texto),
    );
    if (cacheVariantes.size >= 60000) cacheVariantes.clear();
    cacheVariantes.set(texto, resultado);
  }
  return new Set(resultado);
}
function semVariantes(texto: string): string {
  for (const padrao of Object.values(PADROES)) texto = texto.replace(padrao, " ");
  return texto;
}
export function tokensFamilia(valor: string): string[] {
  return [
    ...new Set(
      semVariantes(semExcecoes(valor))
        .split(/\s+/)
        .filter(
          (t) =>
            t &&
            !IGNORADOS.has(t) &&
            !["sabores", "todos", "sortidos"].includes(t) &&
            !/^\d+(?:d\d+)?(?:g|ml|un)$/.test(t),
        ),
    ),
  ];
}
/**
 * Oferta que começa por "IOGURTE" ou "REQUEIJAO" só aceita cadastro com essa
 * palavra. Sem isto, o tipo era descartado como sabor e "IOGURTE FRIMESA 450G
 * SABORES POTE" levava "BANHA FRIMESA 450G POTE".
 */
function tipoCompativel(nome: string, descricao: string): boolean {
  const tipo = tokensFamilia(nome)[0];
  return !tipo || !TIPOS_TAMBEM_SABOR.has(tipo) || tokensFamilia(descricao).includes(tipo);
}
const cacheTokensIdentidade = new Map<string, string[]>();
function tokensIdentidade(valor: string, sabores: boolean): string[] {
  const chave = `${sabores ? "1" : "0"}\u0000${semExcecoes(valor)}`;
  const salvos = cacheTokensIdentidade.get(chave);
  if (salvos) return salvos;
  let tokens = tokensFamilia(valor);
  if (sabores) {
    const variedadesHorti = tokens.filter((token) => VARIEDADES_HORTIFRUTI.has(token));
    if (tokens.includes("uva") && variedadesHorti.length)
      tokens = tokens.filter((token) => !VARIEDADES_HORTIFRUTI.has(token));
    // A família de bebidas em pó pode omitir "refresco/suco em pó" na oferta.
    else
      tokens = tokens.filter(
        (t) =>
          !SABORES.has(t) && !["sabor", "suco", "sucos", "refresco", "refrescos", "po"].includes(t),
      );
  }
  if (cacheTokensIdentidade.size >= 120000) cacheTokensIdentidade.clear();
  cacheTokensIdentidade.set(chave, tokens);
  return tokens;
}

interface IndiceCatalogo {
  exatos: Map<string, Produto[]>;
  porToken: Map<string, Produto[]>;
  tokensPorProduto: WeakMap<Produto, Set<string>>;
}

const indicesCatalogo = new WeakMap<Produto[], IndiceCatalogo>();

/**
 * Monta uma vez o índice de pesquisa do catálogo. A seleção final continua
 * aplicando todas as regras; o índice apenas evita varrer e renormalizar mais
 * de vinte mil descrições para cada linha da planilha.
 */
function indiceDoCatalogo(catalogo: Produto[]): IndiceCatalogo {
  const salvo = indicesCatalogo.get(catalogo);
  if (salvo) return salvo;
  const indice: IndiceCatalogo = {
    exatos: new Map(),
    porToken: new Map(),
    tokensPorProduto: new WeakMap(),
  };
  for (const produto of catalogo) {
    const descricaoExata = normalizarTexto(produto.description);
    const exatos = indice.exatos.get(descricaoExata) ?? [];
    exatos.push(produto);
    indice.exatos.set(descricaoExata, exatos);
    // O índice usa os tokens completos. A busca por família/sabores remove
    // tokens apenas da consulta, portanto continua sendo um subconjunto seguro.
    const tokens = new Set(tokensIdentidade(produto.description, false));
    indice.tokensPorProduto.set(produto, tokens);
    for (const token of tokens) {
      const produtos = indice.porToken.get(token) ?? [];
      produtos.push(produto);
      indice.porToken.set(token, produtos);
    }
  }
  indicesCatalogo.set(catalogo, indice);
  return indice;
}

function candidatosComTodosTokens(
  catalogo: Produto[],
  tokens: string[],
  _sabores: boolean,
): Produto[] {
  if (catalogo.length < 300 || !tokens.length) return catalogo;
  const indice = indiceDoCatalogo(catalogo);
  const listas = tokens.map((token) => indice.porToken.get(token) ?? []);
  if (listas.some((lista) => !lista.length)) return [];
  const menor = [...listas].sort((a, b) => a.length - b.length)[0]!;
  return menor.filter((produto) => {
    const encontrados = indice.tokensPorProduto.get(produto);
    return encontrados && tokens.every((token) => encontrados.has(token));
  });
}
function variantesCompativeis(nome: string, descricao: string): boolean {
  const pedido = semExcecoes(nome);
  const cadastro = semExcecoes(descricao)
    .replace(/\bdesossad[oa]s?\b/g, "sem osso")
    .replace(/\bc osso\b/g, "com osso")
    .replace(/\bs osso\b/g, "sem osso");
  const congelado = /\bcongelad[oa]s?\b/;
  const resfriado = /\bresfriad[oa]s?\b/;
  if (
    (congelado.test(pedido) && resfriado.test(cadastro)) ||
    (resfriado.test(pedido) && congelado.test(cadastro))
  )
    return false;
  const atributos = [...pedido.matchAll(/\b(?:com|c|sem|s) ([a-z]+)\b/g)].map((m) => m[1]);
  for (const atributo of atributos) {
    const positivo = new RegExp(`\\b(?:com|c) ${atributo}\\b`);
    const negativo = new RegExp(`\\b(?:sem|s) ${atributo}\\b`);
    if (
      (positivo.test(pedido) && negativo.test(cadastro)) ||
      (negativo.test(pedido) && positivo.test(cadastro))
    )
      return false;
  }
  if (/\barroz\b/.test(pedido) && /\bintegral\b/.test(pedido) !== /\bintegral\b/.test(cadastro))
    return false;
  const a = variantesDoTexto(nome),
    b = variantesDoTexto(descricao),
    contexto = `${semExcecoes(nome)} ${semExcecoes(descricao)}`;
  return FAMILIAS.every((f) => {
    if (f.includes("branco") && !/\barroz\b/.test(contexto)) return true;
    if (f.includes("refinado") && !/\bacucar\b/.test(contexto)) return true;
    const desejadas = f.filter((v) => a.has(v)),
      encontradas = f.filter((v) => b.has(v));
    // Fora do leite, "integral" pode ser só parte do nome (pão, farinha) e a
    // ausência não exclui. Mas oferta e cadastro com teores diferentes nomeados
    // (iogurte INTEGRAL x DESNATADO) nunca são o mesmo produto.
    if (
      f.includes("integral") &&
      (!/\bleite\b/.test(contexto) || /\b(?:leite condensado|creme (?:de )?leite)\b/.test(contexto))
    )
      return !desejadas.length || encontradas.every((v) => desejadas.includes(v));
    // A ausência de variante significa a versão comum. Nunca inclua zero,
    // sem gás, sem álcool ou parboilizado por suposição.
    if (!desejadas.length) {
      // Açúcar sem tipo é refinado por regra comercial confirmada.
      if (f.includes("refinado"))
        return !encontradas.length || encontradas.every((variante) => variante === "refinado");
      return !encontradas.some((variante) => variante !== "tradicional");
    }
    if (!encontradas.length)
      return desejadas.includes("tradicional") || desejadas.includes("com_alcool");
    return encontradas.every((v) => desejadas.includes(v));
  });
}
function chaveFamilia(produto: Produto, sabores: boolean): string {
  const variantes = [...variantesDoTexto(produto.description)]
    .filter((v) => v !== "tradicional")
    .sort();
  return JSON.stringify([
    tokensIdentidade(produto.description, sabores).sort(),
    medidas(produto.description),
    variantes,
    ehPorQuilo(
      produto.description,
      "",
      produto.internal_code ?? "",
      produto.ean ?? "",
      produto.unit ?? "",
    )
      ? "kg"
      : "un",
  ]);
}

/** Agrupa a mesma família quando a própria oferta pede vários tamanhos. */
function chaveFamiliaSemMedidas(produto: Produto, sabores: boolean): string {
  const variantes = [...variantesDoTexto(produto.description)]
    .filter((v) => v !== "tradicional")
    .sort();
  return JSON.stringify([
    tokensIdentidade(produto.description, sabores).sort(),
    variantes,
    ehPorQuilo(
      produto.description,
      "",
      produto.internal_code ?? "",
      produto.ean ?? "",
      produto.unit ?? "",
    )
      ? "kg"
      : "un",
  ]);
}
export function chaveBaseOferta(nome: string): string {
  return JSON.stringify([
    tokensFamilia(nome).sort(),
    medidas(nome),
    [...variantesDoTexto(nome)].sort(),
    saboresSolicitados(nome),
  ]);
}
export function extrairExcecoes(linha: Record<string, unknown>, nome: string): string[][] {
  const partes = [nome, ...Object.values(linha).map((v) => String(v ?? ""))];
  const todas = partes
    .flatMap((valor) => {
      const texto = valor
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const indice = texto.search(/\bexceto\b/);
      if (indice < 0) return [];
      return texto
        .slice(indice + 6)
        .split(/[,;|/]|\s+e\s+/)
        .map((p) => textoCanonico(p).split(" ").filter(Boolean));
    })
    .filter((t) => t.length);
  return [...new Map(todas.map((t) => [t.join(" "), t])).values()];
}
function excluido(item: Produto, excecoes: string[][]): boolean {
  const descricao = textoCanonico(item.description).split(" ");
  const codigos = [
    limparEan(item.ean),
    limparCodigo(item.internal_code),
    limparCodigo(item.promotion_code),
  ];
  return excecoes.some(
    (tokens) =>
      tokens.length &&
      (codigos.includes(tokens.join("")) || tokens.every((t) => descricao.includes(t))),
  );
}
/**
 * Código do produto por modo (índice 0 = unidade, 1 = Kg). O cadastro não
 * muda depois de carregado, então o resultado pode ser lembrado por objeto:
 * sem isso, cada comparação de ordenação e cada filtro renormalizava a
 * descrição de milhares de itens por linha da planilha.
 */
const cacheCodigoProduto = new WeakMap<Produto, [string | undefined, string | undefined]>();
export function codigoProduto(item: Produto, porQuilo: boolean): string {
  let salvos = cacheCodigoProduto.get(item);
  if (!salvos) {
    salvos = [undefined, undefined];
    cacheCodigoProduto.set(item, salvos);
  }
  const posicao = porQuilo ? 1 : 0;
  return (salvos[posicao] ??= calcularCodigoProduto(item, porQuilo));
}
function calcularCodigoProduto(item: Produto, porQuilo: boolean): string {
  if (
    ehPorQuilo(item.description, "", item.internal_code ?? "", item.ean ?? "", item.unit ?? "") !==
    porQuilo
  )
    return "";
  if (porQuilo) {
    const codigo = limparCodigo(item.internal_code);
    return codigo && !/^\d{8,14}$/.test(codigo) ? codigo : "";
  }
  // PLU confirmado para produto vendido por unidade, sem EAN no catálogo.
  const codigoInterno = limparCodigo(item.internal_code) || limparCodigo(item.ean);
  const pluPorUnidade: Record<string, RegExp> = {
    "1663": /\babacaxi\s+perola\b/,
    "10399": /\brepolho\s+verde\b/,
  };
  if (pluPorUnidade[codigoInterno]?.test(textoCanonico(item.description))) return codigoInterno;
  const ean = String(item.ean ?? "").trim();
  // O catálogo do ERP também armazena PLUs e UPCs sem zeros iniciais.
  // Preserva o identificador cadastrado, sem inventar ou completar dígitos.
  return /^\d{1,14}$/.test(ean) ? ean : "";
}
export interface SelecaoCodigos {
  codigos: string[];
  produtos: Produto[];
  /** Todos os itens considerados, inclusive os descartados pelo desempate. */
  candidatos?: Produto[];
  nota: number;
  motivo: string | null;
  decisoesPorCodigo?: Record<
    string,
    { nome: string; status: "incluido" | "descartado"; motivos: string[] }
  >;
}

function motivoEstoque(produto: Produto): string {
  if (produto.stock_quantity == null) return "estoque não informado";
  if (produto.stock_quantity <= 0) return "estoque zerado";
  return `estoque disponível: ${produto.stock_quantity}`;
}

function tokensQuaseIguais(a: string, b: string): boolean {
  if (a === b) return true;
  const [menorPrefixo, maiorPrefixo] = a.length < b.length ? [a, b] : [b, a];
  if (
    menorPrefixo.length >= 3 &&
    maiorPrefixo.startsWith(menorPrefixo) &&
    maiorPrefixo.length - menorPrefixo.length <= 5
  )
    return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diferencas = 0;
    for (let indice = 0; indice < a.length; indice += 1) {
      if (a[indice] !== b[indice] && ++diferencas > 1) return false;
    }
    return true;
  }
  const [menor, maior] = a.length < b.length ? [a, b] : [b, a];
  let i = 0,
    j = 0,
    diferencas = 0;
  while (i < menor.length && j < maior.length) {
    if (menor[i] === maior[j]) {
      i += 1;
      j += 1;
    } else {
      diferencas += 1;
      j += 1;
      if (diferencas > 1) return false;
    }
  }
  return true;
}

function candidatosComTokensAproximados(
  catalogo: Produto[],
  procurados: string[],
  _sabores: boolean,
): Produto[] {
  if (catalogo.length < 300) return catalogo;
  const obrigatorios = procurados.filter(
    (token) => !DESCRITORES_OPCIONAIS_NA_APROXIMACAO.has(token),
  );
  if (!obrigatorios.length) return catalogo;
  const indice = indiceDoCatalogo(catalogo);
  const conjuntos = obrigatorios.map((procurado) => {
    const produtos = new Set<Produto>();
    for (const [encontrado, itens] of indice.porToken)
      if (tokensQuaseIguais(procurado, encontrado)) for (const item of itens) produtos.add(item);
    return produtos;
  });
  if (conjuntos.some((conjunto) => !conjunto.size)) return [];
  const menor = [...conjuntos].sort((a, b) => a.size - b.size)[0]!;
  return [...menor].filter((produto) => conjuntos.every((conjunto) => conjunto.has(produto)));
}

/** Sugere itens para revisão sem promover uma aproximação a resultado automático. */
function candidatosAproximados(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][],
): Produto[] {
  const sabores = saboresSolicitados(nome);
  const procurados = tokensIdentidade(nome, sabores);
  const tamanhos = medidas(nome);
  if (!procurados.length) return [];
  const pontuados = candidatosComTokensAproximados(catalogo, procurados, sabores)
    .filter(
      (produto) =>
        codigoProduto(produto, porQuilo) &&
        !excluido(produto, excecoes) &&
        tipoCompativel(nome, produto.description) &&
        variantesCompativeis(nome, produto.description) &&
        vinhoCompativel(nome, produto.description) &&
        medidasCompativeis(tamanhos, produto.description),
    )
    .map((produto) => {
      const encontrados = tokensIdentidade(produto.description, sabores);
      const correspondencias = procurados.filter((token) =>
        encontrados.some((encontrado) => tokensQuaseIguais(token, encontrado)),
      ).length;
      const naoCorrespondidos = procurados.filter(
        (token) =>
          !encontrados.some((encontrado) => tokensQuaseIguais(token, encontrado)) &&
          !DESCRITORES_OPCIONAIS_NA_APROXIMACAO.has(token),
      );
      const exatas = procurados.filter((token) => encontrados.includes(token)).length;
      return {
        produto,
        correspondencias,
        naoCorrespondidos,
        exatas,
        extras: encontrados.filter(
          (token) => !procurados.some((procurado) => tokensQuaseIguais(procurado, token)),
        ).length,
      };
    })
    .filter(
      ({ correspondencias, naoCorrespondidos }) =>
        !naoCorrespondidos.length &&
        correspondencias >= Math.max(1, Math.ceil(procurados.length * 0.6)),
    )
    .sort(
      (a, b) =>
        b.correspondencias - a.correspondencias ||
        b.exatas - a.exatas ||
        a.extras - b.extras ||
        codigoProduto(a.produto, porQuilo).localeCompare(codigoProduto(b.produto, porQuilo)),
    );
  const melhor = pontuados[0];
  if (!melhor) return [];
  return pontuados
    .filter(
      (item) => item.correspondencias === melhor.correspondencias && item.exatas === melhor.exatas,
    )
    .slice(0, 25)
    .map((item) => item.produto);
}

/**
 * Último recurso para revisão quando a oferta é mais específica que o
 * cadastro. Ex.: "MANGA TOMMY KG" pode sugerir "MANGA KG", mas nunca uma
 * variedade conflitante como "MANGA PALMER KG". Estes itens permanecem
 * desmarcados e não participam da seleção automática.
 */
function candidatosComDescricaoMenosEspecifica(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][],
): Produto[] {
  const procurados = tokensIdentidade(nome, false);
  const tamanhos = medidas(nome);
  if (procurados.length < 2) return [];

  const base = (() => {
    if (catalogo.length < 300) return catalogo;
    const indice = indiceDoCatalogo(catalogo);
    const encontrados = new Set<Produto>();
    for (const token of procurados)
      for (const produto of indice.porToken.get(token) ?? []) encontrados.add(produto);
    return [...encontrados];
  })();

  const pontuados = base
    .filter((produto) => {
      if (
        !codigoProduto(produto, porQuilo) ||
        excluido(produto, excecoes) ||
        !tipoCompativel(nome, produto.description) ||
        !variantesCompativeis(nome, produto.description) ||
        !vinhoCompativel(nome, produto.description) ||
        !medidasCompativeis(tamanhos, produto.description)
      )
        return false;
      const encontrados = tokensIdentidade(produto.description, false);
      const ausentesNoCadastro = procurados.filter((token) => !encontrados.includes(token));
      return (
        ausentesNoCadastro.length === 1 &&
        encontrados.length > 0 &&
        encontrados.every((token) => procurados.includes(token))
      );
    })
    .map((produto) => ({
      produto,
      especificidade: tokensIdentidade(produto.description, false).length,
    }))
    .sort(
      (a, b) =>
        b.especificidade - a.especificidade ||
        codigoProduto(a.produto, porQuilo).localeCompare(codigoProduto(b.produto, porQuilo)),
    );
  const melhor = pontuados[0]?.especificidade;
  if (melhor == null) return [];
  return pontuados
    .filter((item) => item.especificidade === melhor)
    .slice(0, 25)
    .map((item) => item.produto);
}

/**
 * Oferta que lista variantes com "E" ("ÁGUA E SAL E MARIA", "PRESTIGIO E
 * GALAK", "DG E DL") fica em revisão manual e nunca é separada
 * automaticamente. Para a escolha manual, procura cada parte da lista junto
 * com a marca/tipo e a medida que vêm antes dela, e mostra os itens que cada
 * parte encontraria sozinha. Ex.: "BISC ORQUIDEA 665G AGUA E SAL" e
 * "BISC ORQUIDEA 665G MARIA", mas não "MAIZENA" nem outra gramatura.
 */
function candidatosDasVariantesListadas(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][],
): Produto[] {
  // "COM E SEM SAL" = "COM SAL" e "SEM SAL".
  const texto = semExcecoes(nome).replace(/\bcom e sem (\S+)/g, "com $1 e sem $1");
  const lista = texto.match(/(?:^|\s)com \S+ e sem\b/) ?? texto.match(/(?:^|\s)\S+\s+e\s+\S/);
  if (!lista || lista.index == null) return [];
  const prefixo = texto.slice(0, lista.index).trim();
  // Sem marca e tipo antes da lista ("COXA E SOBRECOXA") não há o que repetir.
  if (tokensIdentidade(prefixo, false).length < 2) return [];
  const partes = texto
    .slice(lista.index)
    .trim()
    .split(/\s+e\s+/)
    .filter(Boolean);
  const encontrados = new Map<string, Produto>();
  for (const parte of partes) {
    const selecao = selecionarCodigosOferta(`${prefixo} ${parte}`, catalogo, porQuilo, excecoes);
    // Parte ambígua sozinha (ex.: "TIROL COM SAL" tem tablete e pote): mostra
    // as opções dela também, todas desmarcadas.
    const achados = selecao.produtos.length ? selecao.produtos : (selecao.candidatos ?? []);
    for (const produto of achados) encontrados.set(codigoProduto(produto, porQuilo), produto);
  }
  return [...encontrados.values()];
}

/**
 * Último recurso quando o tamanho da oferta não existe no catálogo: mostra a
 * mesma marca/tipo em outros tamanhos, para escolha manual. Ex.: "INSETICIDA
 * AERO MAT INSET 420ML ORIGINAL" sem 420ML cadastrado sugere os aerossóis
 * Mat Inset de 270ML e 360ML. Aceita no máximo uma palavra da oferta sem
 * equivalente ("ORIGINAL"), fora tipo e marca. Nunca entra na seleção
 * automática.
 */
function candidatosEmOutroTamanho(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][],
): Produto[] {
  const procurados = tokensIdentidade(nome, false);
  const tamanhos = medidas(nome);
  if (!tamanhos.length || procurados.length < 3) return [];
  const base = new Set<Produto>();
  for (let indice = 0; indice < procurados.length; indice += 1)
    for (const produto of candidatosComTodosTokens(
      catalogo,
      procurados.filter((_, i) => i !== indice),
      false,
    ))
      base.add(produto);
  return [...base]
    .filter((produto) => {
      if (
        !codigoProduto(produto, porQuilo) ||
        excluido(produto, excecoes) ||
        (ehKitOuCombo(produto.description) && !ehKitOuCombo(nome)) ||
        !variantesCompativeis(nome, produto.description) ||
        !medidas(produto.description).length ||
        medidasCompativeis(tamanhos, produto.description)
      )
        return false;
      const encontrados = tokensIdentidade(produto.description, false);
      const ausentes = procurados.filter((token) => !encontrados.includes(token));
      // Tipo e marca (as duas primeiras palavras) têm que bater: "LING LEBON"
      // nunca sugere "LING AURORA", nem "REQUEIJAO DEALE" sugere "NATA DEALE".
      return ausentes.length <= 1 && procurados.slice(0, 2).every((t) => encontrados.includes(t));
    })
    .sort((a, b) => a.description.localeCompare(b.description))
    .slice(0, 25);
}

/** "t3min" = "t3" + "min": a palavra é a junção, em ordem, de 2+ partes. */
function juncaoDePartes(palavra: string, partes: string[]): boolean {
  const montar = (resto: string, usadas: number, inicio: number): boolean =>
    !resto
      ? usadas >= 2
      : partes.some(
          (parte, indice) =>
            indice >= inicio &&
            resto.startsWith(parte) &&
            montar(resto.slice(parte.length), usadas + 1, indice + 1),
        );
  return montar(palavra, 0, 0);
}

/**
 * Último recurso para revisão quando tipo, marca e medida batem e só o
 * código da variante está escrito de outro jeito: a oferta separa ou lista
 * as partes ("T3/T5 MIN", "T3 MIN") e o cadastro as junta ("T3MIN",
 * "T5MIN"), ou o contrário. Cada palavra que sobra de um lado tem que ser a
 * junção de palavras que sobram do outro. Os itens ficam desmarcados: a
 * escolha é manual, como nas linhas "X E Y". Preço e estoque não decidem.
 */
function candidatosComVarianteEscritaDiferente(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][],
): Produto[] {
  const procurados = tokensIdentidade(nome, false);
  const tamanhos = medidas(nome);
  if (!tamanhos.length || procurados.length < 3) return [];
  return candidatosComTodosTokens(catalogo, procurados.slice(0, 2), false)
    .filter((produto) => {
      if (
        !codigoProduto(produto, porQuilo) ||
        excluido(produto, excecoes) ||
        (ehKitOuCombo(produto.description) && !ehKitOuCombo(nome)) ||
        !variantesCompativeis(nome, produto.description) ||
        !vinhoCompativel(nome, produto.description) ||
        !medidas(produto.description).length ||
        !medidasCompativeis(tamanhos, produto.description)
      )
        return false;
      const encontrados = tokensIdentidade(produto.description, false);
      // Tipo e marca (as duas primeiras palavras) têm que estar no cadastro.
      if (!procurados.slice(0, 2).every((token) => encontrados.includes(token))) return false;
      const daOferta = procurados.filter((token) => !encontrados.includes(token));
      const doCadastro = encontrados.filter((token) => !procurados.includes(token));
      if (!daOferta.length || !doCadastro.length) return false;
      return (
        doCadastro.every((token) => juncaoDePartes(token, daOferta)) ||
        daOferta.every((token) => juncaoDePartes(token, doCadastro))
      );
    })
    .sort((a, b) => a.description.localeCompare(b.description))
    .slice(0, 25);
}

/**
 * Itens mostrados na escolha manual. Esta busca mantém marca/tipo, medida e
 * unidade, mas não exige a mesma variedade. Assim variantes como zero,
 * integral ou outro sabor ficam visíveis sem serem selecionadas por padrão.
 * Pelo mesmo motivo, só aqui "POTE" e "PT" são a mesma embalagem.
 */
function candidatosDaMesmaFamilia(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][],
): Produto[] {
  const identidade = tokensFamilia(nome).filter((token) => !SABORES.has(token));
  const tamanhos = medidas(nome);
  if (!identidade.length) return [];
  // Uma busca por grafia da embalagem; sem pote na oferta, só a própria.
  const buscas = identidade.some((token) => GRAFIAS_DE_POTE.includes(token))
    ? GRAFIAS_DE_POTE.map((grafia) =>
        identidade.map((token) => (GRAFIAS_DE_POTE.includes(token) ? grafia : token)),
      )
    : [identidade];
  // O índice traz só os itens que têm todos os tokens (os mesmos de
  // `tokensFamilia`), em vez de varrer o catálogo inteiro.
  const encontrados = new Set(
    buscas.flatMap((busca) => candidatosComTodosTokens(catalogo, busca, false)),
  );
  return [...encontrados].filter((produto) => {
    if (
      !codigoProduto(produto, porQuilo) ||
      excluido(produto, excecoes) ||
      !tipoCompativel(nome, produto.description) ||
      !medidasCompativeis(tamanhos, produto.description)
    )
      return false;
    const identidadeProduto = tokensFamilia(produto.description).filter(
      (token) => !SABORES.has(token),
    );
    return buscas.some((busca) => busca.every((token) => identidadeProduto.includes(token)));
  });
}

function pendente(motivo: string, candidatos: Produto[] = [], porQuilo = false): SelecaoCodigos {
  return {
    codigos: [],
    produtos: [],
    ...(candidatos.length ? { candidatos } : {}),
    nota: 0,
    motivo,
    ...(candidatos.length
      ? {
          decisoesPorCodigo: Object.fromEntries(
            candidatos.map((produto) => [
              codigoProduto(produto, porQuilo),
              {
                nome: produto.description,
                status: "descartado" as const,
                motivos: [
                  "correspondência aproximada; aguardando escolha manual",
                  motivoEstoque(produto),
                ],
              },
            ]),
          ),
        }
      : {}),
  };
}

/** Palavras de todos os itens do catálogo (as mesmas do índice de pesquisa). */
function palavrasDoCatalogo(catalogo: Produto[]): Iterable<string> {
  if (catalogo.length >= 300) return indiceDoCatalogo(catalogo).porToken.keys();
  return new Set(catalogo.flatMap((produto) => tokensIdentidade(produto.description, false)));
}

/** Troca (ou tira) uma palavra inteira do nome, sem depender de acento ou caixa. */
function trocarPalavra(nome: string, palavra: string, nova: string): string | null {
  const semAcento = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const trocado = semAcento.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])${palavra}(?![\\p{L}\\p{N}])`, "giu"),
    nova,
  );
  return trocado === semAcento ? null : trocado.replace(/\s+/g, " ").trim();
}

/** Uma palavra escrita de um jeito e a palavra única que ela é no outro lado. */
export interface PalavraColada {
  /** Como a descrição procurada escreve ("newbraz"). */
  procurada: string;
  /** A única palavra conhecida que a contém no fim, ou o contrário ("rapnewbraz"). */
  conhecida: string;
}

/**
 * Marca ou linha grudada a outra palavra ("NEWBRAZ" na oferta = "RAPNEWBRAZ"
 * no ERP). Regra global: uma palavra procurada com 5 letras ou mais que não
 * existe entre as palavras conhecidas, e que forma o fim de uma única palavra
 * conhecida com até 4 letras a mais (ou o contrário), corresponde a essa
 * palavra. Nenhuma ou mais de uma palavra possível: sem correspondência.
 *
 * Função pura, sem catálogo: a aba Ofertas passa as palavras do catálogo e a
 * aba Reativação as do lote de campanhas, com a mesma regra.
 */
export function acharPalavrasColadas(
  procuradas: Iterable<string>,
  conhecidas: ReadonlySet<string>,
): PalavraColada[] {
  const resultado: PalavraColada[] = [];
  for (const procurada of procuradas) {
    if (!/^[a-z]{5,}$/.test(procurada) || conhecidas.has(procurada)) continue;
    const coladas = [...conhecidas].filter(
      (palavra) =>
        /^[a-z]{5,}$/.test(palavra) &&
        palavra !== procurada &&
        Math.abs(palavra.length - procurada.length) <= 4 &&
        (palavra.endsWith(procurada) || procurada.endsWith(palavra)),
    );
    if (coladas.length === 1) resultado.push({ procurada, conhecida: coladas[0]! });
  }
  return resultado;
}

/**
 * Nome da oferta com as palavras coladas trocadas pela forma do catálogo
 * (`acharPalavrasColadas`). O nome trocado passa por todas as regras de
 * seleção; sem troca possível, devolve `null`.
 */
function nomeComPalavraColada(
  nome: string,
  catalogo: Produto[],
): { nome: string; trocas: string[] } | null {
  const procurados = tokensIdentidade(nome, false).filter((token) => /^[a-z]{5,}$/.test(token));
  if (!procurados.length) return null;
  const doCatalogo = new Set(palavrasDoCatalogo(catalogo));
  let resultado = nome;
  const trocas: string[] = [];
  for (const { procurada, conhecida } of acharPalavrasColadas(procurados, doCatalogo)) {
    const trocado = trocarPalavra(resultado, procurada, conhecida.toUpperCase());
    if (!trocado) continue;
    resultado = trocado;
    trocas.push(`${procurada.toUpperCase()} = ${conhecida.toUpperCase()}`);
  }
  return trocas.length ? { nome: resultado, trocas } : null;
}

/** Acrescenta um motivo aos itens incluídos de uma seleção. */
function comMotivoDosIncluidos(selecao: SelecaoCodigos, motivo: string): SelecaoCodigos {
  return {
    ...selecao,
    decisoesPorCodigo: Object.fromEntries(
      Object.entries(selecao.decisoesPorCodigo ?? {}).map(([codigo, decisao]) => [
        codigo,
        decisao.status === "incluido"
          ? { ...decisao, motivos: [...decisao.motivos, motivo] }
          : decisao,
      ]),
    ),
  };
}

/** Seleção exata por palavras normalizadas. Ambiguidades ficam visíveis para revisão. */
export function selecionarCodigosOferta(
  nome: string,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][] = [],
  preco: number | null = null,
): SelecaoCodigos {
  const canonico = semExcecoes(nome);
  if (/\brepolho\b/.test(canonico) && !/\b(?:verde|roxo)\b/.test(canonico)) nome += " verde";
  if (/\bbrocolis\b/.test(canonico) && !/\bhibrido\b/.test(canonico)) nome += " hibrido";
  const alternativas = alternativasExplicitas(nome);
  if (alternativas.length > 1) {
    const resultados = alternativas.map((alternativa) =>
      selecionarCodigosOferta(alternativa, catalogo, porQuilo, excecoes, preco),
    );
    const pendentes = resultados.filter((resultado) => !resultado.codigos.length);
    if (pendentes.length)
      return pendente(
        `Não encontrei todos os produtos separados por "ou": ${alternativas.join(" / ")}.`,
        resultados.flatMap((resultado) => resultado.candidatos ?? resultado.produtos),
        porQuilo,
      );
    const produtos = resultados.flatMap((resultado) => resultado.produtos);
    return {
      produtos,
      candidatos: resultados.flatMap((resultado) => resultado.candidatos ?? resultado.produtos),
      codigos: normalizarCodigos(resultados.flatMap((resultado) => resultado.codigos)),
      nota: Math.min(...resultados.map((resultado) => resultado.nota)),
      motivo: resultados.find((resultado) => resultado.motivo)?.motivo ?? null,
      decisoesPorCodigo: Object.assign(
        {},
        ...resultados.map((resultado) => resultado.decisoesPorCodigo ?? {}),
      ),
    };
  }
  const sabores = saboresSolicitados(nome),
    tamanhos = medidas(nome),
    tokens = tokensIdentidade(nome, sabores);
  if (!tokens.length) return pendente("Informe a identidade do produto.");
  const indice = catalogo.length >= 300 ? indiceDoCatalogo(catalogo) : null;
  // Com índice, só as descrições idênticas entram; antes, sem descrição
  // idêntica, o catálogo inteiro era renormalizado só para achar nenhuma.
  const nomeNormalizado = normalizarTexto(nome);
  const exatos = (indice ? (indice.exatos.get(nomeNormalizado) ?? []) : catalogo).filter(
    (item) =>
      normalizarTexto(item.description) === nomeNormalizado &&
      codigoProduto(item, porQuilo) &&
      !excluido(item, excecoes),
  );
  // Uma descrição idêntica à do catálogo já identifica o cadastro com
  // precisão, mesmo quando o nome não informa uma gramatura. A exigência de
  // medida permanece apenas quando é necessário expandir sabores da família.
  if (sabores && !tamanhos.length && !expansaoSemMedidaPermitida(nome) && !exatos.length)
    return pendente("Informe a gramatura para reunir os sabores.");
  if (FAMILIAS.some((f) => f.filter((v) => variantesDoTexto(nome).has(v)).length > 1))
    return pendente("Separe as variantes da oferta.");
  // "COM E SEM SAL" (e outros "com e sem" fora de gás/álcool, que viram duas
  // ofertas) fica sempre em revisão manual, com as duas versões listadas.
  if (/\bcom e sem\b/.test(canonico)) {
    const listadas = candidatosDasVariantesListadas(nome, catalogo, porQuilo, excecoes);
    return pendente(
      listadas.length
        ? "A oferta lista mais de uma variante. Marque abaixo as que entram na oferta."
        : "Nenhum código compatível encontrado no catálogo.",
      listadas,
      porQuilo,
    );
  }
  const candidatosCatalogo = candidatosComTodosTokens(catalogo, tokens, sabores).filter((item) => {
    if (exatos.includes(item)) return true;
    if (ehKitOuCombo(item.description) && !ehKitOuCombo(nome)) return false;
    if (
      !codigoProduto(item, porQuilo) ||
      excluido(item, excecoes) ||
      !tipoCompativel(nome, item.description) ||
      !variantesCompativeis(nome, item.description) ||
      !vinhoCompativel(nome, item.description)
    )
      return false;
    const ts = medidas(item.description);
    if (!medidasCompativeis(tamanhos, item.description)) return false;
    if (tamanhos.length === 1 && !sabores && tamanhos.length !== ts.length) return false;
    const identidade = tokensIdentidade(item.description, sabores);
    return tokens.every((t) => identidade.includes(t));
  });
  const candidatosRevisao = [
    ...new Map(
      [...candidatosCatalogo, ...candidatosDaMesmaFamilia(nome, catalogo, porQuilo, excecoes)].map(
        (produto) => [codigoProduto(produto, porQuilo), produto] as const,
      ),
    ).values(),
  ].filter((produto) => Boolean(codigoProduto(produto, porQuilo)));
  if (!candidatosCatalogo.length) {
    const aproximados = candidatosAproximados(nome, catalogo, porQuilo, excecoes);
    const menosEspecificos = candidatosComDescricaoMenosEspecifica(
      nome,
      catalogo,
      porQuilo,
      excecoes,
    );
    // Item 16 (global): no hortifrúti por Kg, a oferta pode trazer uma
    // variedade ou origem que o cadastro genérico não tem ("MANGA TOMMY KG",
    // "PÊSSEGO NACIONAL KG" -> "MANGA KG", "PESSEGO KG"). Só vale quando esse
    // item genérico é o único candidato; com mais de um (ou com aproximações
    // por grafia parecida), segue para revisão.
    const generico = menosEspecificos[0];
    if (porQuilo && generico && menosEspecificos.length === 1 && !aproximados.length) {
      const codigo = codigoProduto(generico, porQuilo);
      const qualificadores = tokens.filter(
        (token) => !tokensIdentidade(generico.description, false).includes(token),
      );
      return {
        produtos: [generico],
        candidatos: [generico],
        codigos: [codigo],
        nota: 1,
        motivo: null,
        decisoesPorCodigo: {
          [codigo]: {
            nome: generico.description,
            status: "incluido",
            motivos: [
              "único item genérico por Kg compatível",
              `qualificador da oferta sem equivalente no cadastro: ${qualificadores.join(", ")}`,
              motivoEstoque(generico),
            ],
          },
        },
      };
    }
    // Fora das listas "X E Y" (sempre em revisão manual), duas tolerâncias
    // globais. Ambas refazem a seleção com o nome ajustado, então valem todas
    // as regras de marca, variante, medida, kit, fardo e estoque.
    if (!/\be\b/.test(canonico)) {
      // Palavra colada no cadastro: "BATATA CONG NEWBRAZ 2KG" acha
      // "BATATA CONG RAPNEWBRAZ 2KG TRAD".
      const colada = nomeComPalavraColada(nome, catalogo);
      if (colada) {
        const selecao = selecionarCodigosOferta(colada.nome, catalogo, porQuilo, excecoes, preco);
        if (selecao.codigos.length)
          return comMotivoDosIncluidos(
            selecao,
            `palavra da oferta colada a outra no cadastro: ${colada.trocas.join(", ")}`,
          );
      }
      // Proteína base que o cadastro não escreve: "STEAK DE FRANGO NOBRE
      // 100G" acha "EMPANADO STEAK NOBRE 100G". Só para a carne do produto
      // (FRANGO, PEIXE...); aroma e sabor (LAVANDA, MORANGO) continuam
      // exigidos fora do Kg (item 16). Só quando tipo, marca e medida bastam:
      // nenhum item dessa família nomeia sabor ou carne (senão ela decide e
      // fica em revisão) e o cadastro só acrescenta palavra de preparo
      // (EMPANADO, TEMPERADO...).
      const saboresDaOferta = tokens.filter((token) => PROTEINAS_BASE.has(token));
      if (saboresDaOferta.length && tokens.length - saboresDaOferta.length >= 2) {
        let semSabor: string | null = nome;
        for (const sabor of saboresDaOferta)
          semSabor = semSabor && trocarPalavra(semSabor, sabor, " ");
        const selecao = semSabor
          ? selecionarCodigosOferta(semSabor, catalogo, porQuilo, excecoes, preco)
          : null;
        const semSaborNomeado = (produto: Produto) =>
          tokensIdentidade(produto.description, false).every(
            (token) => !SABORES.has(token) && !PROTEINAS_BASE.has(token),
          );
        if (
          selecao?.codigos.length &&
          (selecao.candidatos ?? selecao.produtos).every(semSaborNomeado) &&
          selecao.produtos.every((produto) =>
            tokensIdentidade(produto.description, false)
              .filter((token) => !tokens.includes(token))
              .every((token) => PREPAROS_DE_PRODUTO.has(token)),
          )
        )
          return comMotivoDosIncluidos(
            selecao,
            `carne da oferta sem equivalente no cadastro (nenhum item da família nomeia sabor ou carne): ${saboresDaOferta.join(", ")}`,
          );
      }
    }
    const variantesListadas = candidatosDasVariantesListadas(nome, catalogo, porQuilo, excecoes);
    const candidatosVisiveis = [
      ...new Map(
        [...variantesListadas, ...aproximados, ...menosEspecificos, ...candidatosRevisao].map(
          (produto) => [codigoProduto(produto, porQuilo), produto] as const,
        ),
      ).values(),
    ];
    const varianteEscritaDiferente = candidatosVisiveis.length
      ? []
      : candidatosComVarianteEscritaDiferente(nome, catalogo, porQuilo, excecoes);
    if (varianteEscritaDiferente.length)
      return pendente(
        "Tipo, marca e tamanho batem, mas a variante está escrita de outro jeito no cadastro. Marque abaixo as que entram na oferta.",
        varianteEscritaDiferente,
        porQuilo,
      );
    const outrosTamanhos = candidatosVisiveis.length
      ? []
      : candidatosEmOutroTamanho(nome, catalogo, porQuilo, excecoes);
    if (outrosTamanhos.length)
      return pendente(
        "Este tamanho não está no catálogo. Abaixo, a mesma marca em outros tamanhos, para escolha manual.",
        outrosTamanhos,
        porQuilo,
      );
    return pendente(
      variantesListadas.length > 1
        ? "A oferta lista mais de uma variante. Marque abaixo as que entram na oferta."
        : candidatosVisiveis.length
          ? "Não encontrei uma correspondência exata. Selecione abaixo um dos itens aproximados."
          : "Nenhum código compatível encontrado no catálogo.",
      candidatosVisiveis,
      porQuilo,
    );
  }
  if (ehVinho(nome) && !vinhoTemMarcaOuLinha(nome))
    return pendente(
      "Informe a marca ou a linha do vinho antes de selecionar os códigos.",
      candidatosCatalogo,
      porQuilo,
    );

  // Primeiro resolve identidade, quantidade, tipo e variedade. O estoque só
  // participa depois, caso ainda existam famílias semanticamente empatadas.
  const conservacao = semExcecoes(nome).match(/\b(?:congelado|resfriado)\b/)?.[0];
  const conservacaoConfirmada = conservacao
    ? candidatosCatalogo.filter((p) => semExcecoes(p.description).split(" ").includes(conservacao))
    : [];
  const semApresentacaoNaoSolicitada = candidatosCatalogo.filter((produto) =>
    tokensIdentidade(produto.description, sabores)
      .filter((token) => !tokens.includes(token))
      .every((token) => !APRESENTACOES_DE_PRODUTO.has(token)),
  );
  const candidatosNaApresentacao = semApresentacaoNaoSolicitada.length
    ? semApresentacaoNaoSolicitada
    : candidatosCatalogo;
  const semPreparoNaoSolicitado = candidatosNaApresentacao.filter((produto) =>
    tokensIdentidade(produto.description, sabores)
      .filter((token) => !tokens.includes(token))
      .every((token) => !PREPAROS_DE_PRODUTO.has(token)),
  );
  let candidatosPreferidos = conservacaoConfirmada.length
    ? conservacaoConfirmada
    : semPreparoNaoSolicitado.length
      ? semPreparoNaoSolicitado
      : candidatosNaApresentacao;
  const aguardarEscolha = (
    motivo: string,
    motivoDoItem: string,
    identidade = "marca e identidade compatíveis",
  ): SelecaoCodigos => ({
    codigos: [],
    produtos: [],
    candidatos: candidatosRevisao,
    nota: 0,
    decisoesPorCodigo: Object.fromEntries(
      candidatosRevisao.map((produto) => [
        codigoProduto(produto, porQuilo),
        {
          nome: produto.description,
          status: "descartado" as const,
          motivos: [
            identidade,
            tamanhos.length
              ? `quantidade compatível: ${tamanhos.join(", ")}`
              : "quantidade não exigida",
            motivoDoItem,
            motivoEstoque(produto),
          ],
        },
      ]),
    ),
    motivo,
  });

  // Item 13 (global): cerveja sem estilo na oferta fica com a Pilsen/Lager ou
  // com o cadastro sem estilo. Os demais estilos ficam para seleção manual.
  const cervejaSemEstilo = /\bcerveja\b/.test(semExcecoes(nome)) && !estiloDaCerveja(nome);
  if (cervejaSemEstilo && candidatosPreferidos.some((p) => estiloDaCerveja(p.description))) {
    const padrao = candidatosPreferidos.filter((produto) => {
      const estilo = estiloDaCerveja(produto.description);
      return !estilo || ESTILO_PADRAO_CERVEJA.test(estilo);
    });
    if (padrao.length) candidatosPreferidos = padrao;
    else if (new Set(candidatosPreferidos.map((p) => estiloDaCerveja(p.description))).size > 1)
      return aguardarEscolha(
        "A oferta não diz o estilo da cerveja e não há Pilsen compatível. Selecione abaixo os estilos que entram.",
        "aguardando escolha manual do estilo",
      );
  }

  // Item 14 (global): oferta sem marca e catálogo com mais de uma marca do
  // mesmo produto: ninguém é escolhido sozinho (nem pelo estoque nem pela
  // descrição mais curta). Vai para revisão com todas as marcas.
  if (!exatos.length) {
    const mesmoProduto = candidatosPreferidos.filter((produto) =>
      comecaPelaOferta(produto.description, tokens),
    );
    const marcas = mesmoProduto.map((produto) => marcaNaoNomeada(produto.description, tokens));
    const distintas = [...new Set(marcas)];
    if (mesmoProduto.length > 1 && marcas.every(Boolean) && distintas.length > 1)
      return aguardarEscolha(
        `A oferta não informa a marca e ${distintas.length} marcas são compatíveis (${distintas
          .map((marca) => marca!.toUpperCase())
          .join(", ")}). Selecione abaixo quais entram.`,
        "aguardando escolha manual da marca",
        "identidade compatível; marca não informada na oferta",
      );
  }
  const extras = candidatosPreferidos.map((produto) => ({
    produto,
    tokens: tokensIdentidade(produto.description, sabores).filter(
      (token) => !tokens.includes(token),
    ),
  }));
  const extrasComuns = extras.length
    ? extras[0]!.tokens.filter((token) => extras.every((item) => item.tokens.includes(token)))
    : [];
  const variantesTecnicas = extras.map((item) =>
    item.tokens.filter((token) => !extrasComuns.includes(token)),
  );
  const agruparVariantesTecnicas =
    !sabores &&
    candidatosPreferidos.length > 1 &&
    variantesTecnicas.every(
      (variantes) => variantes.length === 1 && /^[a-z0-9]{1,3}$/.test(variantes[0]!),
    ) &&
    new Set(variantesTecnicas.map((variantes) => variantes[0])).size ===
      candidatosPreferidos.length;
  const agruparVariantesAdicionais =
    !sabores &&
    !exatos.length &&
    candidatosPreferidos.length > 1 &&
    extras.every(
      (item) =>
        item.tokens.length > 0 &&
        semExcecoes(item.produto.description).startsWith(`${semExcecoes(nome)} `) &&
        item.tokens.every(
          (token) => !FORMATOS_DE_PRODUTO.has(token) && !PREPAROS_DE_PRODUTO.has(token),
        ),
    );
  // Se a identidade, a marca e as medidas já coincidem, diferenças compostas
  // apenas por aroma/sabor são variantes da mesma oferta. Isso independe da
  // posição desses termos na descrição do ERP.
  const agruparVariantesSensoriais =
    !sabores &&
    candidatosPreferidos.length > 1 &&
    variantesTecnicas.every(
      (variantes) => variantes.length > 0 && variantes.every((token) => SABORES.has(token)),
    );
  const agruparVariantesCatalogo =
    agruparVariantesTecnicas || agruparVariantesAdicionais || agruparVariantesSensoriais;
  const menorQuantidade = Math.min(...extras.map((item) => item.tokens.length));
  const chaveDaFamilia = tamanhos.length > 1 ? chaveFamiliaSemMedidas : chaveFamilia;
  // Versão padrão que tem preferência quando entra junto com outra linha (item 15).
  let preferidos: Produto[] = [];
  let maisEspecificos =
    exatos.length && !sabores
      ? candidatosPreferidos.filter((item) =>
          exatos.some((exato) => chaveFamilia(exato, false) === chaveFamilia(item, false)),
        )
      : sabores
        ? candidatosPreferidos
        : agruparVariantesCatalogo
          ? candidatosPreferidos
          : extras
              .filter((item) => item.tokens.length === menorQuantidade)
              .map((item) => item.produto);
  if (
    !exatos.length &&
    !sabores &&
    !agruparVariantesCatalogo &&
    !maisEspecificos.some((produto) => Number(produto.stock_quantity) > 0)
  ) {
    const familiasComSaldo = new Set(
      candidatosPreferidos
        .filter(
          (produto) =>
            Number(produto.stock_quantity) > 0 &&
            !tokensIdentidade(produto.description, false)
              .filter((token) => !tokens.includes(token))
              .some((token) => FORMATOS_DE_PRODUTO.has(token)),
        )
        .map((produto) => chaveDaFamilia(produto, false)),
    );
    if (familiasComSaldo.size === 1) {
      const familiaComSaldo = [...familiasComSaldo][0]!;
      const linhaComSaldo = candidatosPreferidos.filter(
        (produto) => chaveDaFamilia(produto, false) === familiaComSaldo,
      );
      // Item 15 (global): a oferta não pede linha extra e a versão padrão está
      // sem estoque. A linha com saldo ("ESSENCIAL") entra junto, mas a padrão
      // continua na frente (primeiro código, nome e imagem da oferta).
      const padrao = maisEspecificos.filter((produto) => !linhaComSaldo.includes(produto));
      if (padrao.length && familias(padrao).size === 1) {
        preferidos = padrao;
        maisEspecificos = [...padrao, ...linhaComSaldo];
      } else maisEspecificos = linhaComSaldo;
    } else if (familiasComSaldo.size > 1 && menorQuantidade > 0) {
      // Nenhuma descrição é a versão padrão (todas têm palavras a mais, como
      // sabores), a mais curta está sem estoque e várias outras têm saldo: o
      // tamanho do nome não decide sozinho. Com versão padrão de verdade
      // ("TRADICIONAL"), o item 15 acima continua valendo.
      maisEspecificos = candidatosPreferidos;
    }
  }
  function familias(produtos: Produto[]) {
    return new Set(produtos.map((p) => chaveDaFamilia(p, sabores)));
  }
  let familiasSelecionadas = familias(maisEspecificos);
  let familiaEscolhidaPorEstoque: string | null = null;
  let estoqueUsadoNoDesempate = false;
  if (
    !sabores &&
    !agruparVariantesCatalogo &&
    !preferidos.length &&
    familiasSelecionadas.size > 1
  ) {
    const familiasComEstoque = new Set(
      maisEspecificos
        .filter((produto) => produto.stock_quantity != null && produto.stock_quantity > 0)
        .map((produto) => chaveDaFamilia(produto, sabores)),
    );
    if (familiasComEstoque.size === 1) {
      familiaEscolhidaPorEstoque = [...familiasComEstoque][0]!;
      maisEspecificos = maisEspecificos.filter(
        (produto) => chaveDaFamilia(produto, sabores) === familiaEscolhidaPorEstoque,
      );
      familiasSelecionadas = new Set([familiaEscolhidaPorEstoque]);
      estoqueUsadoNoDesempate = true;
    }
  }
  if (
    !sabores &&
    !agruparVariantesCatalogo &&
    !preferidos.length &&
    familiasSelecionadas.size !== 1
  )
    return aguardarEscolha(
      "Mais de uma família de produtos corresponde à descrição. Selecione abaixo quais itens entram na oferta.",
      "aguardando escolha manual entre famílias diferentes",
    );
  const porCodigo = (a: Produto, b: Produto) =>
    codigoProduto(a, porQuilo).localeCompare(codigoProduto(b, porQuilo));
  // A versão padrão (item 15) vem antes; o resto segue a ordem dos códigos.
  const produtos = [
    ...[...preferidos].sort(porCodigo),
    ...maisEspecificos.filter((produto) => !preferidos.includes(produto)).sort(porCodigo),
  ];
  const codigosIncluidos = new Set(produtos.map((p) => codigoProduto(p, porQuilo)));
  const decisoesPorCodigo: NonNullable<SelecaoCodigos["decisoesPorCodigo"]> = Object.fromEntries(
    candidatosRevisao.map((produto) => {
      const codigo = codigoProduto(produto, porQuilo);
      const incluido = codigosIncluidos.has(codigo);
      const motivos = [
        "marca e identidade compatíveis",
        tamanhos.length
          ? `quantidade compatível: ${tamanhos.join(", ")}`
          : "quantidade não exigida",
        `unidade compatível: ${porQuilo ? "peso" : "unidade"}`,
        sabores ? "variedade aceita pela regra da família" : "variedade compatível",
        "tipo de produto compatível",
        motivoEstoque(produto),
      ];
      if (
        !incluido &&
        estoqueUsadoNoDesempate &&
        produto.stock_quantity != null &&
        produto.stock_quantity <= 0
      )
        motivos.push("descartado no último desempate: estoque zerado");
      else if (!incluido && estoqueUsadoNoDesempate && produto.stock_quantity == null)
        motivos.push("descartado no último desempate: estoque não informado");
      else if (incluido && preferidos.includes(produto))
        motivos.push("versão padrão: tem preferência sobre as outras linhas");
      else if (incluido && preferidos.length)
        motivos.push(
          "linha não pedida na oferta: entra junto porque a versão padrão está sem estoque",
        );
      else if (!incluido && cervejaSemEstilo && estiloDaCerveja(produto.description))
        motivos.push("outro estilo de cerveja: a oferta não diz o estilo (padrão: Pilsen)");
      else if (!incluido && ehKitOuCombo(produto.description) && !ehKitOuCombo(nome))
        motivos.push("kit ou combo: só entra quando a oferta fala em kit");
      else if (!incluido && !variantesCompativeis(nome, produto.description))
        motivos.push("outra variedade da mesma família; disponível para seleção manual");
      else if (!incluido) motivos.push("descartado por pertencer a uma família menos específica");
      const status: "incluido" | "descartado" = incluido ? "incluido" : "descartado";
      return [codigo, { nome: produto.description, status, motivos }];
    }),
  );
  return {
    produtos,
    candidatos: candidatosRevisao,
    codigos: normalizarCodigos(produtos.map((p) => codigoProduto(p, porQuilo))),
    nota: 1,
    // O custo acima do preço Clube é conferido na oferta (custoAcimaDoClube em
    // processar-ofertas.ts), que acompanha códigos e preço editados.
    motivo: null,
    decisoesPorCodigo,
  };
}
/** Compatibilidade com os consumidores antigos; sugestão anterior não resolve ambiguidades. */
export function codigosDaFamiliaOferta(
  nome: string,
  _produto: Produto | undefined,
  catalogo: Produto[],
  porQuilo: boolean,
  excecoes: string[][] = [],
  precoOferta: number | null = null,
): string[] {
  return selecionarCodigosOferta(nome, catalogo, porQuilo, excecoes, precoOferta).codigos;
}
export function normalizarCodigos(codigos: string[]): string[] {
  return [
    ...new Set(
      codigos
        .flatMap((v) => String(v ?? "").split(/[;,|\n]+/))
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
}

/** Expande pares explícitos; nunca divide sabores. Mantém as exclusões no nome. */
export function separarVariantesOferta(nome: string): string[] {
  nome = nome.replace(
    /\b(?:c\/|com)\s+e\s+(?:s\/|sem)\s*(g[aá]s|[aá]lcool)\b/gi,
    "com $1 e sem $1",
  );
  if (/\btrad(?:icional)?\s+e\s+extra\s+forte\b/i.test(nome))
    return [
      nome.replace(/\btrad(?:icional)?\s+e\s+extra\s+forte\b/i, "tradicional"),
      nome.replace(/\btrad(?:icional)?\s+e\s+extra\s+forte\b/i, "extra forte"),
    ];
  const variantes = variantesDoTexto(nome);
  const familias = FAMILIAS.filter((f) => f.filter((v) => variantes.has(v)).length > 1);
  if (!familias.length) return [nome];
  let base = nome
    .split(/\bexceto\b/i)[0]!
    .replace(/\bcom\s+e\s+sem\s+g[aá]s\b/gi, "com gás e sem gás")
    .replace(/\bcom\s+e\s+sem\s+[aá]lcool\b/gi, "com álcool e sem álcool");
  const formas: Record<Variante, RegExp> = {
    tradicional: /\btrad(?:icional)?\b/gi,
    zero: /\bzero\b/gi,
    branco: /\b(?:branco|bco)\b/gi,
    parboilizado: /\bparb(?:o(?:il(?:izado)?)?)?\b/gi,
    refinado: /\brefinado\b/gi,
    demerara: /\bdemerara\b/gi,
    integral: /\binte(?:gral)?\b/gi,
    semidesnatado: /\bsemi(?:desnatado)?\b/gi,
    desnatado: /\bdesn(?:atado)?\b/gi,
    com_gas: /\b(?:com|c\s*\/?)\s*g[aá]s\b/gi,
    sem_gas: /\b(?:sem|s\s*\/?)\s*g[aá]s\b/gi,
    com_alcool: /\b(?:com|c\s*\/?)\s*[aá]lcool\b/gi,
    sem_alcool: /\b(?:sem|s\s*\/?)\s*[aá]lcool\b/gi,
  };
  for (const familia of familias) for (const v of familia) base = base.replace(formas[v], "§");
  base = base
    .replace(/§(?:\s*(?:e|ou|[/,+])?\s*§)*/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const excecao = nome.match(/\bexceto\b.*$/i)?.[0] ?? "";
  let nomes = [base];
  for (const familia of familias)
    nomes = nomes.flatMap((n) =>
      familia.filter((v) => variantes.has(v)).map((v) => n + " " + v.replaceAll("_", " ")),
    );
  return nomes.map((n) => (n + " " + excecao).trim());
}

/** Versão assumida quando o cadastro não cita a variante da família. */
const VARIANTE_COMUM: Partial<Record<Variante, Variante>> = {
  zero: "tradicional",
  sem_gas: "com_gas",
  sem_alcool: "com_alcool",
  parboilizado: "branco",
  demerara: "refinado",
};

/**
 * Separação pelo que foi marcado (decisão do emanuel, 11/12/2026): quando a
 * oferta não cita a variante (`LEITE DALIA 1L`) e os códigos marcados são de
 * variantes excludentes diferentes (integral, semi, desnatado), o botão
 * "Separar produtos" cria uma linha por variante. Os códigos da mesma
 * variante (EAN principal e adicionais) ficam juntos. Nada é marcado
 * sozinho: só reparte o que já está na oferta. Devolve `null` quando os
 * códigos não formam pelo menos duas variantes distintas sem ambiguidade.
 */
export function separarCodigosPorVariante(
  nomeOferta: string,
  codigos: readonly string[],
  descricaoPorCodigo: Readonly<Record<string, string | undefined>>,
): Array<{ variantes: string; codigos: string[] }> | null {
  if (codigos.length < 2) return null;
  const pedidas = variantesDoTexto(nomeOferta);
  const oferta = semExcecoes(nomeOferta);
  const descricoes = codigos.map((codigo) => descricaoPorCodigo[codigo] ?? "");
  if (descricoes.some((descricao) => !descricao.trim())) return null;
  // Variante de cada código em cada família que a oferta não citou.
  const porFamilia: Variante[][] = [];
  for (const familia of FAMILIAS) {
    if (familia.some((v) => pedidas.has(v))) continue;
    if (familia.includes("branco") && !/\barroz\b/.test(oferta)) continue;
    if (familia.includes("refinado") && !/\bacucar\b/.test(oferta)) continue;
    if (
      familia.includes("integral") &&
      (!/\bleite\b/.test(oferta) || /\b(?:leite condensado|creme (?:de )?leite)\b/.test(oferta))
    )
      continue;
    const comum = familia.map((v) => VARIANTE_COMUM[v]).find(Boolean);
    const lidas = descricoes.map((descricao) => {
      const achadas = familia.filter((v) => variantesDoTexto(descricao).has(v));
      return achadas.length === 1 ? achadas[0]! : achadas.length ? null : (comum ?? undefined);
    });
    if (lidas.every((v) => v === undefined)) continue;
    // Uma família sem versão comum (leite) com código sem teor, ou dois teores
    // no mesmo cadastro, deixa a separação ambígua.
    if (lidas.some((v) => !v)) return null;
    porFamilia.push(lidas as Variante[]);
  }
  const grupos = new Map<string, { variantes: Variante[]; codigos: string[] }>();
  codigos.forEach((codigo, i) => {
    const variantes = porFamilia.map((lidas) => lidas[i]!);
    const chave = variantes.join("|");
    const grupo = grupos.get(chave) ?? { variantes, codigos: [] };
    grupo.codigos.push(codigo);
    grupos.set(chave, grupo);
  });
  if (grupos.size < 2) return null;
  // O nome leva as variantes que não são a versão comum, com o teor antes de
  // "zero" (`semidesnatado zero`). A versão comum só entra quando sem ela duas
  // linhas ficariam com o mesmo nome ou uma repetiria o nome da oferta.
  const variaveis = porFamilia.map((lidas) => new Set(lidas).size > 1);
  const comuns = new Set(Object.values(VARIANTE_COMUM));
  const rotular = (variantes: Variante[], comComum: boolean) =>
    [...variantes]
      .reverse()
      .filter((v, f) => (comComum && variaveis[variantes.length - 1 - f]) || !comuns.has(v))
      .map((v) => v.replaceAll("_", " "))
      .join(" ");
  const lista = [...grupos.values()];
  const simples = lista.map((grupo) => rotular(grupo.variantes, false));
  const comComum = simples.some((r) => !r) || new Set(simples).size < simples.length;
  return lista.map((grupo, i) => ({
    variantes: comComum ? rotular(grupo.variantes, true) : simples[i]!,
    codigos: grupo.codigos,
  }));
}

/**
 * Separa alternativas antes da medida somente quando o catálogo comprova
 * duas famílias distintas. Isso permite interpretar "marca A e marca B"
 * sem dividir marcas compostas que apontam para o mesmo cadastro.
 */
export function separarMarcasOferta(nome: string, catalogo: Produto[]): string[] {
  const conjuncao = /^(.*?\b)([\p{L}\d]+)\s+e\s+([\p{L}\d]+)(\s+.*)$/iu.exec(nome);
  if (!conjuncao) return [nome];
  const indiceMedida = nome.search(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l)\b/i);
  const indiceConjuncao = nome.toLowerCase().indexOf(" e ");
  if (indiceMedida < 0 || indiceConjuncao > indiceMedida) return [nome];

  const alternativasOriginais = [conjuncao[2]!, conjuncao[3]!];
  const alternativasCanonicas = alternativasOriginais.map((alternativa) =>
    textoCanonico(alternativa),
  );
  if (
    alternativasCanonicas.every(
      (alternativa) => SABORES.has(alternativa) || VARIEDADES_HORTIFRUTI.has(alternativa),
    )
  )
    return [nome];

  const prefixo = conjuncao[1] ?? "";
  const sufixo = conjuncao[4] ?? "";
  const alternativas = alternativasOriginais.map((alternativa) =>
    `${prefixo}${alternativa}${sufixo}`.replace(/\s+/g, " ").trim(),
  );
  const conjuntos = alternativas.map((alternativa) => {
    const selecao = selecionarCodigosOferta(alternativa, catalogo, false);
    return new Set(selecao.codigos);
  });
  if (conjuntos.some((conjunto) => !conjunto.size)) return [nome];
  if ([...conjuntos[0]!].some((codigo) => conjuntos[1]!.has(codigo))) return [nome];
  return alternativas;
}
