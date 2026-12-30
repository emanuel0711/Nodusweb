import { normalizarTexto } from "@/shared/texto";
import { escolherLinhaDoCabecalho, sugerirMapeamento } from "./detectar-layout";
import { normalizarCabecalhoIngestao, notaDoCabecalho } from "./sinonimos";
import type { CampoOferta } from "./tipos";

/**
 * Arrumação de planilhas bagunçadas antes da detecção de colunas: células
 * mescladas, cabeçalho em duas linhas, blocos lado a lado, colunas que não são
 * da oferta (número da linha, custo, markup), nome dividido e tabela sem
 * cabeçalho.
 *
 * Só as leituras de oferta passam por aqui; o catálogo usa `lerPlanilha`, que
 * continua igual. Cada passo procura um sinal claro na planilha. Sem nenhum
 * sinal, a matriz devolvida é o mesmo array recebido.
 */
type Linha = readonly unknown[];

/** Intervalo mesclado, com linha e coluna contadas a partir do início da matriz. */
export interface Mescla {
  s: { r: number; c: number };
  e: { r: number; c: number };
}

export interface MatrizPreparada {
  matriz: Linha[];
  /** Linha de cabeçalho criada aqui, quando a tabela não tinha uma. */
  cabecalhoCriado?: number;
  /** Linhas que dividem uma célula mesclada de limite. */
  limitesRepetidos?: ReadonlySet<Linha>;
}

const LINHAS_DO_CABECALHO = 25;
/** Fração das linhas que precisa confirmar um padrão para a planilha ser mexida. */
const MAIORIA = 0.8;
const PRECOS = ["precoNormal", "precoClube"] as const;

const texto = (valor: unknown) => String(valor ?? "").trim();
const temTexto = (valor: unknown) => texto(valor) !== "";
const temNome = (valor: unknown) => /[a-zà-ÿ]{3,}/i.test(texto(valor));
const nota = (celula: unknown, campos: readonly CampoOferta[]) =>
  Math.max(...campos.map((campo) => notaDoCabecalho(celula, campo)));
const ehNomeExato = (celula: unknown) => notaDoCabecalho(celula, "nome") === 1;
const ehPrecoExato = (celula: unknown) => nota(celula, PRECOS) === 1;

/** Célula com cara de preço: número ou texto só com número ("R$ 3,99", "2,99 kg"). */
function pareceValor(valor: unknown): boolean {
  if (typeof valor === "number") return true;
  return /^(?:r\$)?\s*\d+(?:[.,]\d+)*\s*(?:\/?\s*(?:kg|un|und))?$/i.test(texto(valor));
}

/**
 * Copia o valor da célula mesclada para as linhas de baixo. Só para baixo: um
 * título mesclado sobre várias colunas não vira cabeçalho de todas elas. Linha
 * que só teria o valor copiado continua vazia, para não virar oferta repetida.
 * Tem de rodar com as linhas vazias ainda na matriz: tirá-las muda a posição
 * das linhas seguintes.
 */
function preencherMescladas(matriz: readonly Linha[], mesclas: readonly Mescla[]) {
  const linhas = [...matriz];
  const comLimiteRepetido = new Set<number>();
  for (const { s, e } of mesclas) {
    const valor = matriz[s.r]?.[s.c];
    if (e.r === s.r || !temTexto(valor)) continue;
    const ehLimite = /\b(?:limite|cpf|cliente)\b|\d\s*(?:un|und|unds|kg|fardos?|cx)\b/i.test(
      texto(valor),
    );
    const temCabecalhoDeLimite = matriz
      .slice(0, Math.min(s.r, LINHAS_DO_CABECALHO))
      .some((linha) => notaDoCabecalho(linha[s.c], "limite") >= 0.7);
    for (let r = s.r + 1; r <= Math.min(e.r, matriz.length - 1); r++) {
      if (!matriz[r]!.some(temTexto) || temTexto(linhas[r]![s.c])) continue;
      const copia = [...linhas[r]!];
      copia[s.c] = valor;
      linhas[r] = copia;
      if (ehLimite || temCabecalhoDeLimite) comLimiteRepetido.add(s.r).add(r);
    }
  }
  return {
    linhas: linhas.filter((linha) => linha.some(temTexto)),
    limitesRepetidos: new Set([...comLimiteRepetido].map((r) => linhas[r]!)),
  };
}

