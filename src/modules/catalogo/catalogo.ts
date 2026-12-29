/** Domínio do catálogo: tipos, normalização de códigos e importação. */
import { supabase } from "@/integrations/supabase/client";
import { criarCacheAssincrono } from "@/shared/cache-assincrono";
import { carregarEmPaginas } from "@/shared/paginacao";
import { normalizarTexto, lerNumero, lerPreco } from "@/shared/texto";
import { urlImagemSegura } from "@/shared/url-imagem";
import { ehPorQuilo } from "@/modules/ofertas/regras-oferta";
import { atualizarCatalogo, type CopiaCatalogo } from "./atualizacao-catalogo";
import { carregarResumoCategorias } from "./resumo-categorias";
import { limparEan, limparCodigo, lerCodigoProduto, lerCodigosProduto } from "@/shared/codigos";
export { limparEan, limparCodigo } from "@/shared/codigos";
export { trocarCategoria } from "./atualizacao-catalogo";
import { valorDaColuna, valorDoCampo, type LinhaPlanilha } from "@/modules/planilhas/campos";

export interface Produto {
  updated_at?: string;
  id: string;
  internal_code: string | null;
  promotion_code: string | null;
  ean: string | null;
  additional_eans?: string[];
  description: string;
  unit: string | null;
  unit_price: number | null;
  cost: number | null;
  category: string | null;
  image_url: string | null;
  stock_quantity?: number | null;
  stock_updated_at?: string | null;
}

/**
 * Reconhece uma pesquisa que representa um identificador do catálogo.
 * Aceita os formatos que costumam vir das planilhas, como "1663",
 * "001663" e "1663.0", sem transformar buscas por descrição em código.
 */
export function codigoExatoDaBusca(valor: string): string {
  const termo = valor.trim();
  if (!/^\d+(?:\.0+)?$/.test(termo)) return "";
  return limparCodigo(termo);
}

/**
 * Prepara o texto digitado na busca do catálogo para entrar num filtro `or()`
 * do PostgREST.
 *
 * O filtro é montado como texto (`description.ilike.%termo%,ean.ilike...`), então
 * caracteres com significado na gramática do PostgREST precisam sair:
 * - `,` separa condições (permitiria acrescentar filtros novos);
 * - `(` `)` abrem/fecham grupos `and()`/`or()`;
 * - `"` e `\` mudam o quoting do valor;
 * - `%` e `*` são curingas do `ilike`.
 * Esses caracteres viram espaço. O RLS continua limitando o resultado às
 * linhas do usuário; isto evita erros de parsing e filtros inesperados.
 */
