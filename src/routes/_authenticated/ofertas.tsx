import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { confirmar } from "@/components/confirmar";
import { UsarNoCatalogo } from "@/components/UsarNoCatalogo";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { separarCodigos, useOfertas } from "@/modules/ofertas/use-ofertas";
import { rotuloCarrossel } from "@/modules/ofertas/carrosseis";

import { aplicarEscolhaManual, motivosVisiveis } from "@/modules/ofertas/decisoes-manuais";
import { CampoDataHora } from "@/components/CampoDataHora";
import { erroPeriodoClube } from "@/shared/data-hora";
import type {
  ClassificacaoAgrupamento,
  ModoAgrupamento,
} from "@/modules/ofertas/agrupamento-oferta";
import type { FardoManual } from "@/modules/ofertas/fardos";
import {
  acharOferta,
  custoAcimaDoClube,
  itensComCustoAcimaDoClube,
  MOTIVO_CODIGOS_ALTERADOS,
  mudancaComRevisao,
  nomeExibido,
  semPrecoClube,
  TAMANHO_MAXIMO_NOME,
  type Oferta,
} from "@/modules/ofertas/processar-ofertas";
import {
  correspondeFiltro,
  opcoesFiltro,
  precisaRevisao,
  type FiltroPendencia,
} from "@/modules/ofertas/pendencias";
import { motivosLeitura, textoResumoLeitura } from "@/modules/ofertas/verificar-leitura";
import { LoadingState } from "@/components/LoadingState";
import { clubeSemDesconto, formatarPreco } from "@/modules/ofertas/precos";
import {
  resumirProdutosEncontrados,
  variedadesDasDescricoes,
} from "@/modules/ofertas/variantes-vinculadas";
import { useDescricoesDoCatalogo } from "@/modules/ofertas/use-descricoes-catalogo";
import { useSugestoesDoNomeEditado } from "@/modules/ofertas/use-sugestoes-nome-editado";
import {
  ATRIBUTO_CAMPO_TITULO,
  TituloEditavelOferta,
} from "@/components/ofertas/TituloEditavelOferta";

export const Route = createFileRoute("/_authenticated/ofertas")({
  head: () => ({
    meta: [
      { title: "Automação de ofertas — Nódus" },
      { name: "description", content: "Envie a planilha da semana e gere o arquivo do clube." },
    ],
  }),
  component: PaginaOfertas,
});

/** Só baixado quando uma planilha tem layout não reconhecido. */
const MapeamentoColunasDialog = lazy(() => import("@/components/MapeamentoColunasDialog"));

function PaginaOfertas() {
  const { user } = Route.useRouteContext();
  return <OfertasDoUsuario key={user.id} usuarioId={user.id} />;
}

function OfertasDoUsuario({ usuarioId }: { usuarioId: string }) {
  const oferta = useOfertas(usuarioId);
  const [confirmarRecuperacao, setConfirmarRecuperacao] = useState(false);
  const [filtroPendencia, setFiltroPendencia] = useState<FiltroPendencia>("todas");
  return (
    <AppShell
      ajustarAJanela
      title="Automação de ofertas"
      subtitle="Envie a planilha da semana, confira o cruzamento com o catálogo e baixe o arquivo aceito pelo Clube."
    >
      <BarraAcao {...oferta} />
      {oferta.temEntradaLegada && !oferta.processando && (
        <Button className="mt-4" variant="outline" onClick={() => setConfirmarRecuperacao(true)}>
          Recuperar entrada da versão anterior
        </Button>
      )}
      <Dialog open={confirmarRecuperacao} onOpenChange={setConfirmarRecuperacao}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Recuperar ofertas antigas?</DialogTitle>
            <DialogDescription>
              Existe um rascunho antigo neste navegador sem identificação da conta. Confirme somente
              se ele pertence a você. Os produtos, preços e limites serão recuperados; códigos e
              imagens serão conferidos novamente no seu catálogo. O original será preservado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarRecuperacao(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                setConfirmarRecuperacao(false);
                void oferta.recuperarEntradaLegada();
              }}
            >
              O rascunho é meu, recuperar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {oferta.conflitoRascunho ? (
        <AvisoConflitoRascunho
          apagadoNaConta={!oferta.conflitoRascunho.conta}
          usarConta={oferta.usarRascunhoDaConta}
          manterTela={oferta.manterRascunhoDaTela}
        />
      ) : null}
      {oferta.processando ? (
        <LoadingState
          className="surface mt-4"
          title="Processando a planilha"
          description="Lendo os produtos e procurando os códigos no catálogo."
        />
      ) : null}
      {!oferta.processando && oferta.ofertas.length ? (
        <>
          <ResumoDaLeitura
            resumo={oferta.resumoLeitura}
            fechar={oferta.fecharResumoLeitura}
            setFiltro={setFiltroPendencia}
          />
          <PainelPendencias
            ofertas={oferta.ofertas}
            notaMinima={oferta.notaMinima}
            filtro={filtroPendencia}
            setFiltro={setFiltroPendencia}
          />
          <TabelaOfertas {...oferta} filtroPendencia={filtroPendencia} />
        </>
      ) : !oferta.processando ? (
        <EmptyState />
      ) : null}
      <DialogExportacao {...oferta} />
      <DialogVisualizacao {...oferta} />
      {oferta.pedidoMapeamento ? (
        <Suspense fallback={null}>
          <MapeamentoColunasDialog
            key={oferta.pedidoMapeamento.nomeArquivo}
            pedido={oferta.pedidoMapeamento}
            responder={oferta.responderMapeamento}
          />
        </Suspense>
      ) : null}
    </AppShell>
  );
}

/**
 * O rascunho mudou neste navegador e também em outro computador. Nada é
 * sobrescrito até a pessoa escolher (decisão do emanuel, 14/12/2026).
 */
function AvisoConflitoRascunho({
  apagadoNaConta,
  usarConta,
  manterTela,
}: {
  apagadoNaConta: boolean;
  usarConta: () => void;
  manterTela: () => void;
}) {
  return (
    <div
      role="alert"
      className="surface mt-4 flex flex-wrap items-center gap-3 border border-warn p-4 text-sm"
    >
      <p className="min-w-0 flex-1">
        <strong className="block">O rascunho também mudou em outro computador.</strong>
        {apagadoNaConta
          ? "Lá a planilha foi excluída; aqui há alterações que ainda não foram salvas na conta."
          : "As duas versões têm alterações. Escolha qual fica: a outra será descartada."}
      </p>
      <Button type="button" variant="outline" onClick={usarConta}>
        {apagadoNaConta ? "Excluir aqui também" : "Usar a versão da conta"}
      </Button>
      <Button type="button" onClick={manterTela}>
        Manter a desta tela
      </Button>
    </div>
  );
}

