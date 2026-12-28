import type { ResumoImportacao } from "./use-historico-importacoes";
import { useOperacoesConta } from "@/hooks/use-operacoes-conta";
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { categoriaPeloNomeDoArquivo } from "@/modules/planilhas/campos";
import { lerPreco, normalizarTexto } from "@/shared/texto";
import {
  COLUNAS_PRODUTO,
  COLUNAS_PRODUTO_BASE,
  carregarProdutosDaCategoria,
  carregarTodosProdutos,
  aplicarSelecaoCatalogo,
  codigoExatoDaSelecao,
  erroCategoriaDaImportacao,
  erroDeCustoAusente,
  invalidarCacheCatalogo,
  limparCodigo,
  limparEan,
  linhaParaProdutos,
  prepararItensImportacao,
  serializarItensImportacao,
  trocarCategoria,
  SEM_CATEGORIA,
  TODAS,
  type Produto,
} from "@/modules/catalogo/catalogo";
import { carregarEmPaginas } from "@/shared/paginacao";
import { urlImagemSegura } from "@/shared/url-imagem";
import { confirmar } from "@/components/confirmar";
import {
  problemasDoLote,
  resultadoVazio,
  textoResumoImportacao,
  type ProgressoImportacao,
  type RelatorioImportacao,
  type ResultadoArquivoLote,
} from "@/modules/catalogo/importacao-lote";

/** Mensagem e detalhes de um erro do Supabase ou de uma exceção comum. */
function descreverErro(erro: unknown): { mensagem: string; detalhes: string } {
  const falha =
    typeof erro === "object" && erro !== null
      ? (erro as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown })
      : null;
  const mensagem =
    erro instanceof Error
      ? erro.message
      : falha?.message
        ? String(falha.message)
        : "Falha na importação";
  const detalhes = [falha?.details, falha?.hint, falha?.code && `Código: ${falha.code}`]
    .filter(Boolean)
    .map(String)
    .join(" · ");
  return { mensagem, detalhes };
}

export const POR_PAGINA = 20;
export { SEM_CATEGORIA, TODAS } from "@/modules/catalogo/catalogo";
export type FiltroImagemCatalogo = "todos" | "com" | "sem";
export const FORMULARIO_VAZIO = {
  description: "",
  internal_code: "",
  promotion_code: "",
  ean: "",
  additional_eans: "",
  unit: "",
  category: "",
  unit_price: "",
  cost: "",
  image_url: "",
};
export type FormularioProduto = typeof FORMULARIO_VAZIO;

export interface ConflitoCatalogo {
  chave: string;
  description: string;
  category: string | null;
  produtos: Produto[];
}

export function useConflitosCatalogo(ativo: boolean) {
  return useQuery({
    queryKey: ["catalog-conflicts"],
    enabled: ativo,
    queryFn: async (): Promise<ConflitoCatalogo[]> => {
      const todos = await carregarEmPaginas<Produto>(async ({ inicio, fim, contar }) => {
        const { data, error, count } = await supabase
          .from("products")
          .select(COLUNAS_PRODUTO, contar ? { count: "exact" } : undefined)
          .order("description")
          .order("id")
          .range(inicio, fim);
        if (error) throw error;
        return { dados: (data ?? []) as unknown as Produto[], total: count };
      });
      const grupos = new Map<string, Produto[]>();
      for (const produto of todos) {
        const chave = `${produto.category ?? ""}\u0000${normalizarTexto(produto.description)}`;
        const grupo = grupos.get(chave);
        if (grupo) grupo.push(produto);
        else grupos.set(chave, [produto]);
      }
      return [...grupos.entries()]
        .filter(([, produtos]) => {
          if (produtos.length < 2) return false;
          const dados = new Set(
            produtos.map((produto) =>
              JSON.stringify([
                produto.internal_code,
                produto.unit,
                produto.unit_price,
                produto.cost,
                produto.stock_quantity,
              ]),
            ),
          );
          return dados.size > 1;
        })
        .map(([chave, produtos]) => ({
          chave,
          description: produtos[0]!.description,
          category: produtos[0]!.category,
          produtos,
        }));
    },
  });
}

