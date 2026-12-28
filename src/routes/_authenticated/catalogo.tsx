import { useEffect, useRef, useState } from "react";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import {
  CheckSquare,
  ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { AvisoErro } from "@/components/AvisoErro";
import { ImagensPendentes } from "@/components/ImagensPendentes";
import { ProgressoDoLote, RelatorioImportacao } from "@/components/RelatorioImportacao";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Produto } from "@/modules/catalogo/catalogo";
import {
  SEM_CATEGORIA,
  TODAS,
  useCatalogo,
  useConflitosCatalogo,
  type ConflitoCatalogo,
} from "@/modules/catalogo/use-catalogo";
import { useImagensPendentes } from "@/modules/imagens/use-imagens-pendentes";
import { LoadingState } from "@/components/LoadingState";
import { confirmar } from "@/components/confirmar";

export const Route = createFileRoute("/_authenticated/catalogo")({
  head: () => ({
    meta: [
      { title: "Catálogo de produtos — Nódus" },
      {
        name: "description",
        content:
          "Cadastre, importe e organize os produtos usados no cruzamento automático das ofertas.",
      },
      { property: "og:title", content: "Catálogo de produtos — Nódus" },
      {
        property: "og:description",
        content: "Importe CSV/Excel e mantenha códigos, preços, custos e imagens dos produtos.",
      },
    ],
  }),
  component: PaginaCatalogo,
});

/** Tentativa trocada por outra mais nova: nunca responde, então não navega nem desfaz nada. */
const TENTATIVA_SUPERADA = new Promise<never>(() => undefined);

/**
 * Sair do Catálogo cancela o que está rodando, então pergunta antes e só navega
 * depois que os produtos em busca voltaram para a fila e o arquivo atual terminou.
 */
function useSaidaProtegida(
  trabalhos: Array<{ rodando: boolean; descricao: string; pararEAguardar: () => Promise<void> }>,
) {
  const emAndamento = trabalhos.filter((trabalho) => trabalho.rodando);
  const pergunta = useRef<Promise<boolean> | null>(null);
  const ultimaTentativa = useRef(0);
  useEffect(
    () => () => {
      // Tela já fechada (ex.: sessão expirada): uma resposta atrasada não navega.
      ultimaTentativa.current++;
    },
    [],
  );

  async function perguntarEParar() {
    const confirmou = await confirmar({
      titulo: "Sair do Catálogo?",
      descricao: emAndamento.map((trabalho) => trabalho.descricao).join(" "),
      confirmar: "Parar e sair",
    });
    if (!confirmou) return false;
    const aviso = toast.loading("Encerrando com segurança antes de sair...");
    try {
      await Promise.all(trabalhos.map((trabalho) => trabalho.pararEAguardar()));
    } finally {
      toast.dismiss(aviso);
    }
    return true;
  }

  useBlocker({
    enableBeforeUnload: emAndamento.length > 0,
    shouldBlockFn: async ({ current, next }) => {
      if (next.pathname === current.pathname) return false;
      const tentativa = ++ultimaTentativa.current;
      // Sair da conta e sessão expirada nunca esperam. Uma pergunta já aberta
      // vale também para as tentativas seguintes, mesmo que o trabalho termine.
      if (next.pathname === "/auth") return false;
      if (!emAndamento.length && !pergunta.current) return false;
      pergunta.current ??= perguntarEParar().finally(() => {
        pergunta.current = null;
      });
      const podeSair = await pergunta.current;
      if (tentativa !== ultimaTentativa.current) return TENTATIVA_SUPERADA;
      return !podeSair;
    },
  });
}

