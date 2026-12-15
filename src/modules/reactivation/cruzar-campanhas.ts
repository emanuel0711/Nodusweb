/**
 * Cruza um item da sexta/sábado com os registros do lote de campanhas.
 *
 * Regra geral: o item só é dado como achado quando palavras do produto,
 * tamanho e variante batem sem dúvida. Qualquer coisa mais solta vira
 * "Ambíguo" para o usuário escolher; nunca uma escolha automática incerta.
 *
 * - Tamanho diferente (HEINEKEN 330ML x 473ML) não é o mesmo produto. Sem
 *   tamanho de um dos lados, os dois tamanhos seriam possíveis: revisão.
 * - A campanha precisa cobrir todas as variantes do item (campanha TRAD E ZERO
 *   cobre a sexta ZERO; campanha TRAD não cobre a sexta TRAD E ZERO).
 * - Campanha com palavras a mais (marca, linha, sabor) pode valer só para
 *   parte do item, como a oferta sem marca que cabe em várias marcas (regra 14
 *   do QA de ofertas): nunca é escolhida sozinha.
 * - O mesmo produto pode estar em dois arquivos do lote. Com o mesmo preço é
 *   um achado só; com preços diferentes, o usuário decide.
 * - Marca grudada a outra palavra numa das planilhas ("NEWBRAZ" na sexta,
 *   "RAPNEWBRAZ" na campanha): só quando nada bateu, com a mesma regra global
 *   da aba Ofertas (`acharPalavrasColadas`), e sempre avisada na linha.
 */
import { acharPalavrasColadas, type PalavraColada } from "@/modules/ofertas/codigos-oferta";
import { formatarPreco } from "@/modules/ofertas/precos";
import { normalizarTexto } from "@/shared/texto";
import {
  assinaturasDaDescricao,
  normalizarDescricaoProduto,
  type AssinaturaProduto,
} from "./assinatura-produto";
import type {
  CandidatoCampanha,
  QuaseCandidato,
  RegistroCampanha,
  RelacaoPalavras,
  RelacaoTamanho,
  RelacaoVariante,
  ResultadoCruzamento,
} from "./tipos";

/**
 * Mínimo de palavras em comum para uma descrição conter a outra. Com uma
 * palavra só ("CERVEJA"), qualquer cerveja do lote caberia no item.
 */
const MINIMO_PALAVRAS_EM_COMUM = 2;

/** Máximo de dicas "mesmo produto, outro tamanho/variante" por item. */
const MAXIMO_QUASE_CANDIDATOS = 3;

function contem<T>(maior: ReadonlySet<T>, menor: ReadonlySet<T>): boolean {
  for (const valor of menor) if (!maior.has(valor)) return false;
  return true;
}

function iguais<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  return a.size === b.size && contem(a, b);
}

function temEmComum<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  for (const valor of a) if (b.has(valor)) return true;
  return false;
}

/** `null`: as palavras não descrevem o mesmo produto. */
export function relacionarPalavras(
  sexta: ReadonlySet<string>,
  campanha: ReadonlySet<string>,
): RelacaoPalavras | null {
  if (!sexta.size || !campanha.size) return null;
  if (iguais(sexta, campanha)) return "iguais";
  if (campanha.size >= MINIMO_PALAVRAS_EM_COMUM && contem(sexta, campanha))
    return "campanha_mais_generica";
  if (sexta.size >= MINIMO_PALAVRAS_EM_COMUM && contem(campanha, sexta))
    return "campanha_mais_especifica";
  return null;
}

/** `null`: tamanhos diferentes, logo outro produto. */
export function relacionarTamanho(
  sexta: ReadonlySet<string>,
  campanha: ReadonlySet<string>,
): RelacaoTamanho | null {
  if (iguais(sexta, campanha)) return "igual";
  if (!sexta.size || !campanha.size) return "nao_informado";
  return temEmComum(sexta, campanha) ? "parcial" : null;
}

/** `null`: variantes diferentes (sexta ZERO, campanha só TRAD), logo outro produto. */
export function relacionarVariante(
  sexta: AssinaturaProduto["variantes"],
  campanha: AssinaturaProduto["variantes"],
): RelacaoVariante | null {
  if (iguais(sexta, campanha)) return "igual";
  if (!sexta.size) {
    // Sem variante nomeada, o item é a versão padrão (regra 15 do QA de
    // ofertas): uma campanha que inclui TRADICIONAL o cobre; outra variante
    // isolada (só INTEGRAL, só ZERO) pede revisão.
    return campanha.has("tradicional") ? "coberta" : "parcial";
  }
  if (contem(campanha, sexta)) return "coberta";
  // Campanha sem variante pode valer só para a versão padrão.
  if (!campanha.size || temEmComum(sexta, campanha)) return "parcial";
  return null;
}

