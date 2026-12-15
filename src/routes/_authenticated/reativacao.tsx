import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { Check, Download, FileSpreadsheet, Loader2, Trash2, Undo2, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CampoDataHora } from "@/components/CampoDataHora";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { rotuloCarrossel } from "@/modules/ofertas/carrosseis";
import { formatarPreco } from "@/modules/ofertas/precos";
import { nomeExibido } from "@/modules/ofertas/processar-ofertas";
import { ROTULOS_STATUS, limiteDaCampanha } from "@/modules/reactivation/exportar-reativacao";
import type {
  LinhaReativacao,
  StatusReativacao,
  TipoCorrespondencia,
} from "@/modules/reactivation/tipos";
import { STATUS_REATIVACAO } from "@/modules/reactivation/tipos";
import { useReativacao } from "@/modules/reactivation/use-reativacao";
import { normalizarTexto } from "@/shared/texto";
import { erroPeriodoClube } from "@/shared/data-hora";

export const Route = createFileRoute("/_authenticated/reativacao")({
  head: () => ({
    meta: [
      { title: "Reativação sexta e sábado — Nódus" },
      {
        name: "description",
        content: "Volte os itens da sexta e sábado ao preço Clube das campanhas.",
      },
    ],
  }),
  component: PaginaReativacao,
});

type Reativacao = ReturnType<typeof useReativacao>;
type FiltroStatus = StatusReativacao | "todos";

/** Cor de cada status: verde pronto, amarelo pede ação, vermelho bloqueado, cinza só sexta. */
const CLASSE_STATUS: Record<StatusReativacao, string> = {
  pronto: "bg-accent text-accent-foreground",
  ambiguo: "bg-warn text-warn-foreground",
  preco_invalido: "bg-destructive/15 text-destructive",
  sem_codigo: "bg-destructive/15 text-destructive",
  so_sexta: "bg-secondary text-muted-foreground",
};

const ROTULOS_CORRESPONDENCIA: Record<TipoCorrespondencia, string> = {
  exata: "Exata",
  normalizada: "Normalizada",
  palavra_colada: "Palavra colada",
  manual: "Escolha manual",
};

function PaginaReativacao() {
  const { user } = Route.useRouteContext();
  return <ReativacaoDoUsuario key={user.id} usuarioId={user.id} />;
}

function ReativacaoDoUsuario({ usuarioId }: { usuarioId: string }) {
  const reativacao = useReativacao(usuarioId);
  const [filtro, setFiltro] = useState<FiltroStatus>("todos");
  const [busca, setBusca] = useState("");
  const visiveis = useMemo(() => {
    const termo = normalizarTexto(busca);
    return reativacao.linhas.filter(
      (linha) =>
        (filtro === "todos" || linha.status === filtro) &&
        (!termo ||
          normalizarTexto(`${linha.item.nome} ${linha.registro?.descricao ?? ""}`).includes(termo)),
    );
  }, [reativacao.linhas, filtro, busca]);

  return (
    <AppShell
      title="Reativação sexta e sábado"
      subtitle="Cruze os itens da planilha de sexta e sábado com as campanhas do Clube e volte cada um ao preço Clube da campanha."
    >
      <CartaoSexta {...reativacao} />
      {reativacao.itens.length > 0 && (
        <>
          <CartaoLote {...reativacao} />
          <ResumoStatus {...reativacao} filtro={filtro} setFiltro={setFiltro} />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Input
              aria-label="Buscar item"
              placeholder="Buscar item da sexta ou da campanha"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="max-w-sm"
            />
            <span className="text-sm text-muted-foreground">
              {visiveis.length} de {reativacao.linhas.length} itens
            </span>
          </div>
          <TabelaReativacao linhas={visiveis} reativacao={reativacao} />
          <CartaoExportacao {...reativacao} />
        </>
      )}
    </AppShell>
  );
}

function CartaoSexta({ carregandoSexta, nomeArquivoSexta, itens }: Reativacao) {
  if (carregandoSexta) return null;
  if (!itens.length)
    return (
      <div className="surface p-6 text-sm" data-testid="reativacao-sem-sexta">
        <p className="font-medium">Nenhuma planilha de sexta e sábado aberta.</p>
        <p className="mt-1 text-muted-foreground">
          Envie e confira a planilha na aba{" "}
          <Link to="/ofertas" className="font-medium text-primary underline">
            Ofertas
          </Link>
          . Ela aparece aqui automaticamente.
        </p>
      </div>
    );
  return (
    <div className="surface flex flex-wrap items-center gap-3 p-5 text-sm">
      <FileSpreadsheet className="size-4 text-muted-foreground" />
      <span className="font-medium">Planilha ativa em Ofertas:</span>
      <span className="rounded-full bg-secondary px-3 py-1 font-medium">
        {nomeArquivoSexta || "sem nome"}
      </span>
      <span className="rounded-full bg-secondary px-3 py-1">{itens.length} itens</span>
      <span className="text-xs text-muted-foreground">
        Códigos, imagem e unidade vêm da aba Ofertas. Para trocar a planilha, use a aba Ofertas.
      </span>
    </div>
  );
}

