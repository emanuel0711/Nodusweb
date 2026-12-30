import { useState } from "react";
import { Archive, Check, ImageIcon, Loader2, RefreshCw, RotateCcw, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { useImagensPendentes } from "@/modules/imagens/use-imagens-pendentes";
import { AvisoErro } from "@/components/AvisoErro";
import { LoadingState } from "@/components/LoadingState";
import { descreverSelecao } from "@/modules/imagens/selecao-imagens";
import { avisosIdentidade, motivosQuarentena } from "@/modules/imagens/score-imagem";

interface ImagensPendentesProps {
  /** A fila fica na página: o lote continua e pode ser parado ao sair da tela. */
  fila: ReturnType<typeof useImagensPendentes>;
  /** Esconde o painel sem desmontar. */
  oculto?: boolean;
  /** A seção já foi trocada por clique: o painel surge ao voltar, e não ao abrir a página. */
  surgir?: boolean;
  /** Texto da busca já aplicado à tabela (depois da pausa de digitação). */
  busca?: string;
  categoria?: string;
  /** O texto digitado ainda não chegou à tabela: espera para não buscar a seleção antiga. */
  buscaPendente?: boolean;
}

function formatarOrigem(origem: string): string {
  if (origem.startsWith("oficial_")) {
    const marca = origem
      .slice("oficial_".length)
      .replace(/_/g, " ")
      .replace(/\b\w/g, (letra) => letra.toUpperCase());
    return `Site oficial · ${marca}`;
  }

  const nomes: Record<string, string> = {
    cosmos: "Cosmos",
    zaffari: "Zaffari",
  };

  return nomes[origem] ?? origem;
}

export function ImagensPendentes({
  fila,
  oculto = false,
  surgir = false,
  busca = "",
  categoria = "__all__",
  buscaPendente = false,
}: ImagensPendentesProps) {
  const [revisaoAberta, setRevisaoAberta] = useState(false);
  const selecaoLabel = descreverSelecao(categoria, busca);

  const totalProdutos = fila.totalConcluidos + fila.totalSemImagem;
  const percentual = (valor: number) =>
    totalProdutos > 0 ? Math.min(100, Math.max(0, (valor / totalProdutos) * 100)) : 0;
  const resumo = [
    ["Total de produtos", totalProdutos, totalProdutos > 0 ? 100 : 0],
    ["Com imagem", fila.totalConcluidos, percentual(fila.totalConcluidos)],
    ["Sem imagem", fila.totalSemImagem, percentual(fila.totalSemImagem)],
    ["Para revisar", fila.aguardandoAprovacao, percentual(fila.aguardandoAprovacao)],
  ] as const;

  const podeBuscar = fila.totalNaFila > 0 && !buscaPendente && !fila.carregando && !fila.erro;
  const podeRevisar = fila.aguardandoAprovacao > 0 && !fila.erro;
  const podeTentarNovamente = fila.totalSemResultado > 0 && !fila.erro;

  return (
    <>
      <section
        className="catalog-image-panel surface space-y-5 p-5"
        hidden={oculto}
        data-mov={surgir ? "surgir" : undefined}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Imagens do catálogo</h2>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground" data-testid="selecao-imagens">
                {selecaoLabel}
              </span>
              . Só as dúvidas vão para revisão.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={fila.rodando || !podeRevisar}
              onClick={() => setRevisaoAberta(true)}
              title={
                podeRevisar
                  ? "Abrir itens que precisam de revisão"
                  : "Nenhuma imagem aguardando revisão"
              }
            >
              <ImageIcon className="size-4" />
              Revisar imagens ({fila.aguardandoAprovacao})
            </Button>

            <Button
              variant="outline"
              disabled={fila.rodando || !fila.totalDescartadas || fila.erro}
              onClick={() => fila.abrirDescartadas(true)}
              title={
                fila.totalDescartadas
                  ? "Ver os produtos com imagens descartadas por marca, peso ou sabor diferente"
                  : "Nenhuma imagem descartada nesta seleção"
              }
            >
              <Archive className="size-4" />
              Descartadas ({fila.totalDescartadas})
            </Button>

            <Button
              variant="outline"
              disabled={fila.rodando || !podeTentarNovamente}
              onClick={() => void fila.pesquisarNovamente()}
              title={
                fila.rodando
                  ? "Aguarde o lote terminar ou clique em Parar"
                  : podeTentarNovamente
                    ? "Devolver produtos sem resultado para a fila"
                    : "Nenhum produto sem resultado para pesquisar novamente"
              }
            >
              <RotateCcw className="size-4" /> Tentar novamente
            </Button>

            {fila.rodando ? (
              <Button variant="outline" disabled={fila.parando} onClick={fila.parar}>
                <Square className="size-4" />
                {fila.parando ? "Parando..." : "Parar"}
              </Button>
            ) : null}

            <Button
              disabled={fila.rodando || !podeBuscar}
              onClick={() => void fila.completar()}
              title={
                podeBuscar
                  ? `Buscar imagens de ${Math.min(fila.totalNaFila, fila.limitePorExecucao)} produto(s): ${selecaoLabel}`
                  : "Nenhum produto desta seleção na fila de imagens"
              }
            >
              {fila.rodando ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              {fila.rodando ? "Buscando..." : "Buscar imagens"}
            </Button>
          </div>
        </div>

        {fila.carregando ? (
          <LoadingState
            className="min-h-32"
            title="Carregando imagens do catálogo"
            description="Conferindo produtos com imagem e itens que precisam de revisão."
          />
        ) : fila.erro ? (
          <AvisoErro
            mensagem="Não foi possível carregar os dados das imagens."
            tentarNovamente={fila.tentarDadosNovamente}
          />
        ) : (
          <div className="catalog-summary-grid">
            {resumo.map(([rotulo, valor, progresso]) => (
              <div key={rotulo} className="catalog-summary-card">
                <div className="catalog-summary-card__label">{rotulo}</div>
                <div className="catalog-summary-card__value">{valor.toLocaleString("pt-BR")}</div>
                <span className="catalog-summary-card__bar" aria-hidden="true">
                  <span style={{ width: `${progresso}%` }} />
                </span>
              </div>
            ))}
          </div>
        )}

        {fila.rodando ? (
          <div className="rounded-lg border bg-muted/30 px-4 py-3 text-sm">
            Buscando imagens: <strong>{fila.processados}</strong> de até{" "}
            <strong>{fila.limitePorExecucao}</strong> produtos neste lote
            {fila.escopoExecucao ? (
              <>
                {" "}
                (
                <strong>
                  {descreverSelecao(fila.escopoExecucao.categoria, fila.escopoExecucao.busca)}
                </strong>
                )
              </>
            ) : null}
            .
            {fila.aguardandoSite ? (
              <span className="block text-muted-foreground" role="status">
                O Zaffari limitou os acessos. Aguardando para continuar...
              </span>
            ) : null}
          </div>
        ) : null}

        {!fila.carregando && !fila.erro && fila.totalSemImagem === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <ImageIcon className="size-4" /> Todos os produtos desta seleção já possuem imagem.
          </p>
        ) : null}
      </section>

      <Dialog open={revisaoAberta} onOpenChange={setRevisaoAberta}>
        <DialogContent className="max-h-[88vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Revisar imagens</DialogTitle>
            <DialogDescription>
              Resultados abaixo da confiança automática ficam aqui para sua confirmação. Escolha a
              imagem correta ou descarte o resultado.
            </DialogDescription>
          </DialogHeader>

          {fila.gruposRevisao.length ? (
            <div className="space-y-4">
              {fila.gruposRevisao.map((grupo) => {
                const principal = grupo.candidatos[0];
                if (!principal) return null;
                const avisos = avisosIdentidade(principal.score_details);

                return (
                  <article key={grupo.produto.id} className="rounded-xl border p-4 shadow-card">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-medium">{grupo.produto.description}</h3>
                        <p className="text-xs text-muted-foreground">
                          {grupo.produto.ean
                            ? `EAN ${grupo.produto.ean}`
                            : "Sem EAN público informado"}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void fila.pesquisarNovamente(grupo.produto.id)}
                      >
                        <RotateCcw className="size-4" /> Pesquisar novamente
                      </Button>
                    </div>

                    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
                      <div className="flex min-h-56 items-center justify-center rounded-lg border bg-white p-3">
                        <img
                          src={principal.url}
                          alt={grupo.produto.description}
                          loading="lazy"
                          className="max-h-52 max-w-full object-contain"
                        />
                      </div>

                      <div className="flex min-w-0 flex-col gap-4">
                        <div>
                          <div className="text-sm font-medium">
                            {formatarOrigem(principal.source)}
                          </div>
                          {principal.title ? (
                            <div
                              className="mt-1 text-sm break-words text-muted-foreground"
                              title="Nome com que a imagem foi encontrada"
                            >
                              Encontrada como:{" "}
                              <span className="text-foreground">{principal.title}</span>
                            </div>
                          ) : null}
                          <div className="mt-1 text-sm text-muted-foreground">
                            Confiança:{" "}
                            <strong className="text-foreground">{principal.score}/100</strong>
                          </div>
                          {avisos.length ? (
                            <div className="mt-1 text-sm text-destructive">
                              {avisos.join(" · ")}
                            </div>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => void fila.aprovar(principal)}>
                            <Check className="size-4" /> Aprovar imagem
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void fila.rejeitar(principal)}
                          >
                            <X className="size-4" /> Não serve
                          </Button>
                        </div>

                        {grupo.candidatos.length > 1 ? (
                          <div className="mt-auto">
                            <div className="mb-2 text-xs font-medium text-muted-foreground">
                              Outras opções — clique para aprovar
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {grupo.candidatos.slice(1, 5).map((candidato) => (
                                <button
                                  key={candidato.id}
                                  type="button"
                                  className="group relative flex size-20 items-center justify-center overflow-hidden rounded-md border bg-white p-1"
                                  title={[
                                    formatarOrigem(candidato.source),
                                    `${candidato.score}/100`,
                                    candidato.title,
                                    ...avisosIdentidade(candidato.score_details),
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                  onClick={() => void fila.aprovar(candidato)}
                                >
                                  <img
                                    src={candidato.url}
                                    alt={grupo.produto.description}
                                    loading="lazy"
                                    className="max-h-full max-w-full object-contain"
                                  />
                                  <span className="absolute bottom-0 right-0 bg-background/90 px-1 text-[10px] font-semibold">
                                    {candidato.score}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : fila.atualizandoRevisao ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              Atualizando a lista de revisão...
            </div>
          ) : fila.erro ? (
            <AvisoErro
              mensagem="Não foi possível carregar os dados das imagens."
              tentarNovamente={fila.tentarDadosNovamente}
            />
          ) : (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              Nenhuma imagem aguardando revisão nesta seleção.
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DescartadasAutomaticamente fila={fila} />
    </>
  );
}

/** Imagens que a quarentena tirou da revisão, com o motivo e a volta. */
function DescartadasAutomaticamente({ fila }: Pick<ImagensPendentesProps, "fila">) {
  return (
    <Dialog open={fila.descartadasAbertas} onOpenChange={fila.abrirDescartadas}>
      <DialogContent className="max-h-[88vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Descartadas automaticamente</DialogTitle>
          <DialogDescription>
            Imagens que parecem ser de outro produto. Se alguma estiver certa, devolva para a
            revisão.
          </DialogDescription>
        </DialogHeader>

        {fila.erro ? (
          <AvisoErro
            mensagem="Não foi possível carregar os dados das imagens."
            tentarNovamente={fila.tentarDadosNovamente}
          />
        ) : fila.carregandoDescartadas ? (
          <LoadingState
            className="min-h-32"
            title="Carregando imagens descartadas"
            description="Buscando os produtos desta seleção."
          />
        ) : fila.gruposDescartados.length ? (
          <div className="space-y-4">
            {fila.totalDescartadas > fila.limiteDescartadas ? (
              <p className="text-sm text-muted-foreground">
                Mostrando os primeiros {fila.limiteDescartadas} de{" "}
                {fila.totalDescartadas.toLocaleString("pt-BR")} produtos. Filtre o catálogo para ver
                os demais.
              </p>
            ) : null}
            {fila.gruposDescartados.map(({ produto, candidatos }) => (
              <article key={produto.id} className="rounded-xl border p-4 shadow-card">
                <h3 className="font-medium">{produto.description}</h3>
                <p className="text-xs text-muted-foreground">
                  {produto.ean ? `EAN ${produto.ean}` : "Sem EAN público informado"}
                </p>
                <ul className="mt-4 space-y-3">
                  {candidatos.map((candidato) => (
                    <li key={candidato.id} className="flex flex-wrap items-center gap-4">
                      <div className="flex size-20 shrink-0 items-center justify-center rounded-md border bg-white p-1">
                        <img
                          src={candidato.url}
                          alt={candidato.title ?? produto.description}
                          loading="lazy"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1 text-sm">
                        <div className="font-medium">{formatarOrigem(candidato.source)}</div>
                        {candidato.title ? (
                          <div className="break-words text-muted-foreground">
                            Encontrada como:{" "}
                            <span className="text-foreground">{candidato.title}</span>
                          </div>
                        ) : null}
                        <div className="text-destructive">
                          {motivosQuarentena(candidato.score_details).join(" · ")}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void fila.restaurar(candidato)}
                      >
                        <RotateCcw className="size-4" /> Restaurar para revisão
                      </Button>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            Nenhuma imagem descartada nesta seleção.
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