/** Ordem de preferência entre as formas de ler um mesmo registro. */
function pontuar(candidato: Omit<CandidatoCampanha, "registro">): number {
  const palavras = { iguais: 2, campanha_mais_generica: 1, campanha_mais_especifica: 0 };
  const tamanho = { igual: 2, parcial: 1, nao_informado: 0 };
  const variante = { igual: 2, coberta: 1, parcial: 0 };
  return (
    (candidato.confiavel ? 1000 : 0) +
    palavras[candidato.palavras] * 100 +
    tamanho[candidato.tamanho] * 10 +
    variante[candidato.variante]
  );
}

interface Avaliacao {
  candidato: CandidatoCampanha | null;
  quase: QuaseCandidato | null;
}

/** Compara o item com cada forma de ler o registro e fica com a melhor. */
function avaliarRegistro(sexta: AssinaturaProduto, registro: RegistroCampanha): Avaliacao {
  let melhor: CandidatoCampanha | null = null;
  let quase: QuaseCandidato | null = null;
  for (const campanha of assinaturasDaDescricao(registro.descricao)) {
    const palavras = relacionarPalavras(sexta.palavras, campanha.palavras);
    if (!palavras) continue;
    const tamanho = relacionarTamanho(sexta.tamanhos, campanha.tamanhos);
    const variante = relacionarVariante(sexta.variantes, campanha.variantes);
    if (!tamanho || !variante) {
      quase ??= {
        registro,
        motivo: !tamanho ? "Mesmo produto em outro tamanho" : "Mesmo produto em outra variante",
      };
      continue;
    }
    const confiavel =
      palavras !== "campanha_mais_especifica" &&
      tamanho === "igual" &&
      (variante === "igual" || variante === "coberta");
    const candidato = { registro, palavras, tamanho, variante, confiavel };
    if (!melhor || pontuar(candidato) > pontuar(melhor)) melhor = candidato;
  }
  return { candidato: melhor, quase: melhor ? null : quase };
}

function ehExato(candidato: CandidatoCampanha): boolean {
  return (
    candidato.palavras === "iguais" &&
    candidato.tamanho === "igual" &&
    candidato.variante === "igual"
  );
}

/** Por que um candidato não pode ser escolhido sozinho, em linguagem da tela. */
export function motivosDoCandidato(candidato: CandidatoCampanha): string[] {
  const motivos: string[] = [];
  if (candidato.palavras === "campanha_mais_especifica")
    motivos.push("a campanha nomeia marca, linha ou sabor que o item da sexta não nomeia");
  if (candidato.tamanho === "nao_informado") motivos.push("tamanho não informado em um dos lados");
  if (candidato.tamanho === "parcial") motivos.push("a lista de tamanhos bate só em parte");
  if (candidato.variante === "parcial") motivos.push("a campanha cobre só parte das variantes");
  return motivos;
}

function mesmoPreco(a: RegistroCampanha, b: RegistroCampanha): boolean {
  return a.precoClube === b.precoClube && a.precoNormal === b.precoNormal;
}

function descreverRegistro(registro: RegistroCampanha): string {
  const clube =
    registro.precoClube == null ? "sem preço Clube" : `Clube ${formatarPreco(registro.precoClube)}`;
  return `${registro.descricao.trim()} (${registro.nomeArquivo}, ${clube})`;
}