function CartaoLote({ arquivos, lendoArquivos, carregarArquivos, removerArquivo }: Reativacao) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <section className="surface mt-4 p-5" aria-labelledby="lote-titulo">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="lote-titulo" className="text-sm font-semibold">
          Planilhas de campanha do Clube
        </h2>
        <input
          ref={campo}
          type="file"
          accept=".csv,.xlsx,.xls"
          multiple
          hidden
          data-testid="reativacao-arquivos"
          onChange={(e) => {
            const escolhidos = [...(e.target.files ?? [])];
            e.target.value = "";
            void carregarArquivos(escolhidos);
          }}
        />
        <Button size="sm" disabled={lendoArquivos} onClick={() => campo.current?.click()}>
          {lendoArquivos ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Upload className="size-4" />
          )}
          Carregar planilhas
        </Button>
        <span className="text-xs text-muted-foreground">
          CLUBE FRIOS, CLUBE BEBIDAS, CLUBE CARNE... Um arquivo com o mesmo nome substitui o
          anterior.
        </span>
      </div>
      {arquivos.length > 0 ? (
        <ul className="mt-3 divide-y text-sm">
          {arquivos.map((arquivo) => (
            <li key={arquivo.nomeArquivo} className="flex flex-wrap items-center gap-3 py-2">
              <span className="font-medium">{arquivo.nomeArquivo}</span>
              {arquivo.situacao === "lido" ? (
                <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                  {arquivo.registros.length} item(ns) lido(s)
                </span>
              ) : (
                <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-xs text-destructive">
                  Não lido
                </span>
              )}
              {arquivo.linhasIgnoradas > 0 && (
                <span className="text-xs text-muted-foreground">
                  {arquivo.linhasIgnoradas} linha(s) sem produto ignorada(s)
                </span>
              )}
              {arquivo.motivo && <span className="text-xs text-destructive">{arquivo.motivo}</span>}
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto text-destructive"
                aria-label={`Remover ${arquivo.nomeArquivo}`}
                onClick={() => removerArquivo(arquivo.nomeArquivo)}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          Nenhuma planilha carregada: todos os itens aparecem como &quot;Só sexta&quot; até você
          carregar as campanhas.
        </p>
      )}
    </section>
  );
}

function ResumoStatus({
  contagem,
  pendentes,
  linhas,
  filtro,
  setFiltro,
}: Reativacao & { filtro: FiltroStatus; setFiltro: (filtro: FiltroStatus) => void }) {
  return (
    <div
      className="mt-4 flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Filtrar por status"
    >
      <Button
        size="sm"
        variant={filtro === "todos" ? "default" : "outline"}
        aria-pressed={filtro === "todos"}
        onClick={() => setFiltro("todos")}
      >
        Todos ({linhas.length})
      </Button>
      {STATUS_REATIVACAO.filter((status) => contagem[status] > 0).map((status) => (
        <Button
          key={status}
          size="sm"
          variant={filtro === status ? "default" : "outline"}
          aria-pressed={filtro === status}
          onClick={() => setFiltro(status)}
        >
          {ROTULOS_STATUS[status]} ({contagem[status]})
        </Button>
      ))}
      <span className="ml-2 text-sm text-muted-foreground" data-testid="reativacao-pendentes">
        {pendentes ? `${pendentes} item(ns) pedem ação` : "Nada pendente"}
      </span>
    </div>
  );
}

function SeloStatus({ linha }: { linha: LinhaReativacao }) {
  return (
    <span
      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${CLASSE_STATUS[linha.status]}`}
    >
      {ROTULOS_STATUS[linha.status]}
      {linha.tratado ? " · tratado" : ""}
    </span>
  );
}

function TabelaReativacao({
  linhas,
  reativacao,
}: {
  linhas: LinhaReativacao[];
  reativacao: Reativacao;
}) {
  return (
    <div className="surface mt-3 overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item da sexta</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Campanha</TableHead>
            <TableHead className="text-right">Normal</TableHead>
            <TableHead className="text-right">Clube</TableHead>
            <TableHead className="text-right">Limite</TableHead>
            <TableHead>Ação</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((linha) => (
            <LinhaTabela key={linha.item.id} linha={linha} reativacao={reativacao} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function LinhaTabela({ linha, reativacao }: { linha: LinhaReativacao; reativacao: Reativacao }) {
  const { item, registro } = linha;
  return (
    <TableRow data-status={linha.status}>
      <TableCell className="max-w-72 align-top">
        <div className="font-medium">{nomeExibido(item)}</div>
        <div className="text-xs text-muted-foreground">Sexta: {formatarPreco(item.precoClube)}</div>
      </TableCell>
      <TableCell className="align-top">
        <SeloStatus linha={linha} />
        {linha.correspondencia && (
          <div className="mt-1 text-xs text-muted-foreground">
            {ROTULOS_CORRESPONDENCIA[linha.correspondencia]}
          </div>
        )}
      </TableCell>
      <TableCell className="max-w-80 align-top text-sm">
        {registro ? (
          <>
            <div>{registro.descricao.trim()}</div>
            <div className="text-xs text-muted-foreground">
              {registro.nomeArquivo}
              {linha.repetidos.length > 0 &&
                ` · também em ${linha.repetidos.map((r) => r.nomeArquivo).join(", ")}`}
            </div>
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
        {[...linha.motivos, ...linha.avisos].map((texto) => (
          <div key={texto} className="mt-1 text-xs text-warn-foreground">
            {texto}
          </div>
        ))}
        {linha.quaseCandidatos.map((quase) => (
          <div key={quase.registro.id} className="mt-1 text-xs text-muted-foreground">
            {quase.motivo}: {quase.registro.descricao.trim()} ({quase.registro.nomeArquivo})
          </div>
        ))}
      </TableCell>
      <TableCell className="text-right align-top">{formatarPreco(registro?.precoNormal)}</TableCell>
      <TableCell className="text-right align-top font-medium">
        {formatarPreco(registro?.precoClube)}
      </TableCell>
      <TableCell className="text-right align-top">
        {registro ? (limiteDaCampanha(linha) ?? "sem limite") : "—"}
      </TableCell>
      <TableCell className="align-top">
        <AcaoDaLinha linha={linha} reativacao={reativacao} />
      </TableCell>
    </TableRow>
  );
}

function AcaoDaLinha({ linha, reativacao }: { linha: LinhaReativacao; reativacao: Reativacao }) {
  const id = linha.item.id;
  if (linha.correspondencia === "manual")
    return (
      <Button size="sm" variant="outline" onClick={() => reativacao.desfazer(id)}>
        <Undo2 className="size-4" /> Desfazer escolha
      </Button>
    );
  if (linha.status === "ambiguo")
    return (
      <select
        aria-label={`Escolher campanha para ${linha.item.nome}`}
        className="h-9 max-w-64 rounded-md border border-input bg-background px-2 text-sm"
        value=""
        onChange={(e) => e.target.value && reativacao.escolher(id, e.target.value)}
      >
        <option value="">Escolher item da campanha…</option>
        {linha.candidatos.map(({ registro }) => (
          <option key={registro.id} value={registro.id}>
            {registro.descricao.trim()} · {registro.nomeArquivo} ·{" "}
            {formatarPreco(registro.precoClube)}
          </option>
        ))}
      </select>
    );
  if (linha.status === "so_sexta")
    return (
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={linha.tratado}
          onChange={(e) => reativacao.alternarTratado(id, e.target.checked)}
        />
        Marcar como tratado
      </label>
    );
  if (linha.custoAcima)
    return (
      <Button size="sm" variant="outline" onClick={() => reativacao.conferirCusto(linha)}>
        <Check className="size-4" /> Custo conferido
      </Button>
    );
  return null;
}

function CartaoExportacao({
  carrossel,
  setCarrossel,
  carrosseis,
  ativarEm,
  setAtivarEm,
  inativarEm,
  setInativarEm,
  bloqueioExportacao,
  exportar,
  baixarRelatorio,
}: Reativacao) {
  const [exportando, setExportando] = useState(false);
  const rotulos = carrosseis.map(rotuloCarrossel);
  const opcoes = carrossel && !rotulos.includes(carrossel) ? [...rotulos, carrossel] : rotulos;
  return (
    <section className="surface mt-4 space-y-4 p-5" aria-labelledby="exportar-titulo">
      <h2 id="exportar-titulo" className="text-sm font-semibold">
        Arquivo do Clube (só itens prontos)
      </h2>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="text-sm font-medium">
          <label htmlFor="carrossel-reativacao">Carrossel</label>
          <select
            id="carrossel-reativacao"
            value={carrossel}
            onChange={(e) => setCarrossel(e.target.value)}
            className="mt-1.5 flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">Selecione um carrossel</option>
            {opcoes.map((opcao) => (
              <option key={opcao} value={opcao}>
                {opcao}
              </option>
            ))}
          </select>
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
          erro={erroPeriodoClube(ativarEm, inativarEm)}
        />
      </div>
      {bloqueioExportacao && (
        <p className="text-sm text-muted-foreground" data-testid="reativacao-bloqueio">
          {bloqueioExportacao}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={Boolean(bloqueioExportacao) || exportando}
          onClick={async () => {
            setExportando(true);
            try {
              await exportar();
            } finally {
              setExportando(false);
            }
          }}
        >
          <Download className="size-4" /> Exportar para o Clube
        </Button>
        <Button variant="outline" onClick={baixarRelatorio}>
          <FileSpreadsheet className="size-4" /> Baixar relatório
        </Button>
      </div>
    </section>
  );
}