/** Selo "Verificar leitura" com o motivo; "Revisado manualmente" tira o selo. */
function AvisoLeitura({ item }: { item: Oferta }) {
  if (item.revisadoManualmente) return null;
  const motivos = motivosLeitura(item);
  if (!motivos.length) return null;
  return (
    <span className="mt-1 block text-[11px] font-normal" title={motivos.join(" ")}>
      <span className="rounded-full bg-warn px-2 py-0.5 font-medium text-warn-foreground">
        Verificar leitura
      </span>{" "}
      <span className="text-warn-foreground">{motivos[0]}</span>
    </span>
  );
}

function moeda(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * Resumo da última importação: linhas lidas, títulos de seção ignorados,
 * preços ilegíveis e leituras para conferir, com atalhos para os filtros.
 * Só aparece quando há algo para conferir.
 */
function ResumoDaLeitura({
  resumo,
  fechar,
  setFiltro,
}: {
  resumo: ReturnType<typeof useOfertas>["resumoLeitura"];
  fechar: () => void;
  setFiltro: (filtro: FiltroPendencia) => void;
}) {
  if (!resumo || !(resumo.secoes.length || resumo.precosIlegiveis || resumo.duvidosas)) return null;
  return (
    <div
      className="mt-4 rounded-lg border border-warn bg-warn/30 px-3 py-2 text-sm"
      role="status"
      data-testid="resumo-leitura"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Leitura da planilha:</span>
        <span>{textoResumoLeitura(resumo)}.</span>
        {resumo.precosIlegiveis ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setFiltro("sem_preco_clube")}
          >
            Ver sem preço clube
          </Button>
        ) : null}
        {resumo.duvidosas ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setFiltro("verificar_leitura")}
          >
            Ver leituras para verificar
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={fechar}>
          Fechar
        </Button>
      </div>
      {resumo.secoes.length ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Títulos de seção ignorados (não viraram oferta): {resumo.secoes.join(", ")}
        </p>
      ) : null}
    </div>
  );
}

function PainelPendencias({
  ofertas,
  notaMinima,
  filtro,
  setFiltro,
}: {
  ofertas: ReturnType<typeof useOfertas>["ofertas"];
  notaMinima: number;
  filtro: FiltroPendencia;
  setFiltro: (filtro: FiltroPendencia) => void;
}) {
  const opcoes = opcoesFiltro(ofertas, notaMinima, filtro);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm font-medium">Revisar:</span>
      {opcoes.map(({ valor, rotulo, total }) => (
        <Button
          key={valor}
          type="button"
          size="sm"
          aria-pressed={filtro === valor}
          variant={filtro === valor ? "default" : "outline"}
          onClick={() => setFiltro(valor)}
        >
          {rotulo} ({total})
        </Button>
      ))}
    </div>
  );
}

function BarraAcao({
  campoArquivo,
  processando,
  ofertas,
  nomeArquivo,
  precisamRevisao,
  limparOfertas,
  setModalAberto,
  processar,
}: ReturnType<typeof useOfertas>) {
  return (
    <>
      <div className="offers-action-bar surface flex flex-wrap items-center gap-3 p-5">
        <input
          ref={campoArquivo}
          type="file"
          accept=".csv,.xlsx,.xls"
          hidden
          onChange={(e) => {
            const arquivo = e.target.files?.[0];
            if (arquivo) void processar(arquivo);
          }}
        />
        <Button
          className="offers-action-upload"
          disabled={processando}
          onClick={() => campoArquivo.current?.click()}
        >
          {processando ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Upload className="size-4" />
          )}{" "}
          Enviar planilha da semana
        </Button>
        <Button
          variant="outline"
          disabled={!ofertas.length}
          className="offers-action-delete ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={async () => {
            const confirmou = await confirmar({
              titulo: "Excluir a planilha carregada?",
              descricao: "Todas as ofertas desta planilha saem da tela e do rascunho salvo.",
              confirmar: "Excluir planilha",
              destrutiva: true,
            });
            if (confirmou) limparOfertas();
          }}
        >
          <Trash2 className="size-4" /> Excluir planilha
        </Button>
        <Button
          variant="outline"
          className="offers-action-download"
          disabled={!ofertas.length || processando}
          onClick={() => setModalAberto(true)}
        >
          <Download className="size-4" /> Baixar arquivo do Clube
        </Button>
      </div>
      {ofertas.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded-full bg-secondary px-3 py-1 font-medium">{nomeArquivo}</span>
          <span className="rounded-full bg-secondary px-3 py-1">{ofertas.length} itens</span>
          {precisamRevisao ? (
            <span className="flex items-center gap-2 rounded-full bg-warn px-3 py-1 font-medium text-warn-foreground">
              <AlertTriangle className="size-3.5" /> {precisamRevisao} precisam de revisão
            </span>
          ) : (
            <span className="rounded-full bg-accent px-3 py-1 text-accent-foreground">
              Tudo pronto para exportar
            </span>
          )}
          <span className="text-xs text-muted-foreground">
            Clique para visualizar e use a seta para conferir os códigos compatíveis.
          </span>
        </div>
      )}
    </>
  );
}

const ROTULOS_AGRUPAMENTO: Record<ClassificacaoAgrupamento, string> = {
  single: "Único",
  grouped: "Agrupado",
  split: "Separado",
  review: "Revisar separação",
};

function ControleAgrupamento({
  item,
  alterarAgrupamento,
}: {
  item: ReturnType<typeof useOfertas>["ofertas"][number];
  alterarAgrupamento: ReturnType<typeof useOfertas>["alterarAgrupamento"];
}) {
  const classificacao = item.agrupamentoDetectado ?? "single";
  return (
    <div className="mt-1 flex items-center gap-1.5">
      <select
        aria-label="Agrupamento"
        title={item.motivoAgrupamento}
        value={item.modoAgrupamento ?? "auto"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => void alterarAgrupamento(item, e.target.value as ModoAgrupamento)}
        className="h-6 max-w-28 rounded border border-input bg-background px-1 text-[11px] font-normal outline-none"
      >
        <option value="auto">Automático</option>
        <option value="grouped">Manter agrupado</option>
        <option value="split">Separar produtos</option>
      </select>
      <span
        className={`text-[11px] font-normal ${classificacao === "review" ? "ofertas-tabela__motivo" : "text-muted-foreground"}`}
      >
        {ROTULOS_AGRUPAMENTO[classificacao]}
      </span>
    </div>
  );
}

