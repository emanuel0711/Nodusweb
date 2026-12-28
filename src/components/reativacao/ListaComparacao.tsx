/**
 * Comparação item a item: o item da sexta à esquerda, o item da campanha à
 * direita e o preço que volta ao Clube na ponta. Uma linha por item, sem
 * colunas vazias; motivos e avisos ficam numa linha discreta embaixo, e a
 * ação de cada status (escolher candidato, confirmar código, conferir custo,
 * marcar tratado) aparece só quando a linha pede. Com a planilha de sexta
 * enviada aqui, "Revisar códigos" abre o mesmo modal da aba Ofertas.
 */
import { useMemo, useState } from "react";
import { ArrowRight, Check, ListChecks, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatarPreco } from "@/modules/ofertas/precos";
import { nomeExibido } from "@/modules/ofertas/processar-ofertas";
import { ROTULOS_STATUS, limiteDaCampanha } from "@/modules/reactivation/exportar-reativacao";
import {
  STATUS_REATIVACAO,
  type LinhaReativacao,
  type StatusReativacao,
  type TipoCorrespondencia,
} from "@/modules/reactivation/tipos";
import type { TelaReativacao } from "@/modules/reactivation/use-reativacao";
import { normalizarTexto } from "@/shared/texto";
import { CLASSE_PONTO_STATUS, CLASSE_TEXTO_STATUS } from "./estilos";

type FiltroStatus = StatusReativacao | "todos";

const ROTULOS_CORRESPONDENCIA: Record<TipoCorrespondencia, string> = {
  exata: "Exata",
  normalizada: "Normalizada",
  palavra_colada: "Palavra colada",
  manual: "Escolha manual",
};

export function ListaComparacao({ tela }: { tela: TelaReativacao }) {
  const [filtro, setFiltro] = useState<FiltroStatus>("todos");
  const [busca, setBusca] = useState("");
  const visiveis = useMemo(() => {
    const termo = normalizarTexto(busca);
    return tela.linhas.filter(
      (linha) =>
        (filtro === "todos" || linha.status === filtro) &&
        (!termo ||
          normalizarTexto(`${linha.item.nome} ${linha.registro?.descricao ?? ""}`).includes(termo)),
    );
  }, [tela.linhas, filtro, busca]);

  return (
    <section className="mt-6" aria-labelledby="comparacao-titulo">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="comparacao-titulo" className="text-sm font-semibold">
          Comparação
        </h2>
        <span className="text-xs text-muted-foreground" data-testid="reativacao-pendentes">
          {tela.pendentes ? `${tela.pendentes} item(ns) pedem ação` : "Nada pendente"}
        </span>
        <label className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Buscar item"
            placeholder="Buscar"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-9 pl-9"
          />
        </label>
      </div>
      <FiltrosStatus tela={tela} filtro={filtro} setFiltro={setFiltro} />
      <div role="list" className="mt-2 divide-y rounded-2xl border bg-card shadow-card">
        {visiveis.map((linha) => (
          <LinhaComparacao key={linha.item.id} linha={linha} tela={tela} />
        ))}
        {!visiveis.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">Nenhum item neste filtro.</p>
        )}
      </div>
    </section>
  );
}

function FiltrosStatus({
  tela,
  filtro,
  setFiltro,
}: {
  tela: TelaReativacao;
  filtro: FiltroStatus;
  setFiltro: (filtro: FiltroStatus) => void;
}) {
  const opcoes: { valor: FiltroStatus; rotulo: string; total: number }[] = [
    { valor: "todos", rotulo: "Todos", total: tela.linhas.length },
    ...STATUS_REATIVACAO.filter((status) => tela.contagem[status] > 0).map((status) => ({
      valor: status,
      rotulo: ROTULOS_STATUS[status],
      total: tela.contagem[status],
    })),
  ];
  return (
    <div className="mt-3 flex flex-wrap gap-1" role="group" aria-label="Filtrar por status">
      {opcoes.map(({ valor, rotulo, total }) => (
        <button
          key={valor}
          type="button"
          aria-pressed={filtro === valor}
          onClick={() => setFiltro(valor)}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
            filtro === valor
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          {valor !== "todos" && (
            <span aria-hidden className={`size-1.5 rounded-full ${CLASSE_PONTO_STATUS[valor]}`} />
          )}
          {rotulo} ({total})
        </button>
      ))}
    </div>
  );
}