/** Cruza uma assinatura já pronta da sexta com o lote, sem tolerâncias extras. */
function cruzarAssinatura(
  sexta: AssinaturaProduto,
  registros: readonly RegistroCampanha[],
): ResultadoCruzamento {
  const candidatos: CandidatoCampanha[] = [];
  const quaseCandidatos: QuaseCandidato[] = [];
  for (const registro of registros) {
    const { candidato, quase } = avaliarRegistro(sexta, registro);
    if (candidato) candidatos.push(candidato);
    else if (quase && quaseCandidatos.length < MAXIMO_QUASE_CANDIDATOS) quaseCandidatos.push(quase);
  }
  if (!candidatos.length) return { tipo: "nenhum", quaseCandidatos };

  const confiaveis = candidatos.filter((candidato) => candidato.confiavel);
  if (!confiaveis.length) {
    const motivos = candidatos.map(
      (candidato) =>
        `${descreverRegistro(candidato.registro)}: ${motivosDoCandidato(candidato).join("; ")}`,
    );
    if (candidatos.length > 1) motivos.unshift(`${candidatos.length} produtos possíveis no lote`);
    return { tipo: "ambiguo", candidatos, motivos };
  }

  // Um registro exato vence os normalizados; os demais candidatos (menos
  // seguros) não entram na decisão.
  const exatos = confiaveis.filter(ehExato);
  const escolhidos = exatos.length ? exatos : confiaveis;
  const [primeiro, ...outros] = escolhidos as [CandidatoCampanha, ...CandidatoCampanha[]];
  if (outros.every((outro) => mesmoPreco(outro.registro, primeiro.registro)))
    return {
      tipo: "encontrado",
      registro: primeiro.registro,
      correspondencia: exatos.length ? "exata" : "normalizada",
      repetidos: outros.map((outro) => outro.registro),
      palavrasColadas: [],
    };
  return {
    tipo: "ambiguo",
    candidatos: escolhidos,
    motivos: [
      "Preços diferentes para o mesmo produto no lote",
      ...escolhidos.map((candidato) => descreverRegistro(candidato.registro)),
    ],
  };
}

/** "NEWBRAZ = RAPNEWBRAZ", para avisos e motivos na tela. */
export function descreverPalavrasColadas(coladas: readonly PalavraColada[]): string {
  return coladas
    .map(({ procurada, conhecida }) => `${procurada.toUpperCase()} = ${conhecida.toUpperCase()}`)
    .join(", ");
}

/** Todas as palavras de produto escritas nas descrições do lote. */
function palavrasDoLote(registros: readonly RegistroCampanha[]): Set<string> {
  const palavras = new Set<string>();
  for (const registro of registros)
    for (const palavra of normalizarDescricaoProduto(registro.descricao).palavras)
      palavras.add(palavra);
  return palavras;
}

/**
 * Segunda tentativa, só para o item que não bateu com nada: cada palavra da
 * sexta que não aparece no lote e é o fim de uma única palavra do lote (ou o
 * contrário) é lida como essa palavra, e o cruzamento é refeito com todas as
 * regras de tamanho, variante e preço. `null` quando não há troca possível
 * ou quando nem com a troca o item bate.
 */
function cruzarComPalavrasColadas(
  sexta: AssinaturaProduto,
  registros: readonly RegistroCampanha[],
): ResultadoCruzamento | null {
  const coladas = acharPalavrasColadas(sexta.palavras, palavrasDoLote(registros));
  if (!coladas.length) return null;
  const trocas = new Map(coladas.map(({ procurada, conhecida }) => [procurada, conhecida]));
  const palavras = new Set([...sexta.palavras].map((palavra) => trocas.get(palavra) ?? palavra));
  const resultado = cruzarAssinatura({ ...sexta, palavras }, registros);
  if (resultado.tipo === "encontrado")
    return { ...resultado, correspondencia: "palavra_colada", palavrasColadas: coladas };
  if (resultado.tipo === "ambiguo")
    return {
      ...resultado,
      motivos: [
        `Palavra da sexta colada a outra na campanha: ${descreverPalavrasColadas(coladas)}`,
        ...resultado.motivos,
      ],
    };
  return null;
}

/**
 * Listas "X E Y" ficam fora da tolerância de palavra colada, como na aba
 * Ofertas: elas já vão para revisão manual e uma troca a mais só confundiria.
 */
function ehListaDeVariantes(nomeSexta: string): boolean {
  return /\be\b/.test(normalizarTexto(nomeSexta));
}

/**
 * Procura o item da sexta no lote. `nomeSexta` é o nome da planilha (não o
 * nome editado na tela), o mesmo que alimenta o cruzamento com o catálogo.
 */
export function cruzarItemComCampanhas(
  nomeSexta: string,
  registros: readonly RegistroCampanha[],
): ResultadoCruzamento {
  const sexta = normalizarDescricaoProduto(nomeSexta);
  const resultado = cruzarAssinatura(sexta, registros);
  if (resultado.tipo !== "nenhum" || ehListaDeVariantes(nomeSexta)) return resultado;
  return cruzarComPalavrasColadas(sexta, registros) ?? resultado;
}