/** Linha de cabeçalho escolhida, ou -1 quando nenhuma das 25 primeiras parece uma. */
function acharCabecalho(matriz: readonly Linha[]): number {
  const indice = escolherLinhaDoCabecalho({ matriz, indiceCabecalho: 0, linhas: [] });
  const linha = matriz[indice] ?? [];
  // Título solto ("OFERTAS DO CLUBE") tem palavra conhecida, mas não é cabeçalho.
  const conhecidas = linha.filter((celula) => nota(celula, ["nome", ...PRECOS, "limite"]) >= 0.7);
  return conhecidas.length >= 2 || conhecidas.some((c) => ehNomeExato(c) || ehPrecoExato(c))
    ? indice
    : -1;
}

/**
 * Cabeçalho em duas linhas ("PREÇO" sobre "NORMAL | CLUBE"): junta as duas na
 * de baixo e tira a de cima, que virava uma oferta vazia.
 */
function juntarCabecalhoDuplo(matriz: readonly Linha[]): readonly Linha[] {
  const fim = Math.min(matriz.length - 1, LINHAS_DO_CABECALHO);
  for (let i = 0; i < fim; i++) {
    const cima = matriz[i]!;
    const baixo = matriz[i + 1]!;
    const coluna = cima.findIndex(ehNomeExato);
    if (coluna < 0 || baixo.some(pareceValor)) continue;
    if (temTexto(baixo[coluna]) && !ehNomeExato(baixo[coluna])) continue;
    if (baixo.filter(ehPrecoExato).length < 2) continue;
    const largura = Math.max(cima.length, baixo.length);
    const junta = Array.from({ length: largura }, (_, c) =>
      temTexto(baixo[c]) ? baixo[c] : (cima[c] ?? ""),
    );
    return [...matriz.slice(0, i), junta, ...matriz.slice(i + 2)];
  }
  return matriz;
}

/**
 * Blocos lado a lado (a mesma tabela repetida à direita): empilha os blocos. Só
 * quando os cabeçalhos dos blocos são iguais, coluna por coluna.
 */
function empilharBlocos(
  matriz: readonly Linha[],
  cabecalho: number,
  limites: Set<Linha>,
): readonly Linha[] {
  const nomes = matriz[cabecalho]!.map(normalizarCabecalhoIngestao);
  const celula = (c: number) => nomes[c] ?? "";
  const primeiro = nomes.findIndex(ehNomeExato);
  const segundo = nomes.findIndex((nome, c) => c > primeiro && nome === celula(primeiro));
  if (primeiro < 0 || segundo < 0) return matriz;
  const passo = segundo - primeiro;
  // Colunas antes do nome ("COD | PRODUTO | PREÇO") também se repetem.
  let inicio = primeiro;
  while (
    inicio > 0 &&
    segundo - inicio < 2 * passo &&
    celula(inicio - 1) === celula(inicio - 1 + passo)
  )
    inicio--;
  // O espaço vazio entre os blocos também "se repete": não faz parte do bloco.
  while (inicio < primeiro && !celula(inicio)) inicio++;
  const blocos = Math.ceil((nomes.length - inicio) / passo);
  for (let c = inicio; c < inicio + blocos * passo; c++)
    if (celula(c) !== celula(inicio + ((c - inicio) % passo))) return matriz;
  if (!nomes.slice(inicio, inicio + passo).some(ehPrecoExato)) return matriz;
  const fatia = (linha: Linha, bloco: number): Linha => {
    const parte = linha.slice(inicio + bloco * passo, inicio + (bloco + 1) * passo);
    if (limites.has(linha)) limites.add(parte);
    return parte;
  };
  const dados = matriz.slice(cabecalho + 1);
  return [
    ...matriz.slice(0, cabecalho),
    fatia(matriz[cabecalho]!, 0),
    ...Array.from({ length: blocos }, (_, bloco) => dados.map((linha) => fatia(linha, bloco)))
      .flat()
      .filter((linha) => linha.some(temTexto)),
  ];
}