export function termoBuscaCatalogo(valor: string): string {
  return valor
    .replace(/[,()"\\%*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** Máximo de palavras da busca (cada uma vira um filtro AND no servidor). */
const MAXIMO_PALAVRAS_BUSCA = 8;

/**
 * Palavras da busca do catálogo, sem acento, cedilha e caixa: "  Açúcar
 * CRISTAL " → ["acucar", "cristal"]. Pontuação dentro da palavra fica
 * ("coca-cola", "1.5l"); os caracteres perigosos para o PostgREST já saem em
 * `termoBuscaCatalogo`.
 */
export function tokensBuscaCatalogo(valor: string): string[] {
  const termo = termoBuscaCatalogo(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return [...new Set(termo.split(" ").filter(Boolean))].slice(0, MAXIMO_PALAVRAS_BUSCA);
}

/** Cada letra-base casa com todas as suas formas acentuadas, nas duas caixas. */
const VARIANTES_LETRA: Record<string, string> = {
  a: "aáàâãäAÁÀÂÃÄ",
  e: "eéèêëEÉÈÊË",
  i: "iíìîïIÍÌÎÏ",
  o: "oóòôõöOÓÒÔÕÖ",
  u: "uúùûüUÚÙÛÜ",
  c: "cçCÇ",
  n: "nñNÑ",
};

/**
 * Padrão de regex do Postgres (`~*`, operador `imatch` do PostgREST) que acha
 * a palavra em qualquer grafia: "caca" → "c[aá...][cç...][aá...]". As classes
 * listam maiúsculas e minúsculas acentuadas porque o `~*` só garante
 * caixa-insensível para A-Z, conforme o locale do banco.
 *
 * Não usamos `unaccent()` para não exigir extensão nem coluna nova: a tabela
 * tem ~23 mil linhas e o `ilike '%...%'` anterior já percorria todas.
 * Pontuação vira classe de um caractere (`[.]`, `[-]`) e nunca usa barra
 * invertida, que mudaria o quoting do valor no filtro.
 */
export function padraoSemAcento(token: string): string {
  return [...token]
    .map((ch) => {
      const variantes = VARIANTES_LETRA[ch];
      if (variantes) return `[${variantes}]`;
      if (/[a-z0-9]/.test(ch)) return ch;
      if (ch === "-") return "[-]";
      // `[` `]` `^` mudam o sentido de uma classe [ ]: viram "qualquer caractere".
      if (ch === "[" || ch === "]" || ch === "^") return ".";
      return `[${ch}]`;
    })
    .join("");
}

/**
 * Um filtro `or()` por palavra (o PostgREST combina vários `or()` com AND):
 * cada palavra precisa aparecer na descrição (sem acento) ou nos códigos.
 * Todo valor vai entre aspas duplas, então `.`, `:` e `[ ]` não quebram a
 * gramática do filtro.
 */
export function filtrosBuscaCatalogo(valor: string): string[] {
  return tokensBuscaCatalogo(valor).map(
    (token) =>
      `description.imatch."${padraoSemAcento(token)}",` +
      `ean.ilike."%${token}%",internal_code.ilike."%${token}%",promotion_code.ilike."%${token}%"`,
  );
}

export const TODAS = "__all__";
export const SEM_CATEGORIA = "__uncategorized__";

/** O que a tela do Catálogo está filtrando: texto da busca (já aplicado) e arquivo. */
export interface SelecaoCatalogo {
  busca: string;
  categoria: string;
}

/** Subconjunto do construtor de consultas do Supabase usado pelos filtros do Catálogo. */
interface ConsultaFiltravel<Q> {
  or(filtros: string): Q;
  eq(coluna: "category", valor: string): Q;
  is(coluna: "category", valor: null): Q;
}

/** Código exato digitado na busca ("1663", "001663"), ou "" quando é texto. */
export function codigoExatoDaSelecao({ busca }: SelecaoCatalogo): string {
  return codigoExatoDaBusca(termoBuscaCatalogo(busca));
}

/**
 * Aplica a seleção do Catálogo a uma consulta de `products`: uma condição por
 * palavra (AND entre elas, sem acento/cedilha/caixa) ou, com
 * `somenteCodigoExato`, só o código digitado; e o arquivo/categoria. A tabela
 * e a fila de imagens usam esta mesma função, então "Buscar imagens" procura
 * exatamente os produtos que a tela mostra.
 */
export function aplicarSelecaoCatalogo<Q extends ConsultaFiltravel<Q>>(
  consulta: Q,
  selecao: SelecaoCatalogo,
  somenteCodigoExato = false,
): Q {
  const termo = termoBuscaCatalogo(selecao.busca);
  const codigo = codigoExatoDaBusca(termo);
  let filtrada = consulta;
  if (somenteCodigoExato && codigo)
    filtrada = filtrada.or(
      `internal_code.eq.${codigo},promotion_code.eq.${codigo},ean.eq.${codigo},additional_eans.cs.{${codigo}}`,
    );
  else for (const filtro of filtrosBuscaCatalogo(termo)) filtrada = filtrada.or(filtro);
  if (selecao.categoria === SEM_CATEGORIA) filtrada = filtrada.is("category", null);
  else if (selecao.categoria !== TODAS) filtrada = filtrada.eq("category", selecao.categoria);
  return filtrada;
}

export const COLUNAS_PRODUTO_BASE =
  "id, updated_at, internal_code, promotion_code, ean, additional_eans, description, unit, unit_price, category, image_url";
export const COLUNAS_PRODUTO = `${COLUNAS_PRODUTO_BASE}, cost, stock_quantity, stock_updated_at`;
const COLUNAS_PRODUTO_SEM_ESTOQUE = `${COLUNAS_PRODUTO_BASE}, cost`;

/** Identifica erros do PostgREST causados pela ausência da coluna de custo. */
export function erroDeCustoAusente(
  error: { code?: string | null; message?: string | null; details?: string | null } | null,
): boolean {
  if (!error) return false;
  const texto = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (error.code === "PGRST204" || error.code === "42703") && /\bcost\b|custo/.test(texto);
}

/** Identifica instalações que ainda não receberam a migração de estoque. */
function erroDeEstoqueAusente(
  error: { code?: string | null; message?: string | null; details?: string | null } | null,
): boolean {
  if (!error) return false;
  const texto = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    (error.code === "PGRST204" || error.code === "42703") &&
    /stock_quantity|stock_updated_at/.test(texto)
  );
}

function pareceEan(valor: unknown): boolean {
  return /^(\d{12}|\d{13}|\d{14})$/.test(limparEan(valor));
}

function unidadeEhKg(unidade: string | null, descricao: string): boolean {
  return ehPorQuilo(descricao, "", "", "", unidade ?? "");
}

function normalizarProduto(produto: Produto): Produto {
  const porQuilo = unidadeEhKg(produto.unit, produto.description);
  if (porQuilo) {
    const interno = limparCodigo(produto.internal_code);
    const ean = limparEan(produto.ean);
    const codigoInterno = interno || (!pareceEan(ean) ? ean : "");
    return { ...produto, internal_code: codigoInterno || null, ean: null, additional_eans: [] };
  }

  // Produto por unidade usa EAN; código interno nunca participa da chave de busca.
  return {
    ...produto,
    internal_code: null,
    ean: limparEan(produto.ean) || null,
    // "Código 2" é um código oficial: vale com qualquer quantidade de dígitos.
    additional_eans: [
      ...new Set((produto.additional_eans ?? []).map(limparEan).filter(Boolean)),
    ].filter((codigo) => codigo !== limparEan(produto.ean)),
  };
}

export function expandirCodigosDoProduto(produto: Produto): Produto[] {
  const normalizado = normalizarProduto(produto);
  if (unidadeEhKg(normalizado.unit, normalizado.description)) return [normalizado];
  const codigos = [
    ...new Set(
      [normalizado.ean, ...(normalizado.additional_eans ?? [])].filter((codigo): codigo is string =>
        Boolean(codigo),
      ),
    ),
  ];
  return codigos.length
    ? codigos.map((ean) => ({
        ...normalizado,
        ean,
        additional_eans: normalizado.additional_eans ?? [],
      }))
    : [normalizado];
}

const DURACAO_CACHE_CATALOGO_MS = 60_000;
let usuarioDoCache: string | null = null;
/** Trocar ou limpar a conta descarta a cópia e a carga em andamento da anterior. */
export function definirUsuarioDoCatalogo(usuarioId: string | null): boolean {
  if (usuarioDoCache === usuarioId) return false;
  usuarioDoCache = usuarioId;
  cacheCatalogo.limpar();
  return true;
}
const cacheCatalogo = criarCacheAssincrono<CopiaCatalogo>(
  (base) =>
    atualizarCatalogo(base, {
      carregarResumo: carregarResumoCategorias,
      carregarTudo: () => buscarProdutos(),
      carregarCategoria: carregarProdutosDaCategoria,
    }),
  DURACAO_CACHE_CATALOGO_MS,
);

/** Depois de uma gravação: a cópia precisa ser conferida antes do próximo uso. */
export function invalidarCacheCatalogo() {
  cacheCatalogo.invalidar();
}

type ErroSupabase = { message?: string; code?: string };

/**
 * Lê os produtos em páginas paralelas, ordenados por id. As colunas de custo
 * e estoque são opcionais em bancos antigos: o primeiro pedido descobre quais
 * existem e as páginas seguintes usam a mesma escolha.
 */
async function buscarProdutos(categoria?: string | null): Promise<Produto[]> {
  let usarCusto = true;
  let usarEstoque = true;
  const colunas = () =>
    usarEstoque ? COLUNAS_PRODUTO : usarCusto ? COLUNAS_PRODUTO_SEM_ESTOQUE : COLUNAS_PRODUTO_BASE;

  const pedir = async (inicio: number, fim: number, contar: boolean) => {
    let consulta = supabase
      .from("products")
      .select(colunas() as string, contar ? { count: "exact" } : undefined);
    if (categoria === null) consulta = consulta.is("category", null);
    else if (categoria !== undefined) consulta = consulta.eq("category", categoria);
    return (await consulta.order("id", { ascending: true }).range(inicio, fim)) as {
      data: unknown;
      error: ErroSupabase | null;
      count: number | null;
    };
  };

  const registros = await carregarEmPaginas<Produto>(async ({ inicio, fim, contar }) => {
    let resposta = await pedir(inicio, fim, contar);
    if (resposta.error && usarEstoque && erroDeEstoqueAusente(resposta.error)) {
      usarEstoque = false;
      resposta = await pedir(inicio, fim, contar);
    }
    if (resposta.error && usarCusto && erroDeCustoAusente(resposta.error)) {
      usarCusto = false;
      resposta = await pedir(inicio, fim, contar);
    }
    if (resposta.error) throw resposta.error;
    return {
      dados: (resposta.data ?? []) as Produto[],
      total: typeof resposta.count === "number" ? resposta.count : null,
    };
  });

  // Uma inserção durante a carga pode deslocar uma linha para a página
  // seguinte. O id garante que o mesmo cadastro não entra duas vezes.
  const vistos = new Set<string>();
  // O catálogo mantém um cadastro. Para o motor de ofertas, cada EAN da
  // família vira apenas uma visão virtual do mesmo produto.
  return registros.flatMap((produto) => {
    if (vistos.has(produto.id)) return [];
    vistos.add(produto.id);
    return expandirCodigosDoProduto({ ...produto, cost: produto.cost ?? null });
  });
}

/** Recarrega só uma categoria (`null`: sem categoria), já expandida como no catálogo inteiro. */
export function carregarProdutosDaCategoria(categoria: string | null): Promise<Produto[]> {
  return buscarProdutos(categoria);
}

/**
 * Reutiliza a mesma carga entre telas e chamadas simultâneas. Passado um
 * minuto, ou depois de uma gravação, confere o resumo por categoria e baixa só
 * o que mudou, inclusive em outro computador. Sem mudança, devolve a mesma
 * lista: quem recebe não pode alterá-la.
 */
export async function carregarTodosProdutos(): Promise<Produto[]> {
  return (await cacheCatalogo.carregar()).produtos;
}

export interface ProdutoImportado {
  internal_code: string | null;
  promotion_code: string | null;
  ean: string | null;
  additional_eans: string[];
  additional_eans_informados?: boolean;
  description: string;
  unit: string | null;
  unit_price: number | null;
  cost: number | null;
  stock_quantity: number | null;
  stock_updated_at: string | null;
  category: string;
  image_url: string | null;
}

export interface ItemImportacaoCatalogo extends ProdutoImportado {
  match_key: string;
  existing_id: string | null;
}

function identificadoresDoProduto(produto: {
  internal_code: string | null;
  promotion_code: string | null;
  ean: string | null;
  additional_eans?: string[];
  description: string;
}): string[] {
  return [
    produto.promotion_code ? `promocao:${produto.promotion_code}` : "",
    produto.ean ? `ean:${produto.ean}` : "",
    ...(produto.additional_eans ?? []).map((ean) => `ean:${ean}`),
    produto.internal_code ? `interno:${produto.internal_code}` : "",
    `descricao:${normalizarTexto(produto.description)}`,
  ].filter(Boolean);
}

/**
 * Remove repetições do próprio arquivo e informa ao banco qual registro a
 * leitura atual reconheceu. A RPC confirma esse vínculo novamente depois de
 * obter o bloqueio transacional da categoria.
 */
export function prepararItensImportacao(
  produtos: ProdutoImportado[],
  existentes: Produto[],
): { itens: ItemImportacaoCatalogo[]; duplicados: number } {
  const existentesPorCategoriaEChave = new Map<string, Produto | null>();
  for (const produto of existentes) {
    for (const identificador of identificadoresDoProduto(produto)) {
      const chave = `${produto.category ?? ""}\u0000${identificador}`;
      const anterior = existentesPorCategoriaEChave.get(chave);
      existentesPorCategoriaEChave.set(
        chave,
        anterior === undefined ? produto : anterior?.id === produto.id ? produto : null,
      );
    }
  }
  const chavesVistas = new Set<string>();
  const idsVinculados = new Set<string>();
  const itens: ItemImportacaoCatalogo[] = [];
  let duplicados = 0;

  for (const produto of produtos) {
    const matchKey = chaveDoProduto(produto);
    const chaveComCategoria = `${produto.category}\u0000${matchKey}`;
    if (chavesVistas.has(chaveComCategoria)) {
      duplicados++;
      continue;
    }
    chavesVistas.add(chaveComCategoria);
    const encontrado = identificadoresDoProduto(produto)
      .map((identificador) =>
        existentesPorCategoriaEChave.get(`${produto.category}\u0000${identificador}`),
      )
      .find((item): item is Produto => Boolean(item));
    // Um cadastro antigo pode virar duas ou mais linhas quando o ERP passa a
    // informar todos os códigos. Só a primeira linha atualiza o registro antigo;
    // as demais são inseridas e herdam a imagem já revisada.
    const existente = encontrado && !idsVinculados.has(encontrado.id) ? encontrado : null;
    if (existente) idsVinculados.add(existente.id);
    itens.push({
      ...produto,
      image_url: produto.image_url ?? (existente ? null : (encontrado?.image_url ?? null)),
      match_key: matchKey,
      existing_id: existente?.id ?? null,
    });
  }

  return { itens, duplicados };
}

function primeiroCustoValido(...valores: unknown[]): number | null {
  for (const valor of valores) {
    const custo = lerPreco(valor);
    if (custo != null && custo >= 0) return custo;
  }
  return null;
}

/**
 * Converte uma linha da origem em produto.
 * Coluna A do CSV é ignorada. A coluna O da origem é o custo.
 * Produtos por Kg usam código interno e deixam EAN vazio; unidades usam EAN.
 */
export function linhaParaProduto(
  linha: LinhaPlanilha,
  categoria: string,
  atualizadoEm = new Date().toISOString(),
): ProdutoImportado | null {
  const descricao = String(
    valorDoCampo(linha, ["Descrição", "Descricao", "Produto", "Nome", "Mercadoria"]) || "",
  ).trim();
  if (!descricao) return null;

  const unidade = String(valorDoCampo(linha, ["Un.", "Un", "Unidade"]) || "").trim();
  const porQuilo = unidadeEhKg(unidade, descricao);
  const eanInformado = limparEan(
    valorDoCampo(linha, ["EAN", "Código de barras", "Codigo de barras", "GTIN", "EAN13"]),
  );
  const codigoPromocaoExplicito = limparCodigo(
    valorDoCampo(linha, [
      "Código da promoção",
      "Codigo da promocao",
      "Cód. Promoção",
      "Cod. Promocao",
      "Código promoção",
      "Codigo promocao",
    ]),
  );
  const codigoInternoExplicito = limparCodigo(
    valorDoCampo(linha, [
      "Cód. Interno",
      "Cod. Interno",
      "Código Interno",
      "Codigo Interno",
      "Código da balança",
      "Codigo da balanca",
    ]),
  );
  const codigoGenerico = limparCodigo(
    valorDoCampo(linha, [
      "Código do produto",
      "Codigo do produto",
      "Código",
      "Codigo",
      "Cod.",
      "Cod",
    ]),
  );
  // Coluna B do ERP ("Código"): é o código principal do produto por unidade,
  // com qualquer quantidade de dígitos. Lida pelo nome exato do cabeçalho;
  // uma coluna "EAN" explícita (outros layouts) continua tendo prioridade.
  const colunaCodigo = campoExato(linha, NOMES_COLUNA_CODIGO);
  const colunaEan = campoExato(linha, NOMES_COLUNA_EAN);

  let internalCode = "";
  let ean = "";
  if (porQuilo) {
    internalCode =
      codigoInternoExplicito ||
      (!pareceEan(eanInformado) ? eanInformado : "") ||
      (!pareceEan(codigoGenerico) ? codigoGenerico : "");
  } else {
    ean =
      colunaCodigo !== undefined || colunaEan !== undefined
        ? lerCodigoProduto(colunaEan) || lerCodigoProduto(colunaCodigo)
        : eanInformado || (pareceEan(codigoGenerico) ? limparEan(codigoGenerico) : "");
  }

  const custoPorCabecalho = valorDoCampo(linha, [
    "Custo",
    "Custo unitário",
    "Custo unitario",
    "Custo Un.",
    "Custo médio",
    "Custo medio",
    "Custo produto",
    "Custo do produto",
    "Preço de custo",
    "Preco de custo",
    "Valor de custo",
    "CMV",
  ]);

  // CSV: A é descartada, então O original fica no índice 13.
  // XLSX: A permanece, então O original fica no índice 14.
  const custoPorPosicaoCsv = valorDaColuna(linha, 13);
  const custoPorPosicaoXlsx = valorDaColuna(linha, 14);
  const custoImportado = primeiroCustoValido(
    custoPorCabecalho,
    custoPorPosicaoCsv,
    custoPorPosicaoXlsx,
  );
  // Estoque pode ser negativo no ERP; preço e custo não.
  const estoqueImportado = lerNumero(
    valorDoCampo(linha, [
      "Qtd.",
      "Qtd",
      "Quantidade em estoque",
      "Qtd. estoque",
      "Qtd estoque",
      "Estoque atual",
      "Estoque",
      "Saldo",
    ]),
  );

  return {
    internal_code: internalCode || null,
    promotion_code: codigoPromocaoExplicito || null,
    ean: ean || null,
    additional_eans: [],
    description: descricao,
    unit: unidade || null,
    unit_price: lerPreco(valorDoCampo(linha, ["Preço Un.", "Preco Un", "Preço", "Preco", "Valor"])),
    cost: custoImportado,
    stock_quantity: estoqueImportado,
    stock_updated_at: estoqueImportado == null ? null : atualizadoEm,
    category: String(valorDoCampo(linha, ["Categoria"]) || categoria).trim() || categoria,
    image_url: urlImagemSegura(
      valorDoCampo(linha, ["URL da imagem", "URL Imagem", "Imagem", "Foto"]),
    ),
  };
}

/**
 * Converte uma linha do catálogo em um cadastro. Os códigos de barras da
 * coluna "Código 2" ficam associados ao EAN principal no mesmo produto.
 */
export function linhaParaProdutos(
  linha: LinhaPlanilha,
  categoria: string,
  atualizadoEm = new Date().toISOString(),
): ProdutoImportado[] {
  const produto = linhaParaProduto(linha, categoria, atualizadoEm);
  if (!produto) return [];
  if (unidadeEhKg(produto.unit, produto.description)) return [produto];

  const informado = Object.keys(linha).some((chave) =>
    NOMES_COLUNA_SECUNDARIA.has(chaveColuna(chave)),
  );
  // Coluna B fica como código principal; "Código 2" é código oficial adicional.
  // Nenhum dos dois é filtrado por quantidade de dígitos.
  const codigosSecundarios = lerCodigosProduto(campoExato(linha, NOMES_COLUNA_SECUNDARIA));
  const codigos = [...new Set([produto.ean ?? "", ...codigosSecundarios].filter(Boolean))];
  return [
    {
      ...produto,
      ean: codigos[0] ?? null,
      additional_eans: codigos.slice(1),
      additional_eans_informados: informado,
    },
  ];
}

const chaveColuna = (valor: string) => normalizarTexto(valor).replace(/[^a-z0-9]/g, "");
const NOMES_COLUNA_CODIGO = new Set(
  ["Código", "Codigo", "Cód.", "Cod.", "Código do produto", "Codigo do produto"].map(chaveColuna),
);
const NOMES_COLUNA_EAN = new Set(
  ["EAN", "Código de barras", "Codigo de barras", "GTIN", "EAN13"].map(chaveColuna),
);
const NOMES_COLUNA_SECUNDARIA = new Set(
  [
    "Código 2",
    "Codigo 2",
    "Cód. 2",
    "Cod. 2",
    "EAN 2",
    "Código de barras 2",
    "Codigo de barras 2",
    "GTIN 2",
  ].map(chaveColuna),
);

/** Valor da primeira coluna cujo cabeçalho é exatamente um dos nomes (sem parcial). */
function campoExato(linha: LinhaPlanilha, nomes: Set<string>): unknown {
  for (const [chave, valor] of Object.entries(linha))
    if (nomes.has(chaveColuna(chave))) return valor;
  return undefined;
}

/** Campo omitido preserva o cadastro; coluna presente vazia limpa os códigos. */
export function serializarItensImportacao(produtos: ProdutoImportado[]) {
  return produtos.map(({ additional_eans_informados, additional_eans, ...produto }) =>
    additional_eans_informados === false ? produto : { ...produto, additional_eans },
  );
}

function chaveDoProduto(produto: {
  internal_code: string | null;
  promotion_code: string | null;
  ean: string | null;
  description: string;
}): string {
  return identificadoresDoProduto(produto)[0] ?? "";
}

/**
 * Confere se o conteúdo parece pertencer à categoria obtida do nome do arquivo.
 * Retorna uma mensagem somente quando há evidência suficiente para bloquear a carga.
 */
export function erroCategoriaDaImportacao(
  categoriaArquivo: string,
  produtos: ProdutoImportado[],
  existentes: Produto[],
): string | null {
  if (!produtos.length) return "O arquivo não contém nenhum produto válido.";

  if (produtos.some((produto) => produto.category !== categoriaArquivo))
    return `O conteúdo informa outra categoria. A carga foi bloqueada.`;
  const atuais = existentes.filter((produto) => produto.category === categoriaArquivo);
  const chavesNovas = new Set(produtos.flatMap(identificadoresDoProduto));
  const chavesAtuais = new Set(atuais.flatMap(identificadoresDoProduto));
  const comuns = [...chavesNovas].filter((chave) => chavesAtuais.has(chave)).length;
  const produtosCorrespondentesAtuais = produtos.filter((produto) =>
    identificadoresDoProduto(produto).some((chave) => chavesAtuais.has(chave)),
  ).length;

  if (atuais.length >= 20 && produtos.length >= 10) {
    if (comuns / Math.min(chavesAtuais.size, chavesNovas.size) < 0.05)
      return `O conteúdo quase não corresponde à categoria ${categoriaArquivo}.`;
  }

  if (existentes.length) {
    const contagemPorCategoria = new Map<string, number>();
    for (const produto of existentes) {
      if (!produto.category || produto.category === categoriaArquivo) continue;
      const corresponde = identificadoresDoProduto(produto).some((chave) => chavesNovas.has(chave));
      if (corresponde)
        contagemPorCategoria.set(
          produto.category,
          (contagemPorCategoria.get(produto.category) ?? 0) + 1,
        );
    }
    const melhor = [...contagemPorCategoria.entries()].sort((a, b) => b[1] - a[1])[0];
    if (
      melhor &&
      melhor[1] >= 3 &&
      melhor[1] / produtos.length >= 0.5 &&
      melhor[1] > produtosCorrespondentesAtuais
    )
      return `O conteúdo corresponde à categoria ${melhor[0]}, mas o nome do arquivo criaria ${categoriaArquivo}.`;
  }

  return null;
}