function LinhaComparacao({ linha, tela }: { linha: LinhaReativacao; tela: TelaReativacao }) {
  const { item, registro } = linha;
  const limite = registro ? limiteDaCampanha(linha) : null;
  return (
    <div
      role="listitem"
      data-status={linha.status}
      className="px-4 py-3 transition-colors hover:bg-secondary/40"
    >
      <div className="grid items-start gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem]">
        <div className="flex min-w-0 gap-2.5">
          <span
            aria-hidden
            className={`mt-1.5 size-2 shrink-0 rounded-full ${CLASSE_PONTO_STATUS[linha.status]}`}
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium" title={item.nome}>
              {nomeExibido(item)}
            </div>
            <div className="text-xs text-muted-foreground">
              <span className={`font-medium ${CLASSE_TEXTO_STATUS[linha.status]}`}>
                {ROTULOS_STATUS[linha.status]}
                {linha.tratado ? " · tratado" : ""}
              </span>{" "}
              · sexta {formatarPreco(item.precoClube)}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 gap-2 pl-4 md:pl-0">
          <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {registro ? (
            <div className="min-w-0">
              <div className="truncate text-sm" title={registro.descricao.trim()}>
                {registro.descricao.trim()}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {registro.nomeArquivo}
                {linha.correspondencia && ` · ${ROTULOS_CORRESPONDENCIA[linha.correspondencia]}`}
                {linha.repetidos.length > 0 &&
                  ` · também em ${linha.repetidos.map((r) => r.nomeArquivo).join(", ")}`}
              </div>
            </div>
          ) : (
            <span className="text-sm text-muted-foreground">
              {linha.status === "ambiguo" ? "Escolha abaixo" : "Sem campanha"}
            </span>
          )}
        </div>
        <div className="pl-4 text-left md:pl-0 md:text-right">
          {registro ? (
            <>
              <div className="text-sm font-semibold tabular-nums">
                {formatarPreco(registro.precoClube)}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                <s>{formatarPreco(registro.precoNormal)}</s> ·{" "}
                {limite === null ? "sem limite" : `lim. ${limite}`}
              </div>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </div>
      </div>
      <Observacoes linha={linha} />
      <AcaoDaLinha linha={linha} tela={tela} />
    </div>
  );
}

/** Motivos (o que impede a linha) em destaque; avisos e dicas em tom neutro. */
function Observacoes({ linha }: { linha: LinhaReativacao }) {
  const motivos = linha.status === "ambiguo" || linha.status === "so_sexta" ? [] : linha.motivos;
  const dicas = linha.quaseCandidatos.map(
    (quase) =>
      `${quase.motivo}: ${quase.registro.descricao.trim()} (${quase.registro.nomeArquivo})`,
  );
  if (linha.codigoComDuvida && linha.item.encontrado)
    dicas.unshift(
      `Catálogo: ${linha.item.encontrado} · ${linha.item.codigos.join(", ") || linha.item.codigo}`,
    );
  if (!motivos.length && !linha.avisos.length && !dicas.length) return null;
  return (
    <ul className="mt-2 space-y-0.5 pl-[1.125rem] text-xs">
      {motivos.map((texto) => (
        <li key={texto} className="text-destructive">
          {texto}
        </li>
      ))}
      {linha.avisos.map((texto) => (
        <li key={texto} className="text-warn-text">
          {texto}
        </li>
      ))}
      {dicas.map((texto) => (
        <li key={texto} className="text-muted-foreground">
          {texto}
        </li>
      ))}
    </ul>
  );
}

function AcaoDaLinha({ linha, tela }: { linha: LinhaReativacao; tela: TelaReativacao }) {
  const id = linha.item.id;
  if (linha.status === "ambiguo")
    return (
      <div className="mt-2 pl-[1.125rem]">
        <p className="text-xs text-muted-foreground">{linha.motivos[0]}</p>
        <div
          className="mt-1.5 flex flex-wrap gap-1.5"
          role="group"
          aria-label={`Escolher campanha para ${linha.item.nome}`}
        >
          {linha.candidatos.map(({ registro }) => (
            <button
              key={registro.id}
              type="button"
              onClick={() => tela.escolher(id, registro.id)}
              className="rounded-full border px-3 py-1 text-xs transition-colors hover:border-primary hover:text-primary-text"
            >
              {registro.descricao.trim()} · {registro.nomeArquivo} ·{" "}
              <span className="font-semibold">{formatarPreco(registro.precoClube)}</span>
            </button>
          ))}
        </div>
        {tela.podeRevisarCodigos ? (
          <div className="mt-2">
            <BotaoRevisarCodigos linha={linha} tela={tela} />
          </div>
        ) : null}
      </div>
    );
  const botoes = [];
  if (tela.podeRevisarCodigos)
    botoes.push(<BotaoRevisarCodigos key="revisar" linha={linha} tela={tela} />);
  if (linha.correspondencia === "manual")
    botoes.push(
      <Button key="desfazer" size="sm" variant="ghost" onClick={() => tela.desfazer(id)}>
        <Undo2 /> Desfazer escolha
      </Button>,
    );
  if (linha.codigoComDuvida && linha.registro)
    botoes.push(
      <Button
        key="codigo"
        size="sm"
        variant="outline"
        onClick={() => tela.confirmarCodigoDoItem(linha.item)}
      >
        <Check /> Confirmar código
      </Button>,
    );
  if (linha.custoAcima)
    botoes.push(
      <Button key="custo" size="sm" variant="outline" onClick={() => tela.conferirCusto(linha)}>
        <Check /> Custo conferido
      </Button>,
    );
  if (linha.status === "so_sexta")
    botoes.push(
      <label key="tratado" className="flex items-center gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={linha.tratado}
          onChange={(e) => tela.alternarTratado(id, e.target.checked)}
        />
        Marcar como tratado
      </label>,
    );
  if (!botoes.length) return null;
  return <div className="mt-2 flex flex-wrap items-center gap-2 pl-[1.125rem]">{botoes}</div>;
}

/**
 * Abre o item no modal de revisão da aba Ofertas: escolher e conferir os
 * códigos do catálogo. Em destaque quando a linha está sem código.
 */
function BotaoRevisarCodigos({ linha, tela }: { linha: LinhaReativacao; tela: TelaReativacao }) {
  return (
    <Button
      size="sm"
      variant={linha.status === "sem_codigo" ? "outline" : "ghost"}
      onClick={() => tela.abrirRevisao(linha.item)}
    >
      <ListChecks /> Revisar códigos
    </Button>
  );
}