/** Coluna da numeração das linhas (1, 2, 3...), sem cabeçalho ou com "Nº"/"ITEM". */
function ehNumeracao(cabecalho: unknown, valores: readonly unknown[]): boolean {
  if (!/^(?:n|no|num|numero|item|seq|ord|ordem)?$/.test(normalizarTexto(texto(cabecalho))))
    return false;
  const numeros = valores.filter(temTexto).map(Number);
  if (numeros.length < 3 || !numeros.every(Number.isInteger)) return false;
  const seguidos = numeros.filter((n, i) => i > 0 && n === numeros[i - 1]! + 1).length;
  return seguidos >= MAIORIA * (numeros.length - 1);
}

/**
 * Colunas que não são da oferta: numeração, custo e markup sempre; "VENDA" só
 * quando há outra coluna de preço normal e a do Clube. Ficam vazias, no mesmo
 * lugar, porque a busca de limite do motor aceita qualquer coluna com número
 * inteiro: sem isto, um produto sem limite ficaria com o número da linha.
 */
function colunasIgnoradas(cabecalho: Linha, dados: readonly Linha[]): Set<number> {
  const ignoradas = new Set<number>();
  const primeira = [cabecalho, ...dados].reduce((menor, linha) => {
    const c = linha.findIndex(temTexto);
    return c >= 0 && c < menor ? c : menor;
  }, Number.POSITIVE_INFINITY);
  if (
    Number.isFinite(primeira) &&
    ehNumeracao(
      cabecalho[primeira],
      dados.map((linha) => linha[primeira]),
    )
  )
    ignoradas.add(primeira);
  const nomes = cabecalho.map((celula) => normalizarTexto(texto(celula)));
  const temOutroNormal = cabecalho.some(
    (celula, c) => !/\bvenda\b/.test(nomes[c]!) && notaDoCabecalho(celula, "precoNormal") === 1,
  );
  const temClube = cabecalho.some((celula) => notaDoCabecalho(celula, "precoClube") === 1);
  nomes.forEach((nome, c) => {
    if (/\b(?:custo|custos|markup|mkp|margem|lucro)\b/.test(nome)) ignoradas.add(c);
    if (nome === "venda" && temOutroNormal && temClube) ignoradas.add(c);
  });
  return ignoradas;
}

const COM_MEDIDA = /\d\s*(?:kg|g|gr|mg|ml|l|lt|m|un|und)\b/i;
const juntoSemEspaco = (valor: unknown) => normalizarTexto(texto(valor)).replace(/ /g, "");

/**
 * Nome dividido em colunas (PRODUTO | MARCA | PESO). Uma coluna só entra no
 * nome quando o que ela diz falta em 80% dos nomes: planilha com o nome já
 * completo e a marca repetida ao lado fica como está.
 */
function colunasDoNome(cabecalho: Linha, dados: readonly Linha[], nome: number): number[] {
  return cabecalho.flatMap((celula, c) => {
    const titulo = normalizarTexto(texto(celula));
    const ehMedida = /^(?:peso|gramatura|volume|conteudo)$/.test(titulo);
    if (c === nome || (!ehMedida && !/^(?:marca|sabor)$/.test(titulo))) return [];
    const cheias = dados.filter((linha) => temNome(linha[nome]) && temTexto(linha[c]));
    // Peso sem unidade ("5") não diz se é kg ou g.
    const servem = cheias.filter(
      (linha) =>
        (ehMedida ? COM_MEDIDA.test(texto(linha[c])) : temNome(linha[c])) &&
        !juntoSemEspaco(linha[nome]).includes(juntoSemEspaco(linha[c])),
    );
    return cheias.length && servem.length >= MAIORIA * cheias.length ? [c] : [];
  });
}

