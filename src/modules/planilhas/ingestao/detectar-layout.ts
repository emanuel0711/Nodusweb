import { lerPreco } from "@/shared/texto";
import { limparEan } from "@/shared/codigos";
import { valorDoCampo, type LinhaPlanilha } from "../campos";
import { erroDoMapeamento, lerTextoDaCelula, separarLimiteDoNome } from "./aplicar-mapeamento";
import { cabecalhoExpandido, normalizarCabecalhoIngestao, notaDoCabecalho } from "./sinonimos";
import {
  CAMPOS_OFERTA,
  type CampoOferta,
  type CandidatoColuna,
  type ColunasMapeadas,
  type LeituraParaIngestao,
  type MapeamentoColunas,
  type PerfilLayout,
  type ResultadoDeteccao,
} from "./tipos";

/** Linhas de dados olhadas para decidir; o resto da planilha não é lido aqui. */
const AMOSTRA = 50;
/** O cabeçalho é procurado nas mesmas 25 primeiras linhas de `lerPlanilha`. */
const LINHAS_DO_CABECALHO = 25;
/** Nota mínima para uma coluna ser sugerida para um campo. */
const NOTA_MINIMA = 0.5;
/** Nota mínima dos campos obrigatórios para aplicar sem perguntar. */
const NOTA_AUTOMATICA = 0.8;
/** Nota máxima do nome achado só pelo conteúdo, sem cabeçalho conhecido. */
const NOTA_NOME_SEM_CABECALHO = 0.6;
/** Nota do cabeçalho que contém um sinônimo sem ser igual a ele. */
const NOTA_CABECALHO_PARECIDO = 0.7;
/** Distância mínima para o 2º candidato; abaixo disso, pergunta. */
const FOLGA = 0.15;
/** Fração das linhas em que uma coluna de preço é menor que a outra (De/Por). */
const DOMINIO_DE_POR = 0.8;
/**
 * Fração das células com preço Clube legível no texto para a coluna ser
 * de texto com preços. Metade basta: as outras entram só com o nome, sem
 * preço, e são contadas no aviso.
 */
const TEXTO_COM_PRECOS = 0.5;

/** O que o leitor atual acha numa linha (de `processar-ofertas.ts`). */
export type LeitorAtual = (linha: LinhaPlanilha) => {
  nome: boolean;
  preco: boolean;
  precoClube: boolean;
  /** A célula de preço que o leitor usa tem número. */
  precoComDigito?: boolean;
  /** ...mas não vira preço (ex.: "PROMOÇÃO 21,99 CLUBE 19,99", "27,90 / 25,90"). */
  precoIlegivel?: boolean;
};

const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";

/**
 * O que o leitor atual acha em alguma linha da amostra. `precoIlegivel`: em
 * metade ou mais das linhas com número na célula de preço, o número não vira
 * preço. Antes essas linhas seguiam sem preço e sem explicação.
 */
function lidoPeloLeitorAtual(linhas: readonly LinhaPlanilha[], leitor: LeitorAtual) {
  const lido = { nome: false, preco: false, precoClube: false, precoIlegivel: false };
  let comDigito = 0,
    ilegiveis = 0;
  for (const linha of linhas.slice(0, AMOSTRA)) {
    const linhaLida = leitor(linha);
    lido.nome ||= linhaLida.nome;
    lido.preco ||= linhaLida.preco;
    lido.precoClube ||= linhaLida.precoClube;
    if (linhaLida.precoComDigito) comDigito++;
    if (linhaLida.precoIlegivel) ilegiveis++;
  }
  lido.precoIlegivel = ilegiveis > 0 && ilegiveis * 2 >= comDigito;
  return lido;
}