function PaginaCatalogo() {
  const catalogo = useCatalogo();
  const fila = useImagensPendentes({
    busca: catalogo.buscaAplicada,
    categoria: catalogo.categoria,
  });
  useSaidaProtegida([
    {
      rodando: fila.rodando,
      descricao:
        "A busca de imagens está em andamento: os produtos em busca voltam para a fila antes de sair.",
      pararEAguardar: fila.pararEAguardar,
    },
    {
      rodando: catalogo.importando,
      descricao:
        "A importação de arquivos está em andamento: o arquivo que está sendo gravado termina e os seguintes não são importados.",
      pararEAguardar: catalogo.pararImportacaoEAguardar,
    },
  ]);
  const [produtoVisualizado, setProdutoVisualizado] = useState<Produto | null>(null);
  const [aba, setAba] = useState<"catalogo" | "conflitos">("catalogo");
  const conflitos = useConflitosCatalogo(aba === "conflitos");

  return (
    <AppShell
      title="Catálogo de produtos"
      subtitle="Base usada no cruzamento automático das ofertas."
    >
      <div className="catalog-segmented mt-4 w-fit" aria-label="Seção do catálogo">
        <button type="button" data-active={aba === "catalogo"} onClick={() => setAba("catalogo")}>
          Produtos
        </button>
        <button type="button" data-active={aba === "conflitos"} onClick={() => setAba("conflitos")}>
          Conflitos {conflitos.data?.length ? `(${conflitos.data.length})` : ""}
        </button>
      </div>
      <ImagensPendentes
        fila={fila}
        oculto={aba !== "catalogo"}
        busca={catalogo.buscaAplicada}
        categoria={catalogo.categoria}
        buscaPendente={catalogo.busca !== catalogo.buscaAplicada}
      />
      {aba === "catalogo" ? (
        <>
          <BarraCatalogo {...catalogo} />
          <TabelaCatalogo {...catalogo} onVisualizar={setProdutoVisualizado} />
          <Paginacao {...catalogo} />
        </>
      ) : conflitos.isError ? (
        <div className="surface mt-4 p-4">
          <AvisoErro
            mensagem="Não foi possível carregar os conflitos."
            tentarNovamente={() => void conflitos.refetch()}
          />
        </div>
      ) : (
        <TabelaConflitos
          conflitos={conflitos.data ?? []}
          carregando={conflitos.isLoading}
          onVisualizar={setProdutoVisualizado}
        />
      )}
      <DialogProduto {...catalogo} />
      <DialogVisualizacao
        produto={produtoVisualizado}
        onClose={() => setProdutoVisualizado(null)}
      />
    </AppShell>
  );
}