const OPCOES_FARDO: Array<[string, string]> = [
  ["auto", "Fardo: automático"],
  ["fechado", "Fardo fechado (1 und)"],
  ["avulso:6", "Fardo aberto: 6 und"],
  ["avulso:8", "Fardo aberto: 8 und"],
  ["avulso:12", "Fardo aberto: 12 und"],
  ["avulso:24", "Fardo aberto: 24 und"],
];

function valorDoFardo(escolha: FardoManual | undefined): string {
  if (!escolha) return "auto";
  if (escolha.modo === "fechado") return "fechado";
  return `avulso:${escolha.unidades ?? 12}`;
}

function escolhaDoFardo(valor: string): FardoManual | null {
  if (valor === "fechado") return { modo: "fechado" };
  if (valor.startsWith("avulso:")) return { modo: "avulso", unidades: Number(valor.slice(7)) };
  return null;
}

/**
 * Escolha manual do fardo de uma bebida. Aparece só quando as regras de fardo
 * se aplicam e vence a leitura automática (ex.: cerveja 350ml em fardo de 24).
 */
function ControleFardo({
  item,
  alterarFardo,
}: {
  item: ReturnType<typeof useOfertas>["ofertas"][number];
  alterarFardo: ReturnType<typeof useOfertas>["alterarFardo"];
}) {
  if (!item.fardo && !item.fardoManual) return null;
  const automatico = item.fardo
    ? item.fardo.tipo === "fechado"
      ? "fechado (1 und)"
      : `aberto: ${item.fardo.unidadesPorFardo} und`
    : "";
  return (
    <select
      aria-label="Fardo"
      title={item.fardoManual ? "Escolha manual" : `Leitura automática: ${automatico}`}
      value={valorDoFardo(item.fardoManual)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => void alterarFardo(item, escolhaDoFardo(e.target.value))}
      className="mt-1 h-6 max-w-40 rounded border border-input bg-background px-1 text-[11px] font-normal outline-none"
    >
      {OPCOES_FARDO.map(([valor, rotulo]) => (
        <option key={valor} value={valor}>
          {valor === "auto" && automatico && !item.fardoManual
            ? `${rotulo} (${automatico})`
            : rotulo}
        </option>
      ))}
    </select>
  );
}