interface FiltrosPaginaCatalogo {
  busca: string;
  categoria: string;
  filtroImagem: FiltroImagemCatalogo;
}

export function consultaPaginaCatalogo(filtros: FiltrosPaginaCatalogo, pagina: number) {
  return {
    queryKey: ["products", filtros.busca, filtros.categoria, filtros.filtroImagem, pagina],
    queryFn: () => buscarPaginaCatalogo(filtros, pagina),
  };
}

async function buscarPaginaCatalogo(
  { busca: buscaAplicada, categoria, filtroImagem }: FiltrosPaginaCatalogo,
  pagina: number,
) {
  const selecao = { busca: buscaAplicada, categoria };
  const codigoExato = codigoExatoDaSelecao(selecao);
  const consultar = async (colunas: string, somenteCodigoExato = false) => {
    // Uma condição por palavra (AND entre elas), sem acento/cedilha/caixa,
    // aplicada no banco antes da paginação: vale para o catálogo inteiro.
    let consulta = aplicarSelecaoCatalogo(
      supabase
        .from("products")
        .select(colunas, { count: "exact" })
        .order("description")
        .order("id", { ascending: true })
        .range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1),
      selecao,
      somenteCodigoExato,
    );
    if (filtroImagem === "com") consulta = consulta.not("image_url", "is", null);
    else if (filtroImagem === "sem") consulta = consulta.is("image_url", null);
    return consulta;
  };
  let consulta = await consultar(COLUNAS_PRODUTO, Boolean(codigoExato));
  if (consulta.error && erroDeCustoAusente(consulta.error))
    consulta = await consultar(COLUNAS_PRODUTO_BASE, Boolean(codigoExato));
  // Um número pode fazer parte da descrição (por exemplo, "carvão 4 kg").
  // Quando nenhum identificador exato existe, preservamos a busca ampla anterior.
  if (!consulta.error && codigoExato && (consulta.count ?? 0) === 0) {
    consulta = await consultar(COLUNAS_PRODUTO);
    if (consulta.error && erroDeCustoAusente(consulta.error))
      consulta = await consultar(COLUNAS_PRODUTO_BASE);
  }
  if (consulta.error) throw consulta.error;
  return {
    linhas: ((consulta.data ?? []) as unknown as Produto[]).map((produto) => ({
      ...produto,
      cost: produto.cost ?? null,
    })),
    total: consulta.count ?? 0,
  };
}