function limparColunas(
  matriz: readonly Linha[],
  cabecalho: number,
  limites: Set<Linha>,
): readonly Linha[] {
  const titulos = matriz[cabecalho]!;
  const dados = matriz.slice(cabecalho + 1);
  const ignoradas = colunasIgnoradas(titulos, dados);
  const nome = titulos.findIndex((celula, c) => !ignoradas.has(c) && ehNomeExato(celula));
  const partes = nome < 0 ? [] : colunasDoNome(titulos, dados, nome);
  if (!ignoradas.size && !partes.length) return matriz;
  return matriz.map((linha, i) => {
    if (i < cabecalho) return linha;
    const nova = linha.map((valor, c) => (ignoradas.has(c) ? "" : valor));
    if (i > cabecalho && partes.length && temNome(linha[nome]))
      nova[nome] = partes.reduce(
        (completo, c) =>
          temTexto(linha[c]) && !juntoSemEspaco(completo).includes(juntoSemEspaco(linha[c]))
            ? `${completo} ${texto(linha[c])}`
            : completo,
        texto(linha[nome]),
      );
    if (limites.has(linha)) limites.add(nova);
    return nova;
  });
}

/**
 * Tabela sem cabeçalho: a primeira linha com nome e preço é produto, e não
 * título. Cria a linha "COLUNA 1 | COLUNA 2..." antes dela, para o produto não
 * sumir; as colunas continuam sendo confirmadas no diálogo.
 */
function criarCabecalho(matriz: readonly Linha[]): MatrizPreparada | null {
  const ehProduto = (linha: Linha) => linha.some(temNome) && linha.some(pareceValor);
  const primeira = matriz.slice(0, LINHAS_DO_CABECALHO).findIndex(ehProduto);
  if (primeira < 0) return null;
  // Linha só de palavras logo acima é um cabeçalho com nomes desconhecidos: fica.
  const acima = (matriz[primeira - 1] ?? []).filter(temTexto);
  if (acima.length >= 2 && !acima.some(pareceValor)) return null;
  const dados = matriz.slice(primeira);
  if (dados.filter(ehProduto).length < MAIORIA * dados.length) return null;
  const largura = Math.max(...dados.slice(0, 50).map((linha) => linha.length));
  const criado = Array.from({ length: largura }, (_, c) => `COLUNA ${c + 1}`);
  return {
    matriz: [...matriz.slice(0, primeira), criado, ...dados],
    cabecalhoCriado: primeira,
  };
}

/** `matriz` pode ter linhas vazias; a devolvida não tem quando há mesclas. */
export function prepararMatriz(matriz: Linha[], mesclas: readonly Mescla[] = []): MatrizPreparada {
  const { linhas, limitesRepetidos } = mesclas.length
    ? preencherMescladas(matriz, mesclas)
    : { linhas: matriz, limitesRepetidos: new Set<Linha>() };
  let preparada: readonly Linha[] = juntarCabecalhoDuplo(linhas);
  const cabecalho = acharCabecalho(preparada);
  if (cabecalho < 0) return criarCabecalho(preparada) ?? { matriz: [...preparada] };
  preparada = empilharBlocos(preparada, cabecalho, limitesRepetidos);
  preparada = limparColunas(preparada, cabecalho, limitesRepetidos);
  return {
    matriz: preparada as Linha[],
    ...(limitesRepetidos.size ? { limitesRepetidos } : {}),
  };
}

/** A aba tem uma tabela de ofertas: alguma coluna de nome e alguma de preço. */
export function temTabelaDeOfertas({ matriz, cabecalhoCriado }: MatrizPreparada): boolean {
  if (!matriz.length) return false;
  const { colunas } = sugerirMapeamento(
    { matriz, indiceCabecalho: 0, linhas: [] },
    cabecalhoCriado,
  ).mapeamento;
  if (colunas.textoComPrecos !== undefined) return true;
  return (
    colunas.nome !== undefined &&
    (colunas.precoNormal !== undefined || colunas.precoClube !== undefined)
  );
}