function TabelaOfertas({
  ofertas,
  notaMinima,
  alterar,
  alterarAgrupamento,
  alterarFardo,
  renomear,
  remover,
  setModalVisualizacao,
  setSelecaoExpandida,
  filtroPendencia,
}: ReturnType<typeof useOfertas> & { filtroPendencia: FiltroPendencia }) {
  const cliquePendente = useRef<number | null>(null);
  const [pagina, setPagina] = useState(1);
  const tabelaRef = useRef<HTMLDivElement>(null);
  /** Troca de página e volta a tabela para o topo, para a lista nova começar visível. */
  const irParaPagina = (nova: number) => {
    setPagina(nova);
    tabelaRef.current?.scrollTo({ top: 0 });
  };
  const ofertasVisiveis = ofertas.filter((item) =>
    correspondeFiltro(item, filtroPendencia, notaMinima),
  );
  const porPagina = 20;
  const totalPaginas = Math.max(1, Math.ceil(ofertasVisiveis.length / porPagina));
  const ofertasDaPagina = ofertasVisiveis.slice((pagina - 1) * porPagina, pagina * porPagina);

  useEffect(() => {
    setPagina(1);
  }, [filtroPendencia]);

  useEffect(() => {
    if (pagina > totalPaginas) setPagina(totalPaginas);
  }, [pagina, totalPaginas]);

  return (
    <>
      {/* A rolagem (vertical e horizontal) fica toda neste contêiner, para o cabeçalho
          grudar no topo e acompanhar as colunas. */}
      <div
        ref={tabelaRef}
        className="offers-table-wrap surface mt-4"
        onScroll={(e) => {
          const rolou = String(e.currentTarget.scrollTop > 0);
          if (e.currentTarget.getAttribute("data-rolado") !== rolou)
            e.currentTarget.setAttribute("data-rolado", rolou);
        }}
      >
        {/* Visual e larguras em src/ofertas-tabela.css: cada coluna tem uma
            classe `ofertas-col--*`, usada no cabeçalho e nas células. */}
        <Table containerClassName="overflow-visible" className="offers-table">
          <TableHeader>
            <TableRow>
              <TableHead className="ofertas-col--imagem">Img</TableHead>
              <TableHead className="ofertas-col--nome">Nome</TableHead>
              <TableHead className="ofertas-col--produto">Produto encontrado</TableHead>
              <TableHead className="ofertas-col--preco">Preço / Clube</TableHead>
              <TableHead className="ofertas-col--limite">Limite</TableHead>
              <TableHead className="ofertas-col--tipo">Tipo de produto</TableHead>
              <TableHead className="ofertas-col--codigos">Códigos</TableHead>
              <TableHead className="ofertas-col--url">URL da imagem</TableHead>
              <TableHead className="ofertas-col--acoes">
                <span className="sr-only">Ações</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!ofertasVisiveis.length && (
              <TableRow>
                <TableCell colSpan={9}>Nenhuma oferta corresponde a este filtro.</TableCell>
              </TableRow>
            )}
            {ofertasDaPagina.map((item, posicao) => {
              return (
                <TableRow
                  key={item.id ?? `${item.nome}-${item.origemId ?? ""}-${posicao}`}
                  className={
                    semPrecoClube(item)
                      ? "offers-row--sem-preco"
                      : precisaRevisao(item, notaMinima)
                        ? "offers-row--revisar"
                        : undefined
                  }
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("input,button,select")) return;
                    if (cliquePendente.current) window.clearTimeout(cliquePendente.current);
                    cliquePendente.current = window.setTimeout(() => {
                      setSelecaoExpandida(false);
                      setModalVisualizacao(item);
                      cliquePendente.current = null;
                    }, 220);
                  }}
                >
                  <TableCell className="ofertas-col--imagem">
                    {item.imagem ? (
                      <img
                        src={item.imagem}
                        alt={item.nome}
                        loading="lazy"
                        className="ofertas-tabela__imagem"
                      />
                    ) : (
                      <span className="ofertas-tabela__sem-imagem" title="Imagem ausente">
                        <ImageIcon className="size-4" />
                        Sem imagem
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="ofertas-col--nome break-words font-medium">
                    <NomeEditavel item={item} renomear={renomear} />
                    <AvisoLeitura item={item} />
                    <ControleAgrupamento item={item} alterarAgrupamento={alterarAgrupamento} />
                    <ControleFardo item={item} alterarFardo={alterarFardo} />
                  </TableCell>
                  <TableCell className="ofertas-col--produto break-words text-muted-foreground">
                    <span className="line-clamp-2" title={resumirProdutoDaOferta(item)}>
                      {resumirProdutoDaOferta(item)}
                    </span>
                    {item.motivoRevisao && (
                      <p className="ofertas-tabela__motivo mt-1 line-clamp-1">
                        {item.motivoRevisao}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="ofertas-col--preco">
                    {/* Normal em cima, Clube embaixo: duas linhas curtas, sem alargar a coluna. */}
                    <span className="ofertas-tabela__preco-normal" title="Preço normal">
                      {formatarPreco(item.preco)}
                    </span>
                    {!semPrecoClube(item) && (
                      <span
                        className={`ofertas-tabela__preco-clube ${clubeSemDesconto(item) ? "text-destructive" : ""}`}
                        title={
                          clubeSemDesconto(item)
                            ? "Preço Clube igual ou maior que o normal: confira a planilha."
                            : "Preço Clube"
                        }
                      >
                        {formatarPreco(item.precoClube)}
                      </span>
                    )}
                    {semPrecoClube(item) ? (
                      <span className="mt-1 block text-[11px] font-medium text-destructive">
                        Sem preço clube
                      </span>
                    ) : null}
                    {custoAcimaDoClube(item) ? (
                      <span
                        className="mt-1 block text-[11px] font-medium text-destructive"
                        title="O custo cadastrado é maior que o preço Clube. Abra a oferta e confira."
                      >
                        Custo &gt; Clube
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="ofertas-col--limite">
                    {item.limite ?? (
                      <span
                        className="ofertas-tabela__sem-limite"
                        title="A planilha não traz limite: a oferta sai sem limite por cliente."
                      >
                        sem limite
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="ofertas-col--tipo">{item.unidade}</TableCell>
                  <TableCell className="ofertas-col--codigos">
                    <CodigoInput
                      value={item.codigos.join(";")}
                      onChange={(value) => {
                        const codigos = separarCodigos(value, !item.porQuilo);
                        alterar(item, {
                          codigos,
                          ...(item.porQuilo
                            ? { codigo: codigos.join(";") }
                            : { ean: codigos[0] || "", codigo: codigos.join(";") }),
                        });
                      }}
                    />
                  </TableCell>
                  <TableCell className="ofertas-col--url">
                    <CodigoInput
                      value={item.imagem}
                      maxLength={1000}
                      onChange={(imagem) => alterar(item, { imagem })}
                    />
                  </TableCell>
                  <TableCell className="ofertas-col--acoes">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remover item"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        remover(item);
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {/* Fora da área com rolagem, como no Catálogo: sempre visível abaixo da tabela. */}
      <div className="catalog-pagination offers-pagination mt-4 flex items-center justify-between text-sm">
        <span>{ofertasVisiveis.length} produto(s)</span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            disabled={pagina === 1}
            onClick={() => irParaPagina(pagina - 1)}
          >
            Anterior
          </Button>
          <span>
            Página {pagina} de {totalPaginas}
          </span>
          <Button
            variant="outline"
            disabled={pagina === totalPaginas}
            onClick={() => irParaPagina(pagina + 1)}
          >
            Próxima
          </Button>
        </div>
      </div>
    </>
  );
}

/**
 * Nome da oferta com edição na própria tabela. Enter ou sair do campo salva,
 * Esc desfaz. Nome vazio não é aceito e volta ao anterior. O selo "editado"
 * mostra o nome da planilha e permite restaurá-lo.
 */
function NomeEditavel({
  item,
  renomear,
}: {
  item: Oferta;
  renomear: (alvo: Oferta, digitado: string) => boolean;
}) {
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState("");
  const nome = nomeExibido(item);
  const abrir = () => {
    setRascunho(nome);
    setEditando(true);
  };
  const salvar = () => {
    if (!editando) return;
    setEditando(false);
    if (rascunho !== nome) renomear(item, rascunho);
  };

  if (editando)
    return (
      <input
        autoFocus
        aria-label="Nome da oferta"
        value={rascunho}
        maxLength={TAMANHO_MAXIMO_NOME}
        onChange={(e) => setRascunho(e.target.value)}
        onBlur={salvar}
        onKeyDown={(e) => {
          if (e.key === "Enter") salvar();
          if (e.key === "Escape") setEditando(false);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="h-7 w-full rounded border border-input bg-background px-1.5 text-xs font-medium outline-none focus:border-primary"
      />
    );

  return (
    <div className="flex items-start gap-1">
      <span
        className="line-clamp-2"
        title={item.nomeManual ? `Nome na planilha: ${item.nome}` : nome}
      >
        {nome}
      </span>
      <button
        type="button"
        aria-label={`Editar nome de ${nome}`}
        title="Editar nome"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          abrir();
        }}
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Pencil className="size-3" />
      </button>
      {item.nomeManual ? (
        <button
          type="button"
          aria-label="Restaurar nome da planilha"
          title={`Editado. Restaurar "${item.nome}"`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            renomear(item, item.nome);
          }}
          className="flex shrink-0 items-center gap-0.5 rounded-full bg-secondary px-1.5 text-[10px] font-normal text-muted-foreground hover:text-foreground"
        >
          editado <RotateCcw className="size-2.5" />
        </button>
      ) : null}
    </div>
  );
}

function CodigoInput({
  value,
  onChange,
  maxLength,
}: {
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
}) {
  const [rascunho, setRascunho] = useState(value);

  useEffect(() => {
    setRascunho(value);
  }, [value]);

  return (
    <Input
      className="w-full min-w-0"
      value={rascunho}
      maxLength={maxLength}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setRascunho(e.target.value)}
      onBlur={() => {
        if (rascunho !== value) onChange(rascunho);
      }}
    />
  );
}

function EmptyState() {
  return (
    <div className="surface mt-4 p-10 text-center text-sm text-muted-foreground">
      Envie a planilha da semana para começar. O sistema fará o cruzamento com o catálogo salvo.
    </div>
  );
}

function DialogExportacao({
  modalAberto,
  setModalAberto,
  carrossel,
  setCarrossel,
  carrosseis,
  carrosseisSomenteLocal,
  adicionarCarrossel,
  ativarEm,
  setAtivarEm,
  inativarEm,
  setInativarEm,
  exportar,
  gerandoPlanilha,
}: ReturnType<typeof useOfertas>) {
  const [criandoCarrossel, setCriandoCarrossel] = useState(false);
  const focarCarrosselAoFechar = useRef(false);
  const rotulos = carrosseis.map(rotuloCarrossel);
  // Um carrossel do rascunho que ainda não carregou continua selecionável.
  const opcoes = carrossel && !rotulos.includes(carrossel) ? [...rotulos, carrossel] : rotulos;
  const periodo = erroPeriodoClube(ativarEm, inativarEm);
  return (
    <Dialog
      open={modalAberto}
      onOpenChange={(aberto) => {
        if (!aberto) setCriandoCarrossel(false);
        setModalAberto(aberto);
      }}
    >
      {/* overflow-visible: o calendário flutuante pode passar da borda do modal.
          Em janelas baixas só o corpo rola; o rodapé fica fixo. */}
      <DialogContent className="flex flex-col overflow-visible">
        <DialogHeader>
          <DialogTitle>Configurar arquivo do Clube</DialogTitle>
          <DialogDescription>
            Escolha o carrossel e defina o período da oferta (data DD/MM/AAAA e hora em 24 h).
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <fieldset
            disabled={gerandoPlanilha}
            aria-busy={gerandoPlanilha}
            className="min-w-0 space-y-4 py-2 disabled:opacity-70"
          >
            <div className="block text-sm font-medium">
              <label htmlFor="carrossel-clube">Carrossel</label>
              <div className="mt-1.5 flex gap-2">
                <select
                  id="carrossel-clube"
                  value={carrossel}
                  onChange={(e) => setCarrossel(e.target.value)}
                  className="flex h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none"
                >
                  <option value="">Selecione um carrossel</option>
                  {opcoes.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  aria-label="Adicionar carrossel"
                  title="Adicionar carrossel"
                  aria-haspopup="dialog"
                  onClick={() => setCriandoCarrossel(true)}
                >
                  <Plus className="size-4" />
                </Button>
              </div>
              {carrosseisSomenteLocal && (
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Carrosséis novos estão salvos só neste navegador até o banco ser atualizado.
                </span>
              )}
            </div>
            <CampoDataHora
              rotulo="Ativação automática"
              value={ativarEm}
              onChange={setAtivarEm}
              horaPadrao="00:00"
            />
            <CampoDataHora
              rotulo="Inativar em"
              value={inativarEm}
              onChange={setInativarEm}
              horaPadrao="23:59"
              erro={periodo}
            />
            <div className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
              Check-In: <strong>Não</strong> · Dias para resgate: <strong>1</strong> · App:{" "}
              <strong>Não exigir ativação</strong> · Sobrescrever lojas: <strong>Sim</strong>
            </div>
          </fieldset>
        </div>
        {gerandoPlanilha && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm"
          >
            <Loader2 className="size-4 animate-spin text-primary" />
            Gerando planilha... Conferindo códigos no catálogo e preparando o download.
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={gerandoPlanilha}
            onClick={() => setModalAberto(false)}
          >
            Cancelar
          </Button>
          <Button onClick={exportar} disabled={gerandoPlanilha} aria-busy={gerandoPlanilha}>
            {gerandoPlanilha ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Gerando planilha...
              </>
            ) : (
              <>
                <Download className="size-4" /> Gerar planilha
              </>
            )}
          </Button>
        </DialogFooter>
        {/* Diálogo próprio por cima do modal do Clube; Escape e "Cancelar"
            fecham só ele. Depois de salvar, o novo carrossel já vem escolhido. */}
        <Dialog open={criandoCarrossel} onOpenChange={setCriandoCarrossel}>
          <DialogContent
            className="max-w-sm"
            onCloseAutoFocus={(e) => {
              if (!focarCarrosselAoFechar.current) return;
              focarCarrosselAoFechar.current = false;
              e.preventDefault();
              document.getElementById("carrossel-clube")?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>Novo carrossel</DialogTitle>
              <DialogDescription>
                Informe o código numérico e o nome do carrossel do Clube.
              </DialogDescription>
            </DialogHeader>
            <FormNovoCarrossel
              adicionar={adicionarCarrossel}
              fechar={() => setCriandoCarrossel(false)}
              aoCriar={(rotulo) => {
                setCarrossel(rotulo);
                focarCarrosselAoFechar.current = true;
                setCriandoCarrossel(false);
              }}
            />
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Formulário do diálogo "Novo carrossel" (aberto pelo "+" do modal do Clube). A validação
 * (código numérico, nome, repetidos) fica em `validarNovoCarrossel`, chamada
 * por `adicionarCarrossel`; aqui só mostramos os erros e o estado de envio.
 */
function FormNovoCarrossel({
  adicionar,
  fechar,
  aoCriar,
}: {
  adicionar: ReturnType<typeof useOfertas>["adicionarCarrossel"];
  fechar: () => void;
  aoCriar: (rotulo: string) => void;
}) {
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState("");
  const [erros, setErros] = useState<{ codigo?: string; nome?: string; geral?: string }>({});
  const [salvando, setSalvando] = useState(false);
  const campoCodigo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    campoCodigo.current?.focus();
  }, []);

  async function salvar() {
    if (salvando) return;
    setSalvando(true);
    try {
      const resultado = await adicionar({ codigo, nome });
      if (!resultado.ok) {
        setErros(resultado.erros);
        return;
      }
      toast.success(
        resultado.somenteLocal
          ? `Carrossel "${resultado.rotulo}" adicionado neste navegador.`
          : `Carrossel "${resultado.rotulo}" adicionado.`,
      );
      aoCriar(resultado.rotulo);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div
      role="group"
      aria-label="Novo carrossel"
      className="font-normal"
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void salvar();
        }
      }}
    >
      <div className="flex flex-wrap items-start gap-2">
        <label className="w-28 text-xs font-medium">
          Código
          <Input
            ref={campoCodigo}
            className="mt-1 h-9 tabular-nums"
            inputMode="numeric"
            autoComplete="off"
            placeholder="Ex.: 15001"
            maxLength={12}
            value={codigo}
            aria-invalid={Boolean(erros.codigo)}
            onChange={(e) => {
              setCodigo(e.target.value);
              setErros(({ nome: erroNome }) => (erroNome ? { nome: erroNome } : {}));
            }}
          />
        </label>
        <label className="min-w-0 flex-1 text-xs font-medium">
          Nome
          <Input
            className="mt-1 h-9"
            autoComplete="off"
            placeholder="Ex.: Natal"
            maxLength={80}
            value={nome}
            aria-invalid={Boolean(erros.nome)}
            onChange={(e) => {
              setNome(e.target.value);
              setErros(({ codigo: erroCodigo }) => (erroCodigo ? { codigo: erroCodigo } : {}));
            }}
          />
        </label>
      </div>
      {(erros.codigo || erros.nome || erros.geral) && (
        <ul role="alert" className="mt-1.5 space-y-0.5 text-xs text-destructive">
          {[erros.codigo, erros.nome, erros.geral].filter(Boolean).map((erro) => (
            <li key={erro}>{erro}</li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" onClick={fechar} disabled={salvando}>
          Cancelar
        </Button>
        <Button type="button" size="sm" onClick={() => void salvar()} disabled={salvando}>
          {salvando ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          Salvar carrossel
        </Button>
      </div>
    </div>
  );
}

function DialogVisualizacao({
  modalVisualizacao,
  setModalVisualizacao,
  ofertas,
  alterar,
  renomear,
  notaMinima,
  selecaoExpandida,
  setSelecaoExpandida,
  conferirCustoDaOferta,
}: ReturnType<typeof useOfertas>) {
  // Acha a linha pelo objeto, pelo id estável ou pela linha da planilha: o
  // modal guarda uma cópia, e a lista pode ter sido recalculada em segundo plano.
  const ofertaDoModal = modalVisualizacao ? acharOferta(ofertas, modalVisualizacao) : undefined;
  const indice = ofertaDoModal ? ofertas.indexOf(ofertaDoModal) : -1;
  const decisoes = modalVisualizacao
    ? Object.entries(modalVisualizacao.decisoesPorCodigo ?? {})
    : [];
  // Produtos que o cruzamento acharia para o nome editado: aparecem como
  // compatíveis, sem marcar nada sozinho.
  const { sugestoes: sugestoesDoNome, erro: erroSugestoes } =
    useSugestoesDoNomeEditado(modalVisualizacao);
  const sugeridosPeloNome = new Set(
    sugestoesDoNome.filter((s) => s.escolhidoPeloCruzamento).map((s) => s.codigo),
  );
  const sugeridosAindaFora = sugestoesDoNome.filter(
    (s) => s.escolhidoPeloCruzamento && !modalVisualizacao?.codigos.includes(s.codigo),
  );
  // Códigos compatíveis: os sugeridos pelo nome editado e ainda não marcados
  // (primeiro, para ficarem à vista), os avaliados no cruzamento (ou os que
  // trouxeram descrição) e os já marcados, inclusive os digitados à mão.
  const codigosCandidatos = [
    ...new Set([
      ...sugeridosAindaFora.map((s) => s.codigo),
      ...(decisoes.length
        ? decisoes.map(([codigo]) => codigo)
        : Object.keys(modalVisualizacao?.nomesPorCodigo ?? {})),
      ...(modalVisualizacao?.codigos ?? []),
      ...sugestoesDoNome.map((s) => s.codigo),
    ]),
  ];
  const descricoesConhecidas: Record<string, string> = {
    ...Object.fromEntries(
      sugestoesDoNome.filter((s) => s.descricao).map((s) => [s.codigo, s.descricao]),
    ),
    ...Object.fromEntries(decisoes.map(([codigo, decisao]) => [codigo, decisao.nome])),
    ...modalVisualizacao?.nomesPorCodigo,
  };
  // Códigos sem descrição na oferta são procurados no catálogo.
  const { descricoes, estado: estadoDescricoes } = useDescricoesDoCatalogo(
    codigosCandidatos,
    descricoesConhecidas,
    modalVisualizacao?.porQuilo ?? false,
  );
  const candidatos = codigosCandidatos.map(
    (codigo) => [codigo, descricoes[codigo]?.trim() || null] as const,
  );
  const descricoesCandidatas = [
    ...new Set(candidatos.map(([, descricao]) => descricao).filter((d): d is string => !!d)),
  ];
  const variedadesCandidatas = variedadesDasDescricoes(descricoesCandidatas);
  const varianteDaDescricao = (descricao: string) =>
    variedadesCandidatas?.[descricoesCandidatas.indexOf(descricao)];
  const nomesSelecionados = modalVisualizacao
    ? modalVisualizacao.codigos
        .map((codigo) => descricoes[codigo])
        .filter((nome): nome is string => Boolean(nome))
    : [];
  const produtoEncontrado = nomesSelecionados.length
    ? resumirProdutosEncontrados(nomesSelecionados)
    : modalVisualizacao?.encontrado || "Não encontrado";
  const indicesProblematicas = ofertas
    .map((item, index) => (precisaRevisao(item, notaMinima) ? index : -1))
    .filter((index) => index >= 0);
  const indiceProblematica = indicesProblematicas.indexOf(indice);
  const indiceAnterior =
    indiceProblematica >= 0
      ? indicesProblematicas[indiceProblematica - 1]
      : [...indicesProblematicas].reverse().find((item) => item < indice);
  const indiceProxima =
    indiceProblematica >= 0
      ? indicesProblematicas[indiceProblematica + 1]
      : (indicesProblematicas.find((item) => item > indice) ?? indicesProblematicas[0]);

  function abrirProblematica(indiceDestino: number | undefined) {
    const proxima = ofertas[indiceDestino ?? -1];
    if (!proxima) return;
    setModalVisualizacao(proxima);
    setSelecaoExpandida(false);
  }

  function alternarCodigo(codigo: string, marcado: boolean) {
    if (!modalVisualizacao || !ofertaDoModal) return;
    const codigos = marcado
      ? [...new Set([...modalVisualizacao.codigos, codigo])]
      : modalVisualizacao.codigos.filter((item) => item !== codigo);
    // Códigos vindos das sugestões do nome editado trazem descrição e imagem do catálogo.
    const nomesPorCodigo = {
      ...Object.fromEntries(
        sugestoesDoNome.filter((s) => s.descricao).map((s) => [s.codigo, s.descricao]),
      ),
      ...modalVisualizacao.nomesPorCodigo,
    };
    const imagemPorCodigo = {
      ...Object.fromEntries(
        sugestoesDoNome.filter((s) => s.imagem).map((s) => [s.codigo, s.imagem]),
      ),
      ...modalVisualizacao.imagemPorCodigo,
    };
    const nomes = codigos
      .map((item) => nomesPorCodigo[item])
      .filter(Boolean)
      .join(" / ");
    const imagensConhecidas = new Set(Object.values(imagemPorCodigo).filter(Boolean));
    const imagemSelecionada = codigos
      .map((item) => imagemPorCodigo[item])
      .find((imagem): imagem is string => Boolean(imagem?.trim()));
    const imagem =
      imagemSelecionada ??
      (imagensConhecidas.has(modalVisualizacao.imagem) ? "" : modalVisualizacao.imagem);
    const pedida = {
      codigos,
      nomesPorCodigo,
      imagemPorCodigo,
      decisoesPorCodigo: aplicarEscolhaManual(modalVisualizacao.decisoesPorCodigo ?? {}, codigos),
      codigo: codigos.join(";"),
      encontrado: nomes || null,
      imagem,
      nota: codigos.length ? 1 : 0,
      motivoRevisao: codigos.length
        ? null
        : "Selecione pelo menos um item compatível para esta oferta.",
      ...(modalVisualizacao.porQuilo
        ? { codigoInterno: codigos[0] || "" }
        : { ean: codigos[0] || "" }),
    };
    // Mudar códigos já confirmados devolve a oferta para revisão.
    const mudanca = mudancaComRevisao(modalVisualizacao, pedida);
    alterar(ofertaDoModal, mudanca);
    setModalVisualizacao({ ...modalVisualizacao, ...mudanca, codigosEditados: true });
  }

  function confirmarRevisao() {
    if (!modalVisualizacao || !ofertaDoModal) return;
    const confirmacao = selecaoExpandida
      ? {
          codigoRevisadoManualmente: true,
          codigos: [...modalVisualizacao.codigos],
        }
      : {
          revisadoManualmente: true,
          codigoRevisadoManualmente: true,
          imagemRevisadaManualmente: true,
          codigos: [...modalVisualizacao.codigos],
          imagem: modalVisualizacao.imagem,
        };
    // O aviso de códigos alterados some com a nova confirmação.
    const mudanca =
      modalVisualizacao.motivoRevisao === MOTIVO_CODIGOS_ALTERADOS
        ? { ...confirmacao, motivoRevisao: null }
        : confirmacao;
    alterar(ofertaDoModal, mudanca);
    setModalVisualizacao({ ...modalVisualizacao, ...mudanca });
  }

  return (
    <Dialog
      open={!!modalVisualizacao}
      onOpenChange={(aberto) => {
        if (!aberto) {
          setModalVisualizacao(null);
          setSelecaoExpandida(false);
        }
      }}
    >
      <DialogContent
        className="max-w-2xl"
        // Esc no campo do título só cancela a edição do nome, sem fechar o modal.
        onEscapeKeyDown={(evento) => {
          if (document.activeElement?.hasAttribute(ATRIBUTO_CAMPO_TITULO)) evento.preventDefault();
        }}
      >
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-8">
            <div className="min-w-0 flex-1">
              {modalVisualizacao ? (
                <TituloEditavelOferta
                  key={`${modalVisualizacao.id ?? modalVisualizacao.nome}|${nomeExibido(modalVisualizacao)}`}
                  oferta={modalVisualizacao}
                  descricoes={descricoes}
                  renomear={(digitado) => renomear(modalVisualizacao, digitado)}
                />
              ) : (
                <DialogTitle />
              )}
              <DialogDescription>Conferência completa do item importado.</DialogDescription>
            </div>
            {modalVisualizacao && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => setSelecaoExpandida(!selecaoExpandida)}
              >
                {selecaoExpandida ? (
                  <>
                    <ChevronLeft className="size-4" />
                    Voltar às informações
                  </>
                ) : (
                  <>
                    Ver códigos compatíveis
                    <ChevronRight className="size-4" />
                  </>
                )}
              </Button>
            )}
          </div>
        </DialogHeader>
        {modalVisualizacao && selecaoExpandida ? (
          <div className="rounded-md border p-3 text-sm">
            <p className="mb-3 font-medium">Itens compatíveis encontrados</p>
            <div className="space-y-2">
              {candidatos.map(([codigo, descricao]) => {
                const variante = descricao ? varianteDaDescricao(descricao) : undefined;
                return (
                  <label key={codigo} className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={modalVisualizacao.codigos.includes(codigo)}
                      onChange={(evento) => alternarCodigo(codigo, evento.target.checked)}
                    />
                    <span>
                      <span className="block font-medium">
                        {descricao ??
                          (estadoDescricoes === "carregando"
                            ? "Buscando descrição no catálogo…"
                            : estadoDescricoes === "erro"
                              ? "Não foi possível carregar o catálogo"
                              : "Código sem cadastro no catálogo")}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span>{codigo}</span>
                        {sugeridosPeloNome.has(codigo) &&
                        !modalVisualizacao.codigos.includes(codigo) ? (
                          <span className="rounded-full bg-primary/10 px-1.5 text-[11px] text-primary">
                            Sugerido pelo nome editado
                          </span>
                        ) : null}
                        {variante && variante !== descricao ? (
                          <span className="rounded-full bg-secondary px-1.5 text-[11px] text-foreground">
                            {variante}
                          </span>
                        ) : null}
                      </span>
                      {modalVisualizacao.decisoesPorCodigo?.[codigo] && (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {motivosVisiveis(modalVisualizacao.decisoesPorCodigo[codigo]!).join(
                            " · ",
                          )}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : modalVisualizacao ? (
          <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
            <div className="flex flex-col gap-2">
              <div className="flex min-h-44 items-center justify-center rounded-xl bg-muted p-3">
                {modalVisualizacao.imagem ? (
                  <img
                    src={modalVisualizacao.imagem}
                    alt={modalVisualizacao.nome}
                    className="max-h-52 w-full rounded-lg object-contain bg-white"
                  />
                ) : (
                  <ImageIcon className="size-10 text-muted-foreground" />
                )}
              </div>
              <UsarNoCatalogo
                key={`${modalVisualizacao.id ?? modalVisualizacao.nome}|${modalVisualizacao.imagem}`}
                oferta={modalVisualizacao}
              />
            </div>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              {sugeridosAindaFora.length ? (
                <div
                  className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/5 p-3"
                  data-testid="sugestao-nome-editado"
                >
                  <span>
                    <span className="font-medium">O nome editado corresponde a:</span>{" "}
                    {sugeridosAindaFora.map((s) => s.descricao || s.codigo).join(" / ")}. Os códigos
                    da oferta só mudam se você marcar.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelecaoExpandida(true)}
                  >
                    Ver sugestões
                  </Button>
                </div>
              ) : null}
              {erroSugestoes ? (
                <div className="sm:col-span-2 rounded-md bg-warn p-3">
                  Não foi possível carregar o catálogo para procurar o nome editado.
                </div>
              ) : null}
              {modalVisualizacao.motivoRevisao && (
                <div className="sm:col-span-2 rounded-md bg-warn p-3">
                  {modalVisualizacao.motivoRevisao}
                </div>
              )}
              {!modalVisualizacao.revisadoManualmente &&
              motivosLeitura(modalVisualizacao).length ? (
                <div className="sm:col-span-2 rounded-md bg-warn p-3" data-testid="motivos-leitura">
                  <span className="font-medium">Verificar leitura:</span>{" "}
                  {motivosLeitura(modalVisualizacao).join(" ")} Confira na planilha; se estiver
                  certo, marque como revisado manualmente.
                </div>
              ) : null}
              <AvisoCusto
                oferta={modalVisualizacao}
                conferir={() => ofertaDoModal && conferirCustoDaOferta(ofertaDoModal)}
              />
              <Info label="Produto encontrado" value={produtoEncontrado} />
              <Info label="Preço" value={modalVisualizacao.preco ?? "—"} />
              <Info label="Preço clube" value={modalVisualizacao.precoClube ?? "—"} />
              <Info label="Limite lido da planilha" value={modalVisualizacao.limiteBruto || "—"} />
              <Info label="Limite para o Clube" value={modalVisualizacao.limite ?? "—"} />
              <Info label="Tipo de produto" value={modalVisualizacao.unidade} />
              <Info label="Tipo do código" value={modalVisualizacao.porQuilo ? "Interno" : "EAN"} />
              <Info
                label="Agrupamento"
                value={ROTULOS_AGRUPAMENTO[modalVisualizacao.agrupamentoDetectado ?? "single"]}
              />
              {modalVisualizacao.nomeManual ? (
                <Info label="Nome na planilha" value={modalVisualizacao.nome} />
              ) : null}
              <Info
                label="Origem"
                value={
                  modalVisualizacao.nomeOriginal &&
                  modalVisualizacao.nomeOriginal !== modalVisualizacao.nome
                    ? modalVisualizacao.nomeOriginal
                    : "—"
                }
              />
              {modalVisualizacao.fardo && (
                <Info
                  label="Fardo"
                  value={
                    (modalVisualizacao.fardo.tipo === "fechado"
                      ? `Fechado: 1 fardo = 1 und${modalVisualizacao.fardo.quantidadeInterna ? ` (${modalVisualizacao.fardo.quantidadeInterna} dentro)` : ""}`
                      : `Aberto: 1 fardo = ${modalVisualizacao.fardo.unidadesPorFardo} und`) +
                    (modalVisualizacao.fardoManual ? " · escolha manual" : "")
                  }
                />
              )}
              {modalVisualizacao.motivoAgrupamento && (
                <div className="sm:col-span-2">
                  <span className="text-muted-foreground">Motivo do agrupamento</span>
                  <p className="font-medium break-words">{modalVisualizacao.motivoAgrupamento}</p>
                </div>
              )}
              <div className="sm:col-span-2">
                <span className="text-muted-foreground">Códigos gerados</span>
                <p className="font-medium break-words">
                  {modalVisualizacao.codigos.join(";") || "—"}
                </p>
              </div>
              {modalVisualizacao.excecoes.length > 0 && (
                <div className="sm:col-span-2">
                  <span className="text-muted-foreground">Exceções detectadas</span>
                  <p className="font-medium break-words">
                    {modalVisualizacao.excecoes.map((e) => e.join(" ")).join(" | ")}
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : null}
        {modalVisualizacao && indicesProblematicas.length > 0 && (
          <DialogFooter className="items-center sm:justify-between">
            <span className="text-xs text-muted-foreground">
              {indiceProblematica >= 0
                ? `Pendência ${indiceProblematica + 1} de ${indicesProblematicas.length}`
                : `${indicesProblematicas.length} pendência(s) restante(s)`}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="text-success"
                disabled={
                  selecaoExpandida
                    ? modalVisualizacao.codigoRevisadoManualmente ||
                      !modalVisualizacao.codigos.length
                    : modalVisualizacao.revisadoManualmente
                }
                onClick={confirmarRevisao}
              >
                <Check className="size-4" />
                {selecaoExpandida
                  ? modalVisualizacao.codigoRevisadoManualmente
                    ? "Códigos confirmados"
                    : "Confirmar códigos"
                  : modalVisualizacao.revisadoManualmente
                    ? "Revisão confirmada"
                    : "Confirmar revisão"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={indiceAnterior == null}
                onClick={() => abrirProblematica(indiceAnterior)}
              >
                Anterior
              </Button>
              <Button
                type="button"
                disabled={indiceProxima == null}
                onClick={() => abrirProblematica(indiceProxima)}
              >
                Próxima pendência
              </Button>
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function resumirProdutoDaOferta(oferta: ReturnType<typeof useOfertas>["ofertas"][number]): string {
  const nomes = oferta.codigos
    .map((codigo) => oferta.nomesPorCodigo?.[codigo])
    .filter((nome): nome is string => Boolean(nome));
  return nomes.length ? resumirProdutosEncontrados(nomes) : oferta.encontrado || "Não encontrado";
}

/**
 * Aviso de custo acima do preço Clube: lista os códigos afetados e pede uma
 * conferência explícita antes de a oferta poder ir para o Clube.
 */
function AvisoCusto({ oferta, conferir }: { oferta: Oferta; conferir: () => void }) {
  const itens = itensComCustoAcimaDoClube(oferta);
  if (!itens.length || oferta.precoClube == null) return null;
  const pendente = custoAcimaDoClube(oferta);
  return (
    <div
      className={`sm:col-span-2 rounded-md border p-3 ${pendente ? "border-destructive bg-destructive/10" : "border-border bg-muted/40"}`}
    >
      <p className="font-medium">
        {pendente ? "Custo acima do preço Clube" : "Custo acima do preço Clube (conferido)"}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Preço Clube: {moeda(oferta.precoClube)}. A oferta só pode ser exportada depois que o custo
        for conferido.
      </p>
      <ul className="mt-2 space-y-1 text-xs">
        {itens.map((item) => (
          <li key={item.codigo} className="break-words">
            {item.nome} ({item.codigo}): custo {moeda(item.custo)}
          </li>
        ))}
      </ul>
      {pendente ? (
        <Button type="button" size="sm" variant="outline" className="mt-3" onClick={conferir}>
          <Check className="size-4" />
          Custo conferido, manter na oferta
        </Button>
      ) : null}
    </div>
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