/** Assinatura do cabeçalho (FNV-1a 32 bits dos nomes normalizados, em ordem). */
export function assinaturaDoCabecalho(cabecalho: readonly unknown[]): string {
  const nomes = cabecalho.map(normalizarCabecalhoIngestao);
  while (nomes.length && !nomes[nomes.length - 1]) nomes.pop();
  let hash = 0x811c9dc5;
  for (const caractere of nomes.join("|")) {
    hash ^= caractere.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${nomes.length}-${hash.toString(16).padStart(8, "0")}`;
}

/** Linha com mais cabeçalhos conhecidos entre as 25 primeiras. */
export function escolherLinhaDoCabecalho(leitura: LeituraParaIngestao): number {
  // Tabela sem cabeçalho: um produto com "LIMITE 5KG" não pode ganhar da linha criada.
  if (leitura.cabecalhoCriado !== undefined) return leitura.cabecalhoCriado;
  let melhor = { indice: leitura.indiceCabecalho, nota: 0 };
  const fim = Math.min(leitura.matriz.length, LINHAS_DO_CABECALHO);
  for (let indice = 0; indice < fim; indice++) {
    const celulas = leitura.matriz[indice] ?? [];
    let nota = 0;
    for (const campo of CAMPOS_OFERTA)
      nota += Math.max(0, ...celulas.map((celula) => notaDoCabecalho(celula, campo)));
    if (nota > melhor.nota) melhor = { indice, nota };
  }
  return melhor.indice;
}

interface ConteudoColuna {
  preenchidas: number;
  texto: number;
  tamanhoMedio: number;
  preco: number;
  ean: number;
  limite: number;
  /** Células de texto de que sai o preço Clube, e as que também têm nome. */
  rotulados: number;
  rotuladosComNome: number;
  /** Todos os preços da coluna são inteiros (código curto, limite, quantidade). */
  soInteiros: boolean;
  /** Células com "%" ("15%", "-20 %"). */
  percentual: number;
  /** Coluna calculada dos preços (economia em R$ ou desconto em %): nunca é preço. */
  derivada: boolean;
  precos: (number | null)[];
}

function analisarColuna(linhas: readonly (readonly unknown[])[], coluna: number): ConteudoColuna {
  let preenchidas = 0,
    texto = 0,
    tamanho = 0,
    preco = 0,
    ean = 0,
    limite = 0,
    rotulados = 0,
    rotuladosComNome = 0,
    percentual = 0,
    soInteiros = true;
  const precos: (number | null)[] = [];
  for (const linha of linhas) {
    const valor = linha[coluna];
    if (!temTexto(valor)) {
      precos.push(null);
      continue;
    }
    preenchidas++;
    const bruto = String(valor).trim();
    tamanho += bruto.length;
    if (/[a-zà-ÿ]{3,}/i.test(bruto)) texto++;
    if (bruto.includes("%")) percentual++;
    const digitos = limparEan(bruto);
    const pareceCodigo = /^[\d\s]+$/.test(bruto) && /^\d{8,14}$/.test(digitos);
    if (pareceCodigo) ean++;
    // Só número, "R$ 3,99" ou "2,99 kg": "LIMITE DE 05KG" tem número mas não é preço.
    const formatoPreco =
      typeof valor === "number" || /^(r\$)?\s*\d[\d.,\s]*(?:\/?\s*(?:kg|un|und))?$/i.test(bruto);
    const numero = pareceCodigo || !formatoPreco ? null : lerPreco(valor);
    const ehPreco = numero !== null && numero > 0 && numero < 100_000;
    if (ehPreco) preco++;
    if (ehPreco && !Number.isInteger(numero)) soInteiros = false;
    precos.push(ehPreco ? numero : null);
    const lido = lerTextoDaCelula(valor);
    if (lido && lido.precoClube !== null) {
      rotulados++;
      if (lido.nome) rotuladosComNome++;
    }
    if (/\b(limite|cpf|cliente|und|unid|unidades?|kg|fardos?)\b/i.test(bruto)) limite++;
  }
  const fracao = (n: number) => (preenchidas ? n / preenchidas : 0);
  return {
    preenchidas,
    texto: fracao(texto),
    tamanhoMedio: preenchidas ? tamanho / preenchidas : 0,
    preco: fracao(preco),
    ean: fracao(ean),
    limite: fracao(limite),
    rotulados: fracao(rotulados),
    rotuladosComNome: fracao(rotuladosComNome),
    soInteiros,
    percentual: fracao(percentual),
    derivada: false,
    precos,
  };
}

/** Cabeçalho de coluna calculada ou de gestão: "ECONOMIZE", "Desconto", "% OFF", "CUSTO", "MARKUP". */
const CABECALHO_DERIVADO =
  /\b(economize|economia|economiza|desconto|descontos|off|diferenca|poupe|custo|custos|markup|mkp|margem|lucro)\b/;

/**
 * C é a "economia" (A - B, menor que B: senão a coluna de economia seria a
 * do Clube) ou o "desconto" em % de A (normal) para B (Clube).
 */
function ehCalculo(c: number, a: number, b: number): boolean {
  const perto = (x: number, y: number, folga: number) => Math.abs(x - y) <= folga;
  const economia = a - b;
  return (
    (c < b && perto(c, economia, 0.011)) ||
    perto(c, economia / a, 0.0051) ||
    perto(c, (100 * economia) / a, 0.51) ||
    perto(c, b / a, 0.0051) ||
    perto(c, (100 * b) / a, 0.51)
  );
}

/**
 * Marca as colunas calculadas a partir dos preços, para não entrarem na
 * escolha de preço normal e Clube: pelo cabeçalho ("ECONOMIZE", "%"), por
 * células com "%" ou porque o valor bate, em 80% das linhas, com a diferença
 * (em R$ ou em %) entre duas outras colunas de preço.
 */
function marcarDerivadas(cabecalho: readonly unknown[], conteudos: ConteudoColuna[]): void {
  conteudos.forEach((conteudo, coluna) => {
    const nome = String(cabecalho[coluna] ?? "");
    if (
      nome.includes("%") ||
      CABECALHO_DERIVADO.test(cabecalhoExpandido(nome)) ||
      (conteudo.preenchidas && conteudo.percentual >= 0.5)
    )
      conteudo.derivada = true;
  });
  const comPreco = conteudos
    .map((conteudo, coluna) => ({ conteudo, coluna }))
    .filter(({ conteudo }) => !conteudo.derivada && conteudo.preenchidas && conteudo.preco >= 0.8);
  for (const c of comPreco) {
    for (const a of comPreco) {
      for (const b of comPreco) {
        if (c === a || c === b || a === b || c.conteudo.derivada) continue;
        let linhas = 0,
          batem = 0;
        c.conteudo.precos.forEach((valor, i) => {
          const normal = a.conteudo.precos[i];
          const clube = b.conteudo.precos[i];
          if (valor == null || normal == null || clube == null || !(clube < normal)) return;
          linhas++;
          if (valor < normal && ehCalculo(valor, normal, clube)) batem++;
        });
        if (linhas >= 2 && batem / linhas >= DOMINIO_DE_POR) c.conteudo.derivada = true;
      }
    }
  }
}

function notaDoCampo(campo: CampoOferta, cabecalho: unknown, conteudo: ConteudoColuna): number {
  if (!conteudo.preenchidas) return 0;
  const nota = notaDoCabecalho(cabecalho, campo);
  switch (campo) {
    case "nome":
      // Célula com nome e preços juntos é texto com preços, não só nome.
      if (conteudo.rotuladosComNome >= TEXTO_COM_PRECOS) return 0;
      // Cabeçalho parecido ("Descrição do item") + conteúdo de texto já dá confiança.
      if (nota) return conteudo.texto >= 0.5 ? Math.min(1, nota + 0.15 * conteudo.texto) : 0;
      return conteudo.tamanhoMedio >= 8 && conteudo.texto >= 0.8
        ? NOTA_NOME_SEM_CABECALHO * conteudo.texto
        : 0;
    case "precoNormal":
    case "precoClube":
      return conteudo.preco >= 0.8 && !conteudo.derivada ? nota : 0;
    case "ean":
      if (conteudo.ean < 0.5) return 0;
      return nota || (conteudo.ean >= 0.9 ? 0.6 : 0);
    case "limite":
      return nota || (conteudo.limite >= 0.5 ? 0.6 : 0);
    case "textoComPrecos":
      return conteudo.rotulados >= TEXTO_COM_PRECOS ? 1 : 0;
    default:
      return nota;
  }
}

/**
 * Duas colunas de preço sem cabeçalho que decida: a menor em 80% ou mais das
 * linhas em que os dois preços diferem é o preço Clube (lógica "De / Por").
 * Não entram: coluna cujo cabeçalho já diz limite ou código, coluna calculada
 * (economia, desconto) e coluna só de inteiros quando há ao menos duas
 * colunas com centavos. Linha com Clube
 * igual ao normal não decide nada.
 */
function resolverDePor(
  notas: Map<CampoOferta, number[]>,
  conteudos: readonly ConteudoColuna[],
): void {
  const clube = notas.get("precoClube")!;
  const normal = notas.get("precoNormal")!;
  if (Math.max(...clube) >= NOTA_AUTOMATICA) return;
  const outroCampo = (coluna: number) =>
    (["limite", "ean", "codigoInterno"] as const).some(
      (campo) => notas.get(campo)![coluna]! >= NOTA_MINIMA,
    );
  let comPreco = conteudos
    .map((conteudo, coluna) => ({ conteudo, coluna }))
    .filter(
      ({ conteudo, coluna }) =>
        conteudo.preenchidas && conteudo.preco >= 0.8 && !conteudo.derivada && !outroCampo(coluna),
    );
  const comCentavos = comPreco.filter(({ conteudo }) => !conteudo.soInteiros);
  if (comCentavos.length >= 2) comPreco = comCentavos;
  if (comPreco.length !== 2) return;
  const [a, b] = comPreco as [(typeof comPreco)[0], (typeof comPreco)[0]];
  let ambos = 0,
    aMenor = 0,
    bMenor = 0;
  a.conteudo.precos.forEach((precoA, i) => {
    const precoB = b.conteudo.precos[i];
    if (precoA == null || precoB == null || precoA === precoB) return;
    ambos++;
    if (precoA < precoB) aMenor++;
    else if (precoB < precoA) bMenor++;
  });
  if (!ambos) return;
  const [menor, maior] =
    aMenor / ambos >= DOMINIO_DE_POR ? [a, b] : bMenor / ambos >= DOMINIO_DE_POR ? [b, a] : [];
  if (!menor || !maior) return;
  clube[menor.coluna] = Math.max(clube[menor.coluna]!, NOTA_AUTOMATICA);
  normal[maior.coluna] = Math.max(normal[maior.coluna]!, NOTA_AUTOMATICA);
  normal[menor.coluna] = 0;
  clube[maior.coluna] = 0;
}

/**
 * Cabeçalho que não nomeia a coluna: vazio, ou o título do encarte no lugar
 * dele ("SUGESTÃO ENCARTE VIRADA 02-03/01"). Uma palavra desconhecida
 * ("HORTIFRUTI", "SETOR") pode nomear outra coisa: aí o diálogo pergunta.
 */
function ehTituloOuVazio(cabecalho: unknown): boolean {
  const normalizado = normalizarCabecalhoIngestao(cabecalho);
  return (
    !normalizado ||
    /\d|\b(?:encarte|sugestao|ofertas?)\b/.test(normalizado) ||
    normalizado.split(" ").length >= 3
  );
}

/**
 * Coluna do nome sem cabeçalho: é a única coluna de texto comprido à esquerda da
 * primeira coluna de preço reconhecida pelo cabeçalho. Com duas colunas assim,
 * quem escolhe é o usuário.
 */
function inferirNome(
  cabecalho: readonly unknown[],
  notas: Map<CampoOferta, number[]>,
  conteudos: readonly ConteudoColuna[],
): void {
  const nome = notas.get("nome")!;
  if (nome.some((nota) => nota > NOTA_NOME_SEM_CABECALHO)) return;
  const primeiroPreco = conteudos.findIndex(
    (_, coluna) =>
      Math.max(notas.get("precoNormal")![coluna]!, notas.get("precoClube")![coluna]!) >=
      NOTA_CABECALHO_PARECIDO,
  );
  const candidatas = nome.flatMap((nota, coluna) =>
    nota >= NOTA_MINIMA && coluna < primeiroPreco ? [coluna] : [],
  );
  const [escolhida] = candidatas;
  if (escolhida !== undefined && candidatas.length === 1 && ehTituloOuVazio(cabecalho[escolhida]))
    nome[escolhida] = NOTA_AUTOMATICA;
}

/** Notas de todas as colunas para todos os campos, e a melhor atribuição. */
export function sugerirMapeamento(
  leitura: LeituraParaIngestao,
  indiceCabecalho = escolherLinhaDoCabecalho(leitura),
): {
  mapeamento: MapeamentoColunas;
  candidatos: Partial<Record<CampoOferta, CandidatoColuna[]>>;
} {
  const cabecalho = leitura.matriz[indiceCabecalho] ?? [];
  const dados = leitura.matriz
    .slice(indiceCabecalho + 1)
    .filter((linha) => linha.some(temTexto))
    .slice(0, AMOSTRA);
  const largura = Math.max(cabecalho.length, ...dados.map((linha) => linha.length));
  const conteudos = Array.from({ length: largura }, (_, coluna) => analisarColuna(dados, coluna));
  marcarDerivadas(cabecalho, conteudos);
  const notas = new Map<CampoOferta, number[]>(
    CAMPOS_OFERTA.map((campo) => [
      campo,
      conteudos.map((conteudo, coluna) => notaDoCampo(campo, cabecalho[coluna], conteudo)),
    ]),
  );
  // Antes de `resolverDePor`: só o cabeçalho do preço serve de referência aqui.
  inferirNome(cabecalho, notas, conteudos);
  resolverDePor(notas, conteudos);

  const pares = CAMPOS_OFERTA.flatMap((campo, prioridade) =>
    notas.get(campo)!.map((nota, coluna) => ({ campo, coluna, nota, prioridade })),
  )
    .filter((par) => par.nota >= NOTA_MINIMA)
    .sort((x, y) => y.nota - x.nota || x.prioridade - y.prioridade || x.coluna - y.coluna);
  const colunas: ColunasMapeadas = {};
  const usadas = new Set<number>();
  for (const { campo, coluna } of pares) {
    if (colunas[campo] !== undefined || usadas.has(coluna)) continue;
    colunas[campo] = coluna;
    usadas.add(coluna);
  }
  // O nome sai do próprio texto com preços: outra coluna de texto não é o nome.
  const texto = colunas.textoComPrecos;
  if (texto !== undefined && conteudos[texto]!.rotuladosComNome >= TEXTO_COM_PRECOS)
    delete colunas.nome;
  const candidatos = Object.fromEntries(
    CAMPOS_OFERTA.map((campo) => [
      campo,
      notas
        .get(campo)!
        .map((nota, coluna) => ({ coluna, nota }))
        .filter((candidato) => candidato.nota >= NOTA_MINIMA)
        .sort((x, y) => y.nota - x.nota || x.coluna - y.coluna),
    ]),
  ) as Partial<Record<CampoOferta, CandidatoColuna[]>>;
  return { mapeamento: { indiceCabecalho, colunas }, candidatos };
}

function confiante(
  campo: CampoOferta,
  mapeamento: MapeamentoColunas,
  candidatos: Partial<Record<CampoOferta, CandidatoColuna[]>>,
): boolean {
  const coluna = mapeamento.colunas[campo];
  const lista = candidatos[campo] ?? [];
  const escolhido = lista.find((candidato) => candidato.coluna === coluna);
  if (!escolhido || escolhido.nota < NOTA_AUTOMATICA) return false;
  const segundo = lista.find((candidato) => candidato.coluna !== coluna);
  return !segundo || escolhido.nota - segundo.nota > FOLGA;
}

/** Perfil salvo cuja assinatura bate com uma das 25 primeiras linhas. */
function acharPerfil(
  leitura: LeituraParaIngestao,
  perfis: readonly PerfilLayout[],
): { mapeamento: MapeamentoColunas; assinatura: string } | null {
  if (!perfis.length) return null;
  const fim = Math.min(leitura.matriz.length, LINHAS_DO_CABECALHO);
  for (let indice = 0; indice < fim; indice++) {
    const assinatura = assinaturaDoCabecalho(leitura.matriz[indice] ?? []);
    const perfil = perfis.find((p) => p.assinatura === assinatura);
    if (!perfil) continue;
    const mapeamento = { indiceCabecalho: indice, colunas: perfil.colunas };
    if (!erroDoMapeamento(leitura, mapeamento)) return { mapeamento, assinatura };
  }
  return null;
}

/** Célula fora do mapeamento de que o motor de ofertas ainda tiraria limite ou exceção. */
function trazLimiteOuExcecao(titulo: unknown, celula: unknown): boolean {
  return (
    temTexto(celula) &&
    (temTexto(valorDoCampo({ [String(titulo ?? "")]: celula }, ["Limite por cliente", "LIMITE"])) ||
      /\bexceto\b/i.test(String(celula)))
  );
}

/**
 * Mapeamento para uma planilha que o leitor atual já lê, mas com limite escrito
 * no nome de algum produto ("ARROZ 5KG LIM 6 CPF"): o leitor atual perderia o
 * limite e o produto. `null` quando nenhum nome tem limite ou quando trocar de
 * leitor poderia mudar as outras linhas; aí a planilha segue como sempre, com o
 * aviso "Nome com limite dentro".
 */
function mapeamentoPeloLimiteNoNome(
  leitura: LeituraParaIngestao,
  { mapeamento, candidatos }: ReturnType<typeof sugerirMapeamento>,
  leuPrecoNormal: boolean,
): MapeamentoColunas | null {
  const { nome, limite } = mapeamento.colunas;
  if (nome === undefined) return null;
  const cabecalho = leitura.matriz[mapeamento.indiceCabecalho] ?? [];
  const titulos = cabecalho.map(normalizarCabecalhoIngestao);
  const dados = leitura.matriz.slice(mapeamento.indiceCabecalho + 1);
  const temLimiteNoNome = dados.some(
    (linha) =>
      !(limite !== undefined && temTexto(linha[limite])) && separarLimiteDoNome(linha[nome]),
  );
  if (!temLimiteNoNome) return null;

  const colunas = { ...mapeamento.colunas };
  // Para o leitor atual, uma coluna "OFERTA" é o preço normal.
  const oferta = titulos.indexOf("oferta");
  if (oferta >= 0) colunas.precoNormal = oferta;
  const mapeadas = new Set(Object.values(colunas));
  const perderia = dados.some((linha) =>
    linha.some(
      (celula, coluna) => !mapeadas.has(coluna) && trazLimiteOuExcecao(cabecalho[coluna], celula),
    ),
  );
  // No modelo de cartazes ("REFERENCIA") o leitor atual ignora a coluna EAN.
  const eanIgnorado = colunas.ean !== undefined && titulos.includes("referencia");
  const seguro =
    !perderia &&
    !eanIgnorado &&
    !erroDoMapeamento(leitura, { ...mapeamento, colunas }) &&
    confiante("nome", mapeamento, candidatos) &&
    confiante("precoClube", mapeamento, candidatos) &&
    (!leuPrecoNormal || oferta >= 0 || confiante("precoNormal", mapeamento, candidatos));
  return seguro ? { ...mapeamento, colunas } : null;
}

/**
 * Decide como ler uma planilha de ofertas. Ordem: o que já funciona hoje
 * (sem tocar), layout salvo pelo usuário, layout novo com confiança alta e,
 * por último, o diálogo de mapeamento.
 *
 * Mudanças de comportamento possíveis: limite escrito no nome do produto (ver
 * `mapeamentoPeloLimiteNoNome`), ou uma planilha em que o leitor atual
 * acha o nome mas perde uma coluna de preço reconhecível (ex.: "Preço normal
 * (R$)", que hoje vira preço vazio e sai 0 no arquivo do Clube) passa pelo
 * mapeamento em vez de seguir com o preço vazio.
 */
export function detectarLayoutOfertas(
  leitura: LeituraParaIngestao,
  perfis: readonly PerfilLayout[],
  leitorAtual: LeitorAtual,
): ResultadoDeteccao {
  const lido = lidoPeloLeitorAtual(leitura.linhas, leitorAtual);
  const sugerido = sugerirMapeamento(leitura);
  // Caminho de identidade: o leitor atual acha nome e preço, e não deixa de
  // fora nenhuma coluna de preço que a detecção reconhece. Aí a planilha
  // segue exatamente como hoje, pelo mesmo array.
  const precoPerdido =
    (!lido.preco && sugerido.mapeamento.colunas.precoNormal !== undefined) ||
    (!lido.precoClube && sugerido.mapeamento.colunas.precoClube !== undefined) ||
    lido.precoIlegivel;
  if (lido.nome && (lido.preco || lido.precoClube) && !precoPerdido) {
    const mapeamento = mapeamentoPeloLimiteNoNome(leitura, sugerido, lido.preco);
    if (!mapeamento) return { tipo: "padrao" };
    const assinatura = assinaturaDoCabecalho(leitura.matriz[mapeamento.indiceCabecalho] ?? []);
    return { tipo: "automatico", mapeamento, assinatura };
  }
  const perfil = acharPerfil(leitura, perfis);
  if (perfil) return { tipo: "perfil", ...perfil };
  const { mapeamento, candidatos } = sugerido;
  const assinatura = assinaturaDoCabecalho(leitura.matriz[mapeamento.indiceCabecalho] ?? []);
  if (
    !erroDoMapeamento(leitura, mapeamento) &&
    confiante("nome", mapeamento, candidatos) &&
    confiante("precoClube", mapeamento, candidatos)
  )
    return { tipo: "automatico", mapeamento, assinatura };
  return { tipo: "ambiguo", sugestao: mapeamento, candidatos, assinatura };
}