function TabelaConflitos({
  conflitos,
  carregando,
  onVisualizar,
}: {
  conflitos: ConflitoCatalogo[];
  carregando: boolean;
  onVisualizar: (produto: Produto) => void;
}) {
  if (carregando)
    return <LoadingState className="surface mt-4 min-h-64" title="Procurando conflitos" />;
  return (
    <div className="catalog-conflicts surface mt-4 overflow-x-auto">
      <div className="border-b p-4">
        <h2 className="font-semibold">Cadastros com a mesma descrição</h2>
        <p className="text-sm text-muted-foreground">
          Estes itens possuem preço, custo, estoque, unidade ou código interno diferentes.
        </p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Descrição</TableHead>
            <TableHead>Arquivo</TableHead>
            <TableHead>Cadastros encontrados</TableHead>
            <TableHead>Códigos</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!conflitos.length ? (
            <TableRow>
              <TableCell colSpan={4} className="h-24 text-center">
                Nenhum conflito encontrado.
              </TableCell>
            </TableRow>
          ) : (
            conflitos.map((grupo) => (
              <TableRow key={grupo.chave}>
                <TableCell className="font-medium">{grupo.description}</TableCell>
                <TableCell>{grupo.category || "Sem categoria"}</TableCell>
                <TableCell>{grupo.produtos.length}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    {grupo.produtos.map((produto) => (
                      <Button
                        key={produto.id}
                        variant="outline"
                        size="sm"
                        onClick={() => onVisualizar(produto)}
                      >
                        {produto.ean || produto.internal_code || "Sem código"}
                      </Button>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function BarraCatalogo({
  busca,
  setBusca,
  categoria,
  setCategoria,
  filtroImagem,
  setFiltroImagem,
  categorias,
  erroCategorias,
  tentarCategoriasNovamente,
  campoArquivo,
  importar,
  importando,
  progressoImportacao,
  pararImportacao,
  relatorioImportacao,
  fecharRelatorioImportacao,
  novoProduto,
  selecionadas,
  setSelecionadas,
  excluirSelecionadas,
}: ReturnType<typeof useCatalogo>) {
  const [arquivosAbertos, setArquivosAbertos] = useState(false);
  // Fora do modo de exclusão, clicar num arquivo filtra a tabela e a busca de
  // imagens. No modo de exclusão, o clique só marca/desmarca: filtrar e
  // excluir nunca dividem o mesmo clique.
  const [modoExclusao, setModoExclusao] = useState(false);
  const rotulo = (item: string) => (item === SEM_CATEGORIA ? "Sem categoria" : item);

  function sairDoModoExclusao() {
    setModoExclusao(false);
    setSelecionadas([]);
  }

  const listaArquivos = (fecharAoFiltrar: boolean) => (
    <>
      {erroCategorias ? (
        <AvisoErro
          mensagem="Não foi possível carregar os arquivos importados."
          tentarNovamente={tentarCategoriasNovamente}
        />
      ) : null}
      <div
        className="catalog-files-list flex flex-wrap gap-x-5 gap-y-2"
        data-modo={modoExclusao ? "exclusao" : "filtro"}
        role={modoExclusao ? "group" : "radiogroup"}
        aria-label={modoExclusao ? "Arquivos para excluir" : "Filtrar por arquivo importado"}
      >
        {!categorias.length ? (
          erroCategorias ? null : (
            <span className="text-sm text-muted-foreground">Nenhum arquivo importado ainda.</span>
          )
        ) : modoExclusao ? (
          categorias.map((item) => (
            <label key={item} className="catalog-file-chip catalog-file-chip--excluir">
              <input
                type="checkbox"
                checked={selecionadas.includes(item)}
                onChange={(e) =>
                  setSelecionadas((atual) =>
                    e.target.checked ? [...atual, item] : atual.filter((valor) => valor !== item),
                  )
                }
              />
              <span>{rotulo(item)}</span>
            </label>
          ))
        ) : (
          [TODAS, ...categorias].map((item) => {
            const ativo = categoria === item;
            return (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={ativo}
                className="catalog-file-chip catalog-file-chip--filtro"
                data-active={ativo}
                onClick={() => {
                  // Clicar no arquivo ativo volta para todos.
                  setCategoria(ativo && item !== TODAS ? TODAS : item);
                  if (fecharAoFiltrar) setArquivosAbertos(false);
                }}
              >
                {item === TODAS ? "Todos" : rotulo(item)}
              </button>
            );
          })
        )}
      </div>

      <div className="catalog-files-actions mt-3 flex flex-wrap items-center gap-2">
        {modoExclusao ? (
          <>
            <span className="text-sm text-muted-foreground">
              Marque os arquivos que deseja excluir.
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={!categorias.length}
              onClick={() =>
                setSelecionadas(selecionadas.length === categorias.length ? [] : categorias)
              }
            >
              {selecionadas.length === categorias.length && categorias.length
                ? "Limpar seleção"
                : "Selecionar tudo"}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={!selecionadas.length}
              onClick={async () => {
                if (await excluirSelecionadas()) setModoExclusao(false);
              }}
            >
              <Trash2 className="size-4" /> Excluir selecionados ({selecionadas.length})
            </Button>
            <Button variant="ghost" size="sm" onClick={sairDoModoExclusao}>
              Cancelar
            </Button>
          </>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={!categorias.length}
            onClick={() => setModoExclusao(true)}
          >
            <Trash2 className="size-4" /> Excluir arquivos…
          </Button>
        )}
      </div>
    </>
  );

  return (
    <div className="catalog-toolbar surface mt-4 space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Descrição, EAN, cód. interno ou promoção"
            value={busca}
            maxLength={120}
            aria-label="Buscar produtos"
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        <div className="catalog-segmented" aria-label="Filtrar por imagem">
          {(["todos", "com", "sem"] as const).map((valor) => (
            <button
              key={valor}
              type="button"
              data-active={filtroImagem === valor}
              onClick={() => setFiltroImagem(valor)}
            >
              {valor === "todos" ? "Todos" : valor === "com" ? "Com imagem" : "Sem imagem"}
            </button>
          ))}
        </div>

        <input
          ref={campoArquivo}
          type="file"
          accept=".csv,.xlsx,.xls"
          multiple
          hidden
          onChange={(e) => void importar(e.target.files)}
        />

        <Button
          variant="outline"
          disabled={importando}
          onClick={() => campoArquivo.current?.click()}
        >
          {importando ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          Importar CSV/Excel
        </Button>
        <RelatorioImportacao relatorio={relatorioImportacao} fechar={fecharRelatorioImportacao} />

        <Button onClick={novoProduto}>
          <Plus className="size-4" /> Novo produto
        </Button>
        <ProgressoDoLote progresso={progressoImportacao} parar={pararImportacao} />
      </div>

      <Button
        type="button"
        variant="outline"
        className="catalog-files-mobile-trigger"
        onClick={() => setArquivosAbertos(true)}
      >
        <CheckSquare className="size-4" />
        Arquivos importados
        <span className="ml-auto text-muted-foreground">
          {categoria !== TODAS
            ? rotulo(categoria)
            : erroCategorias && !categorias.length
              ? "—"
              : categorias.length}
        </span>
      </Button>

      <Dialog open={arquivosAbertos} onOpenChange={setArquivosAbertos}>
        <DialogContent className="catalog-files-dialog">
          <DialogHeader>
            <DialogTitle>Arquivos importados</DialogTitle>
            <DialogDescription>
              Toque num arquivo para filtrar o catálogo e a busca de imagens.
            </DialogDescription>
          </DialogHeader>
          {listaArquivos(true)}
        </DialogContent>
      </Dialog>

      <div className="catalog-files-desktop border-t pt-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-medium">
          <CheckSquare className="size-4" /> Arquivos importados
          <span className="font-normal text-muted-foreground">
            {modoExclusao ? "· modo de exclusão" : "· clique para filtrar"}
          </span>
        </div>
        {listaArquivos(false)}
      </div>
    </div>
  );
}

function TabelaCatalogo({
  produtos,
  carregandoProdutos,
  atualizandoProdutos,
  erroProdutos,
  tentarProdutosNovamente,
  buscaAplicada,
  categoria,
  filtroImagem,
  editar,
  excluir,
  onVisualizar,
}: ReturnType<typeof useCatalogo> & { onVisualizar: (produto: Produto) => void }) {
  const comFiltros =
    Boolean(buscaAplicada.trim()) || categoria !== TODAS || filtroImagem !== "todos";
  return (
    <div className="catalog-table surface relative mt-4 overflow-x-auto">
      {carregandoProdutos ? (
        <LoadingState
          className="min-h-64"
          title="Carregando produtos"
          description="Consultando o catálogo e os códigos cadastrados."
        />
      ) : null}
      {atualizandoProdutos ? (
        <LoadingState className="catalog-table-loading" compact title="Atualizando resultados" />
      ) : null}
      {!carregandoProdutos ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Imagem</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead>EAN</TableHead>
              <TableHead>Cód. interno</TableHead>
              <TableHead>Un.</TableHead>
              <TableHead>Preço</TableHead>
              <TableHead>Custo</TableHead>
              <TableHead>Estoque</TableHead>
              <TableHead>Arquivo</TableHead>
              <TableHead>Ações</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {erroProdutos ? (
              <TableRow className="catalog-table__aviso">
                <TableCell colSpan={COLUNAS_TABELA} className="h-32 text-center" role="alert">
                  <p className="font-medium">Não foi possível carregar os produtos.</p>
                  <Button
                    className="mt-3"
                    variant="outline"
                    size="sm"
                    onClick={tentarProdutosNovamente}
                  >
                    Tentar novamente
                  </Button>
                </TableCell>
              </TableRow>
            ) : !produtos.length ? (
              <TableRow className="catalog-table__aviso">
                <TableCell colSpan={COLUNAS_TABELA} className="h-32 text-center">
                  <p className="font-medium">Nenhum produto encontrado.</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {comFiltros
                      ? "Revise a busca, o arquivo ou o filtro de imagem."
                      : "Importe um arquivo CSV/Excel ou cadastre um produto."}
                  </p>
                </TableCell>
              </TableRow>
            ) : null}
            {!erroProdutos &&
              produtos.map((produto) => (
                <TableRow
                  key={produto.id}
                  className="cursor-pointer hover:bg-muted/60"
                  tabIndex={0}
                  aria-label={`Ver detalhes de ${produto.description}`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button,input,a")) return;
                    onVisualizar(produto);
                  }}
                  onKeyDown={(e) => {
                    // Só a própria linha: Enter/Espaço num botão de ação não abre os detalhes.
                    if (e.target !== e.currentTarget) return;
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    onVisualizar(produto);
                  }}
                >
                  <TableCell>
                    {produto.image_url ? (
                      <img
                        src={produto.image_url}
                        alt={produto.description}
                        loading="lazy"
                        className="size-12 rounded-md bg-white object-contain"
                      />
                    ) : (
                      <span className="catalog-image-placeholder flex size-12 items-center justify-center">
                        <ImageIcon className="size-4 text-muted-foreground" />
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-medium">{produto.description}</TableCell>
                  <TableCell>
                    {[produto.ean, ...(produto.additional_eans ?? [])].filter(Boolean).join("; ") ||
                      "—"}
                  </TableCell>
                  <TableCell>{produto.internal_code || "—"}</TableCell>
                  <TableCell>{produto.unit || "—"}</TableCell>
                  <TableCell className="catalog-number">
                    {formatarMoeda(produto.unit_price)}
                  </TableCell>
                  <TableCell className="catalog-number">{formatarMoeda(produto.cost)}</TableCell>
                  <TableCell>
                    {produto.stock_quantity == null ? (
                      <span className="text-muted-foreground" title="Estoque não informado">
                        —
                      </span>
                    ) : (
                      produto.stock_quantity
                    )}
                  </TableCell>
                  <TableCell>
                    <span
                      className="catalog-category-chip"
                      title={produto.category || "Sem categoria"}
                    >
                      {produto.category || "Sem categoria"}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Editar ${produto.description}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          editar(produto);
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Excluir ${produto.description}`}
                        disabled={excluir.isPending && excluir.variables === produto.id}
                        onClick={async (e) => {
                          e.stopPropagation();
                          const confirmou = await confirmar({
                            titulo: "Excluir produto?",
                            descricao: produto.description,
                            confirmar: "Excluir",
                            destrutiva: true,
                          });
                          if (confirmou) excluir.mutate(produto.id);
                        }}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      ) : null}
    </div>
  );
}

/** Colunas da tabela de produtos (usado nas linhas de aviso). */
const COLUNAS_TABELA = 10;

function Paginacao({ total, pagina, paginas, setPagina }: ReturnType<typeof useCatalogo>) {
  return (
    <div className="catalog-pagination mt-4 flex items-center justify-between text-sm">
      <span>{total} produto(s)</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
          Anterior
        </Button>
        <span>
          Página {pagina + 1} de {paginas}
        </span>
        <Button
          variant="outline"
          disabled={pagina + 1 >= paginas}
          onClick={() => setPagina((p) => p + 1)}
        >
          Próxima
        </Button>
      </div>
    </div>
  );
}

function formatarMoeda(valor: number | null) {
  if (valor == null || valor === 0) return <span className="catalog-empty-value">—</span>;
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function DialogProduto({
  dialogoAberto,
  setDialogoAberto,
  editando,
  formulario,
  setFormulario,
  salvar,
}: ReturnType<typeof useCatalogo>) {
  // Descrição, EANs adicionais e URL ocupam a linha inteira; o resto vai em
  // pares (código/EAN, unidade/categoria, preço/custo).
  const campos = [
    ["description", "Descrição", true],
    ["internal_code", "Código interno", false],
    ["ean", "EAN", false],
    ["additional_eans", "EANs adicionais (separados por ;)", true],
    ["unit", "Unidade", false],
    ["category", "Categoria", false],
    ["unit_price", "Preço", false],
    ["cost", "Custo", false],
    ["image_url", "URL da imagem", true],
  ] as const;

  return (
    <Dialog
      open={dialogoAberto}
      onOpenChange={(aberto) => {
        // Fechar durante a gravação esconderia uma falha e perderia o texto digitado.
        if (!salvar.isPending) setDialogoAberto(aberto);
      }}
    >
      <DialogContent className="of-product-dialog">
        <DialogHeader>
          <DialogTitle>{editando ? "Editar produto" : "Novo produto"}</DialogTitle>
        </DialogHeader>

        <div className="of-product-form">
          {campos.map(([campo, rotulo, linhaInteira]) => (
            <div
              key={campo}
              className="of-product-field"
              data-linha-inteira={linhaInteira || undefined}
            >
              <Label htmlFor={`produto-${campo}`}>{rotulo}</Label>
              <Input
                id={`produto-${campo}`}
                className="of-product-input"
                value={formulario[campo]}
                onChange={(e) => setFormulario((atual) => ({ ...atual, [campo]: e.target.value }))}
              />
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            disabled={salvar.isPending}
            onClick={() => setDialogoAberto(false)}
          >
            Cancelar
          </Button>
          <Button disabled={salvar.isPending} onClick={() => salvar.mutate()}>
            {salvar.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogVisualizacao({
  produto,
  onClose,
}: {
  produto: Produto | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(produto)} onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{produto?.description}</DialogTitle>
          <DialogDescription>
            Conferência completa do produto cadastrado no catálogo.
          </DialogDescription>
        </DialogHeader>

        {produto ? (
          <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
            <div className="flex min-h-44 items-center justify-center rounded-xl bg-muted p-3">
              {produto.image_url ? (
                <img
                  src={produto.image_url}
                  alt={produto.description}
                  className="max-h-52 w-full rounded-lg bg-white object-contain"
                />
              ) : (
                <ImageIcon className="size-10 text-muted-foreground" />
              )}
            </div>

            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <Info
                label="EANs"
                value={
                  [produto.ean, ...(produto.additional_eans ?? [])].filter(Boolean).join("; ") ||
                  "—"
                }
              />
              <Info label="Código interno" value={produto.internal_code || "—"} />
              <Info label="Unidade" value={produto.unit || "—"} />
              <Info label="Código de promoção" value={produto.promotion_code || "—"} />
              <Info label="Preço" value={formatarMoeda(produto.unit_price)} />
              <Info label="Custo" value={formatarMoeda(produto.cost)} />
              <Info
                label="Estoque"
                value={produto.stock_quantity == null ? "Não informado" : produto.stock_quantity}
              />
              <Info
                label="Arquivo atualizado em"
                value={
                  produto.stock_updated_at
                    ? new Date(produto.stock_updated_at).toLocaleString("pt-BR")
                    : "—"
                }
              />
              <Info label="Arquivo / categoria" value={produto.category || "Sem categoria"} />
              <div className="sm:col-span-2">
                <span className="text-muted-foreground">URL da imagem</span>
                <p className="break-all font-medium">{produto.image_url || "—"}</p>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground">{label}</span>
      <p className="font-medium">{value}</p>
    </div>
  );
}