async function carregarCategorias(): Promise<string[]> {
  const nomes = new Set<string>();
  let semCategoria = false;
  // Sem ordem fixa, o servidor pode repetir ou pular linhas entre páginas.
  const linhas = await carregarEmPaginas(async ({ inicio, fim, contar }) => {
    const { data, error, count } = await supabase
      .from("products")
      .select("category", contar ? { count: "exact" } : undefined)
      .order("id")
      .range(inicio, fim);
    if (error) throw error;
    return { dados: data ?? [], total: count };
  });
  linhas.forEach((produto) =>
    produto.category ? nomes.add(produto.category) : (semCategoria = true),
  );
  const lista = [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return semCategoria ? [SEM_CATEGORIA, ...lista] : lista;
}

export function useCatalogo() {
  const { iniciar, ativa } = useOperacoesConta();
  const importacaoEmAndamento = useRef<Promise<void> | null>(null);
  const pararAposArquivoAtual = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const campoArquivo = useRef<HTMLInputElement>(null);
  const [busca, setBuscaAtual] = useState("");
  const [categoria, setCategoriaAtual] = useState(TODAS);
  const [filtroImagem, setFiltroImagemAtual] = useState<FiltroImagemCatalogo>("todos");
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [pagina, setPagina] = useState(0);
  const [editando, setEditando] = useState<Produto | null>(null);
  const [formulario, setFormulario] = useState<FormularioProduto>(FORMULARIO_VAZIO);
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const [importando, setImportando] = useState(false);
  const [progressoImportacao, setProgressoImportacao] = useState<ProgressoImportacao | null>(null);
  const [relatorioImportacao, setRelatorioImportacao] = useState<RelatorioImportacao | null>(null);

  // A consulta só sai quando a digitação para por um instante: a busca roda no
  // servidor (regex sem acento em ~23 mil produtos) e não precisa de uma
  // requisição por tecla. O campo mostra `busca` na hora.
  const [buscaAplicada, setBuscaAplicada] = useState("");
  useEffect(() => {
    // O efeito só roda quando o texto muda, então voltar à página 1 é seguro.
    const temporizador = window.setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(0);
    }, 250);
    return () => window.clearTimeout(temporizador);
  }, [busca]);

  function setBusca(valor: string) {
    setBuscaAtual(valor);
  }

  function setCategoria(valor: string) {
    setCategoriaAtual(valor);
    setPagina(0);
  }

  function setFiltroImagem(valor: FiltroImagemCatalogo) {
    setFiltroImagemAtual(valor);
    setPagina(0);
  }

  const invalidarListas = () => {
    invalidarCacheCatalogo();
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-conflicts"] });
    queryClient.invalidateQueries({ queryKey: ["product-categories"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] });
    queryClient.invalidateQueries({ queryKey: ["image-summary"] });
    queryClient.invalidateQueries({ queryKey: ["image-queue"] });
    queryClient.invalidateQueries({ queryKey: ["image-review"] });
    queryClient.invalidateQueries({ queryKey: ["image-candidates"] });
  };
  const atualizarListas = () => {
    if (ativa()) invalidarListas();
  };

  const categorias = useQuery({ queryKey: ["product-categories"], queryFn: carregarCategorias });
  const filtrosPagina = { busca: buscaAplicada, categoria, filtroImagem };
  const produtos = useQuery({
    ...consultaPaginaCatalogo(filtrosPagina, pagina),
    // Mantém a página atual na tela enquanto a próxima chega: a tabela e a
    // paginação não somem a cada troca de página, filtro ou busca.
    placeholderData: keepPreviousData,
  });
  const totalPaginas = Math.max(1, Math.ceil((produtos.data?.total ?? 0) / POR_PAGINA));
  // Depois de excluir os últimos itens da última página, o total encolhe e a
  // página atual pode ficar além da última: volta para a última que existe.
  useEffect(() => {
    if (produtos.isPlaceholderData || !produtos.data) return;
    if (pagina >= totalPaginas) setPagina(totalPaginas - 1);
  }, [pagina, totalPaginas, produtos.data, produtos.isPlaceholderData]);
  const proximaPagina =
    pagina + 1 < totalPaginas && !produtos.isPlaceholderData ? pagina + 1 : null;
  useEffect(() => {
    // A página seguinte já fica pronta para o próximo clique.
    if (proximaPagina === null) return;
    void queryClient.prefetchQuery(
      consultaPaginaCatalogo({ busca: buscaAplicada, categoria, filtroImagem }, proximaPagina),
    );
  }, [queryClient, buscaAplicada, categoria, filtroImagem, proximaPagina]);

  const salvar = useMutation({
    mutationFn: async () => {
      if (!formulario.description.trim()) throw new Error("Informe a descrição do produto.");
      const imagem = urlImagemSegura(formulario.image_url);
      if (formulario.image_url.trim() && !imagem)
        throw new Error("Use um endereço de imagem que comece com http:// ou https://.");
      for (const [campo, rotulo] of [
        ["unit_price", "preço"],
        ["cost", "custo"],
      ] as const)
        if (formulario[campo].trim() && lerPreco(formulario[campo]) == null)
          throw new Error(`Informe o ${rotulo} como um único valor positivo, por exemplo 10,99.`);
      const { cliente, signal, usuarioId } = await iniciar();
      const dados = {
        description: formulario.description.trim(),
        internal_code: formulario.internal_code.trim() || null,
        promotion_code: limparCodigo(formulario.promotion_code) || null,
        ean: limparEan(formulario.ean) || null,
        additional_eans: formulario.additional_eans
          .split(/[;,|\n]+/)
          .map(limparEan)
          .filter(Boolean),
        unit: formulario.unit.trim() || null,
        category: formulario.category.trim() || null,
        image_url: imagem,
        unit_price: lerPreco(formulario.unit_price),
        cost: lerPreco(formulario.cost),
      };
      signal.throwIfAborted();
      if (editando && !editando.updated_at) throw new Error("Reabra o produto antes de editar.");
      const resultado = editando
        ? await cliente
            .from("products")
            .update(dados)
            .eq("id", editando.id)
            .eq("updated_at", editando.updated_at!)
            .select("id")
        : await cliente
            .from("products")
            .insert({ ...dados, user_id: usuarioId })
            .select("id");
      if (resultado.error) throw resultado.error;
      if (!resultado.data?.length)
        throw new Error(
          "O produto foi alterado por outra operação. Reabra o cadastro para revisar os dados atuais.",
        );
    },
    onSuccess: () => {
      if (!ativa()) return;
      toast.success(editando ? "Produto atualizado" : "Produto cadastrado");
      setDialogoAberto(false);
      setEditando(null);
      setFormulario(FORMULARIO_VAZIO);
      atualizarListas();
    },
    onError: (erro: Error) => {
      if (ativa()) toast.error(erro.message);
    },
  });

  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const { cliente } = await iniciar();
      const { error } = await cliente.from("products").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      if (!ativa()) return;
      toast.success("Produto excluído");
      atualizarListas();
    },
    onError: (erro: Error) => {
      if (ativa()) toast.error(erro.message);
    },
  });

  /** Exclui os produtos dos arquivos marcados; `true` quando a exclusão terminou. */
  async function excluirSelecionadas(): Promise<boolean> {
    if (!selecionadas.length) return false;
    const nomes = selecionadas.map((item) => (item === SEM_CATEGORIA ? "Sem categoria" : item));
    const confirmou = await confirmar({
      titulo: `Excluir todos os produtos destes ${selecionadas.length} arquivo(s)?`,
      itens: nomes,
      confirmar: "Excluir produtos",
      destrutiva: true,
    });
    if (!confirmou) return false;
    try {
      const { cliente, signal } = await iniciar();
      for (const grupo of selecionadas) {
        signal.throwIfAborted();
        const consulta = cliente.from("products").delete();
        const resultado =
          grupo === SEM_CATEGORIA
            ? await consulta.is("category", null)
            : await consulta.eq("category", grupo);
        if (resultado.error) throw resultado.error;
      }
      signal.throwIfAborted();
      setSelecionadas([]);
      setCategoria(TODAS);
      setPagina(0);
      toast.success("Importações excluídas");
      atualizarListas();
      return true;
    } catch (erro) {
      if (ativa()) toast.error(erro instanceof Error ? erro.message : "Não foi possível excluir");
      return false;
    }
  }

  async function importar(arquivos: FileList | null) {
    if (!arquivos?.length || importacaoEmAndamento.current) return;
    const parada = new AbortController();
    pararAposArquivoAtual.current = parada;
    const execucao = executarImportacao(Array.from(arquivos), parada.signal);
    importacaoEmAndamento.current = execucao;
    try {
      await execucao;
    } finally {
      importacaoEmAndamento.current = null;
      pararAposArquivoAtual.current = null;
    }
  }

  async function executarImportacao(lista: File[], parada: AbortSignal) {
    setImportando(true);
    // Vários arquivos: confere tudo antes de gravar, segue nos erros de um
    // arquivo e mostra o relatório por arquivo. Um arquivo só: como antes.
    const emLote = lista.length > 1;
    const inicio = performance.now();
    let cargasConfirmadas = 0;
    let conta: { signal: AbortSignal; usuarioId: string } | null = null;
    const parou = new Promise<null>((resolver) =>
      parada.addEventListener("abort", () => resolver(null), { once: true }),
    );
    const naoImportado = (nome: string, categoriaArquivo: string) =>
      resultadoVazio(
        nome,
        categoriaArquivo,
        "nao_importado",
        "Importação parada antes deste arquivo.",
      );
    try {
      const { cliente, signal, usuarioId } = await iniciar();
      conta = { signal, usuarioId };

      let codigosSecundarios = 0;
      // O catálogo inteiro é baixado uma vez, junto com a leitura dos
      // arquivos. Depois de cada carga, só a categoria importada é recarregada.
      const catalogoInicial = carregarTodosProdutos();
      catalogoInicial.catch(() => undefined);
      let catalogo: Produto[] | null = null;
      let categoriaAlterada: string | null = null;

      const { lerPlanilha } = await import("@/modules/planilhas/planilha");
      signal.throwIfAborted();

      // 1. Lê todos os arquivos antes de gravar qualquer um.
      const lidos: Array<{
        arquivo: File;
        categoria: string;
        convertidos: ReturnType<typeof linhaParaProdutos>;
        linhasComErro: number;
        erroLeitura?: string;
      }> = [];
      for (const [indice, arquivo] of lista.entries()) {
        if (parada.aborted) break;
        if (emLote)
          setProgressoImportacao({
            etapa: "lendo",
            atual: indice + 1,
            total: lista.length,
            arquivo: arquivo.name,
            parando: false,
          });
        const categoriaArquivo = categoriaPeloNomeDoArquivo(arquivo.name);
        try {
          const linhas = await lerPlanilha(arquivo);
          const atualizadoEm = new Date().toISOString();
          let linhasComErro = 0;
          const convertidos = linhas.flatMap((linha) => {
            const produtos = linhaParaProdutos(linha, categoriaArquivo, atualizadoEm);
            if (!produtos.length) linhasComErro++;
            return produtos;
          });
          lidos.push({ arquivo, categoria: categoriaArquivo, convertidos, linhasComErro });
        } catch (erro) {
          if (!emLote) throw erro;
          lidos.push({
            arquivo,
            categoria: categoriaArquivo,
            convertidos: [],
            linhasComErro: 0,
            erroLeitura: descreverErro(erro).mensagem,
          });
        }
        signal.throwIfAborted();
      }

      // Parada na leitura: nada foi gravado e a conferência ficaria incompleta.
      const paradaNaLeitura = parada.aborted;
      if (emLote && !paradaNaLeitura) {
        const problemas = problemasDoLote(
          lidos.map((lido) => ({
            arquivo: lido.arquivo.name,
            categoria: lido.categoria,
            produtos: lido.convertidos.length,
            ...(lido.erroLeitura ? { erroLeitura: lido.erroLeitura } : {}),
          })),
        );
        if (problemas.length) {
          if (ativa()) setRelatorioImportacao({ resultados: [], problemas, segundos: "0" });
          return;
        }
      }

      // 2. Grava um arquivo por vez; cada carga é atômica no banco.
      const resultados: ResultadoArquivoLote[] = paradaNaLeitura
        ? lista.map(({ name }) => naoImportado(name, categoriaPeloNomeDoArquivo(name)))
        : [];
      for (const [indice, lido] of paradaNaLeitura ? [] : lidos.entries()) {
        const nome = lido.arquivo.name;
        if (parada.aborted) {
          resultados.push(naoImportado(nome, lido.categoria));
          continue;
        }
        if (emLote)
          setProgressoImportacao({
            etapa: "gravando",
            atual: indice + 1,
            total: lidos.length,
            arquivo: nome,
            parando: false,
          });
        signal.throwIfAborted();
        // Parar durante o download do catálogo não espera ele terminar: este
        // arquivo ainda não começou a ser gravado.
        catalogo ??= await Promise.race([catalogoInicial, parou]);
        if (catalogo && categoriaAlterada !== null) {
          const recarregados = await Promise.race([
            carregarProdutosDaCategoria(categoriaAlterada),
            parou,
          ]);
          if (recarregados) {
            catalogo = trocarCategoria(catalogo, categoriaAlterada, recarregados);
            categoriaAlterada = null;
          }
        }
        signal.throwIfAborted();
        if (!catalogo || parada.aborted) {
          resultados.push(naoImportado(nome, lido.categoria));
          continue;
        }
        const existentes = catalogo;
        codigosSecundarios += lido.convertidos.reduce(
          (total, produto) => total + produto.additional_eans.length,
          0,
        );
        // Conferida de novo aqui, com o catálogo já atualizado pelos arquivos anteriores.
        const erroCategoria = erroCategoriaDaImportacao(
          lido.categoria,
          lido.convertidos,
          existentes,
        );
        if (erroCategoria) {
          if (!emLote) throw new Error(`O arquivo ${nome} foi bloqueado: ${erroCategoria}`);
          resultados.push(resultadoVazio(nome, lido.categoria, "bloqueado", erroCategoria));
          continue;
        }

        const preparados = prepararItensImportacao(lido.convertidos, existentes);
        let carga: ResumoImportacao;
        try {
          const { data, error } = await cliente.rpc("import_catalog", {
            p_file_name: nome,
            p_category: lido.categoria,
            p_products: serializarItensImportacao(preparados.itens) as unknown as Json,
            p_ignored_count: preparados.duplicados,
            p_error_count: lido.linhasComErro,
          });
          if (error) throw error;
          carga = data as unknown as ResumoImportacao;
        } catch (erro) {
          if (!emLote || signal.aborted) throw erro;
          // Sem resposta não dá para saber se gravou: recarrega a categoria antes do próximo.
          categoriaAlterada = lido.categoria;
          const { mensagem, detalhes } = descreverErro(erro);
          resultados.push(
            resultadoVazio(
              nome,
              lido.categoria,
              "falhou",
              [mensagem, detalhes, "Confira o histórico antes de repetir este arquivo."]
                .filter(Boolean)
                .join(" · "),
            ),
          );
          continue;
        }
        cargasConfirmadas++;
        invalidarCacheCatalogo();
        categoriaAlterada = lido.categoria;
        resultados.push({
          arquivo: nome,
          categoria: lido.categoria,
          status: "importado",
          inseridos: carga.inserted_count,
          atualizados: carga.updated_count,
          ignorados: carga.ignored_count,
          linhasComErro: carga.error_count,
        });
      }

      signal.throwIfAborted();
      const segundos = ((performance.now() - inicio) / 1000).toFixed(1);
      if (emLote) {
        if (ativa()) setRelatorioImportacao({ resultados, problemas: [], segundos });
        if (parada.aborted) {
          toast.warning(`Importação interrompida. ${textoResumoImportacao(resultados)}`);
          return;
        }
        const todos = resultados.every((item) => item.status === "importado");
        (todos ? toast.success : toast.warning)(textoResumoImportacao(resultados));
        return;
      }
      if (parada.aborted) {
        toast.warning(`Importação interrompida. ${textoResumoImportacao(resultados)}`);
        return;
      }
      const somar = (campo: "inseridos" | "atualizados" | "ignorados" | "linhasComErro") =>
        resultados.reduce((total, item) => total + item[campo], 0);
      const importados = somar("inseridos");
      const atualizados = somar("atualizados");
      if (!importados && !atualizados)
        toast.warning(
          `Nenhum produto novo. ${somar("ignorados")} ignorado(s) e ${somar("linhasComErro")} linha(s) com erro.`,
        );
      else
        toast.success(
          `${importados} produto(s) importado(s) e ${atualizados} atualizado(s) em ${segundos}s. ${codigosSecundarios} código(s) secundário(s) lido(s). Imagens ficam na fila do Catálogo.`,
        );
    } catch (erro) {
      if (conta?.signal.aborted || !ativa()) {
        // Saiu da tela ou da conta no meio: o erro é só o cancelamento do pedido.
        toast.warning(
          `Importação interrompida. ${cargasConfirmadas} de ${lista.length} arquivo(s) importado(s).`,
          {
            description:
              "Confira o histórico: o arquivo que estava sendo gravado pode ter sido concluído.",
            duration: 15_000,
          },
        );
        return;
      }
      const { mensagem, detalhes } = descreverErro(erro);
      toast.error(mensagem, {
        description: [
          detalhes,
          cargasConfirmadas
            ? `${cargasConfirmadas} carga(s) já confirmada(s). Confira o catálogo e o histórico antes de repetir a importação.`
            : "Não foi possível concluir a importação. Confira o histórico antes de tentar novamente.",
        ]
          .filter(Boolean)
          .join(" · "),
        duration: 15_000,
      });
    } finally {
      if (ativa()) {
        setImportando(false);
        setProgressoImportacao(null);
      }
      if (campoArquivo.current) campoArquivo.current.value = "";
      if (cargasConfirmadas && conta && (await contaContinua(conta))) {
        invalidarListas();
        queryClient.invalidateQueries({ queryKey: ["catalog-imports"] });
      }
    }
  }

  /** Fora da tela a operação já foi cancelada, mas a conta pode ser a mesma. */
  async function contaContinua({ signal, usuarioId }: { signal: AbortSignal; usuarioId: string }) {
    if (!signal.aborted) return true;
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id === usuarioId;
  }

  /** Termina o arquivo que está gravando e não começa os seguintes. */
  function pararImportacao() {
    if (!pararAposArquivoAtual.current) return;
    pararAposArquivoAtual.current.abort();
    setProgressoImportacao((atual) => (atual ? { ...atual, parando: true } : atual));
  }

  /** Para a importação e espera terminar o arquivo que está sendo gravado. */
  async function pararImportacaoEAguardar() {
    pararImportacao();
    await importacaoEmAndamento.current;
  }

  function editar(produto: Produto) {
    setEditando(produto);
    setFormulario({
      description: produto.description,
      internal_code: produto.internal_code ?? "",
      promotion_code: produto.promotion_code ?? "",
      ean: produto.ean ?? "",
      additional_eans: (produto.additional_eans ?? []).join(";"),
      unit: produto.unit ?? "",
      category: produto.category ?? "",
      unit_price: produto.unit_price != null ? String(produto.unit_price) : "",
      cost: produto.cost != null ? String(produto.cost) : "",
      image_url: produto.image_url ?? "",
    });
    setDialogoAberto(true);
  }

  function novoProduto() {
    setEditando(null);
    setFormulario(FORMULARIO_VAZIO);
    setDialogoAberto(true);
  }

  return {
    campoArquivo,
    busca,
    buscaAplicada,
    setBusca,
    categoria,
    setCategoria,
    filtroImagem,
    setFiltroImagem,
    selecionadas,
    setSelecionadas,
    pagina,
    setPagina,
    editando,
    formulario,
    setFormulario,
    dialogoAberto,
    setDialogoAberto,
    importando,
    progressoImportacao,
    pararImportacao,
    pararImportacaoEAguardar,
    relatorioImportacao,
    fecharRelatorioImportacao: () => setRelatorioImportacao(null),
    carregandoCategorias: categorias.isLoading,
    erroCategorias: categorias.isError,
    tentarCategoriasNovamente: () => void categorias.refetch(),
    carregandoProdutos: produtos.isLoading,
    erroProdutos: produtos.isError,
    tentarProdutosNovamente: () => void produtos.refetch(),
    atualizandoProdutos: produtos.isFetching && !produtos.isLoading,
    categorias: categorias.data ?? [],
    produtos: produtos.data?.linhas ?? [],
    total: produtos.data?.total ?? 0,
    paginas: totalPaginas,
    salvar,
    excluir,
    importar,
    editar,
    novoProduto,
    excluirSelecionadas,
  };
}
