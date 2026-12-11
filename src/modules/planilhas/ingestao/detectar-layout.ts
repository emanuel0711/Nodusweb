import { lerPreco } from "@/shared/texto";
import { limparEan } from "@/shared/codigos";
import type { LinhaPlanilha } from "../campos";
import { erroDoMapeamento } from "./aplicar-mapeamento";
import { normalizarCabecalhoIngestao, notaDoCabecalho } from "./sinonimos";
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
/** Distância mínima para o 2º candidato; abaixo disso, pergunta. */
const FOLGA = 0.15;
/** Fração das linhas em que uma coluna de preço é menor que a outra (De/Por). */
const DOMINIO_DE_POR = 0.8;

/** O que o leitor atual acha numa linha (de `processar-ofertas.ts`). */
export type LeitorAtual = (linha: LinhaPlanilha) => {
  nome: boolean;
  preco: boolean;
  precoClube: boolean;
};

const temTexto = (valor: unknown) => String(valor ?? "").trim() !== "";

/** O que o leitor atual acha em alguma linha da amostra. */
export function lidoPeloLeitorAtual(linhas: readonly LinhaPlanilha[], leitor: LeitorAtual) {
  const lido = { nome: false, preco: false, precoClube: false };
  for (const linha of linhas.slice(0, AMOSTRA)) {
    const linhaLida = leitor(linha);
    lido.nome ||= linhaLida.nome;
    lido.preco ||= linhaLida.preco;
    lido.precoClube ||= linhaLida.precoClube;
    if (lido.nome && lido.preco && lido.precoClube) break;
  }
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
  precos: (number | null)[];
}

function analisarColuna(linhas: readonly (readonly unknown[])[], coluna: number): ConteudoColuna {
  let preenchidas = 0,
    texto = 0,
    tamanho = 0,
    preco = 0,
    ean = 0,
    limite = 0;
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
    const digitos = limparEan(bruto);
    const pareceCodigo = /^[\d\s]+$/.test(bruto) && /^\d{8,14}$/.test(digitos);
    if (pareceCodigo) ean++;
    // Só número ou "R$ 3,99": "LIMITE DE 05KG" tem um número mas não é preço.
    const formatoPreco = typeof valor === "number" || /^(r\$)?\s*\d[\d.,\s]*$/i.test(bruto);
    const numero = pareceCodigo || !formatoPreco ? null : lerPreco(valor);
    const ehPreco = numero !== null && numero > 0 && numero < 100_000;
    if (ehPreco) preco++;
    precos.push(ehPreco ? numero : null);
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
    precos,
  };
}

function notaDoCampo(campo: CampoOferta, cabecalho: unknown, conteudo: ConteudoColuna): number {
  if (!conteudo.preenchidas) return 0;
  const nota = notaDoCabecalho(cabecalho, campo);
  switch (campo) {
    case "nome":
      // Cabeçalho parecido ("Descrição do item") + conteúdo de texto já dá confiança.
      if (nota) return conteudo.texto >= 0.5 ? Math.min(1, nota + 0.15 * conteudo.texto) : 0;
      return conteudo.tamanhoMedio >= 8 && conteudo.texto >= 0.8 ? 0.6 * conteudo.texto : 0;
    case "precoNormal":
    case "precoClube":
      return conteudo.preco >= 0.8 ? nota : 0;
    case "ean":
      if (conteudo.ean < 0.5) return 0;
      return nota || (conteudo.ean >= 0.9 ? 0.6 : 0);
    case "limite":
      return nota || (conteudo.limite >= 0.5 ? 0.6 : 0);
    default:
      return nota;
  }
}

/**
 * Duas colunas de preço sem cabeçalho que decida: a menor em 80% ou mais das
 * linhas é o preço Clube (lógica "De / Por").
 */
function resolverDePor(
  notas: Map<CampoOferta, number[]>,
  conteudos: readonly ConteudoColuna[],
): void {
  const clube = notas.get("precoClube")!;
  const normal = notas.get("precoNormal")!;
  if (Math.max(...clube) >= NOTA_AUTOMATICA) return;
  const comPreco = conteudos
    .map((conteudo, coluna) => ({ conteudo, coluna }))
    .filter(({ conteudo }) => conteudo.preenchidas && conteudo.preco >= 0.8);
  if (comPreco.length !== 2) return;
  const [a, b] = comPreco as [(typeof comPreco)[0], (typeof comPreco)[0]];
  let ambos = 0,
    aMenor = 0,
    bMenor = 0;
  a.conteudo.precos.forEach((precoA, i) => {
    const precoB = b.conteudo.precos[i];
    if (precoA == null || precoB == null) return;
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
  const notas = new Map<CampoOferta, number[]>(
    CAMPOS_OFERTA.map((campo) => [
      campo,
      conteudos.map((conteudo, coluna) => notaDoCampo(campo, cabecalho[coluna], conteudo)),
    ]),
  );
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
export function acharPerfil(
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

/**
 * Decide como ler uma planilha de ofertas. Ordem: o que já funciona hoje
 * (sem tocar), layout salvo pelo usuário, layout novo com confiança alta e,
 * por último, o diálogo de mapeamento.
 *
 * Única mudança de comportamento possível: uma planilha em que o leitor atual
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
    (!lido.precoClube && sugerido.mapeamento.colunas.precoClube !== undefined);
  if (lido.nome && (lido.preco || lido.precoClube) && !precoPerdido) return { tipo: "padrao" };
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
