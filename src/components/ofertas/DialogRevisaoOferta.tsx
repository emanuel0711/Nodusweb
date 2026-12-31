/**
 * Modal de conferência de uma oferta: informações do item, códigos
 * compatíveis (marcar e confirmar), nome editável, imagem e aviso de custo.
 *
 * Usado pela aba Ofertas e pela aba Reativação (planilha de sexta enviada
 * direto lá). Cada tela entrega a lista, o item aberto e as ações de edição;
 * as regras de revisão (códigos alterados voltam para revisão, escolha
 * manual, confirmação) são as mesmas nas duas.
 */
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ImageIcon } from "lucide-react";
import { Info } from "@/components/Info";
import { AvisoMatchDesatualizado } from "@/components/ofertas/AvisoMatchDesatualizado";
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
import {
  ATRIBUTO_CAMPO_TITULO,
  TituloEditavelOferta,
} from "@/components/ofertas/TituloEditavelOferta";
import { ROTULOS_AGRUPAMENTO } from "@/modules/ofertas/agrupamento-oferta";
import { aplicarEscolhaManual, motivosVisiveis } from "@/modules/ofertas/decisoes-manuais";
import { precisaRevisao } from "@/modules/ofertas/pendencias";
import { AVISOS_PRECO_CLUBE, formatarPreco, situacaoPrecoClube } from "@/modules/ofertas/precos";
import {
  acharOferta,
  custoAcimaDoClube,
  itensComCustoAcimaDoClube,
  MOTIVO_CODIGOS_ALTERADOS,
  mudancaComRevisao,
  nomeExibido,
  type Oferta,
} from "@/modules/ofertas/processar-ofertas";
import { useDescricoesDoCatalogo } from "@/modules/ofertas/use-descricoes-catalogo";
import { useSugestoesDoNomeEditado } from "@/modules/ofertas/use-sugestoes-nome-editado";
import {
  resumirProdutosEncontrados,
  variedadesDasDescricoes,
} from "@/modules/ofertas/variantes-vinculadas";
import { motivosLeitura } from "@/modules/ofertas/verificar-leitura";

export interface PropsDialogRevisaoOferta {
  /** Item aberto no modal (cópia com os mapas do catálogo), ou `null` para fechado. */
  modalVisualizacao: Oferta | null;
  setModalVisualizacao: (oferta: Oferta | null) => void;
  /** Lista da tela: acha o item aberto e navega entre as pendências. */
  ofertas: Oferta[];
  alterar: (alvo: Oferta, mudanca: Partial<Oferta>) => void;
  /** Devolve `false` quando o nome digitado é recusado (vazio). */
  renomear: (alvo: Oferta, digitado: string) => boolean;
  notaMinima: number;
  selecaoExpandida: boolean;
  setSelecaoExpandida: (expandida: boolean) => void;
  conferirCustoDaOferta: (alvo: Oferta) => void;
  /** Ações do match desatualizado. Sem elas (Reativação), o aviso não aparece. */
  reprocessar?: (alvo: Oferta) => void;
  manterCodigos?: (alvo: Oferta) => void;
  /** Texto abaixo do título. */
  descricao?: string;
}

export function DialogRevisaoOferta({
  modalVisualizacao,
  setModalVisualizacao,
  ofertas,
  alterar,
  renomear,
  notaMinima,
  selecaoExpandida,
  setSelecaoExpandida,
  conferirCustoDaOferta,
  reprocessar,
  manterCodigos,
  descricao = "Conferência completa do item importado.",
}: PropsDialogRevisaoOferta) {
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
  const situacaoClube = modalVisualizacao ? situacaoPrecoClube(modalVisualizacao) : null;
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
      nomeDosCodigos: nomeExibido(modalVisualizacao),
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
    const nomeDosCodigos = nomeExibido(modalVisualizacao);
    const confirmacao = selecaoExpandida
      ? {
          nomeDosCodigos,
          codigoRevisadoManualmente: true,
          codigos: [...modalVisualizacao.codigos],
        }
      : {
          nomeDosCodigos,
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
              <DialogDescription>{descricao}</DialogDescription>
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
        {ofertaDoModal && reprocessar && manterCodigos ? (
          <AvisoMatchDesatualizado
            oferta={ofertaDoModal}
            reprocessar={reprocessar}
            manterCodigos={manterCodigos}
          />
        ) : null}
        {modalVisualizacao && selecaoExpandida ? (
          <div data-mov="surgir" className="rounded-md border p-3 text-sm">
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
                          <span className="rounded-full bg-primary/10 px-1.5 text-[11px] text-primary-text">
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
                    da oferta só mudam se você marcar{reprocessar ? " ou reprocessar o match" : ""}.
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
                <div className="sm:col-span-2 rounded-md bg-warn p-3 text-warn-foreground">
                  Não foi possível carregar o catálogo para procurar o nome editado.
                </div>
              ) : null}
              {modalVisualizacao.motivoRevisao && (
                <div className="sm:col-span-2 rounded-md bg-warn p-3 text-warn-foreground">
                  {modalVisualizacao.motivoRevisao}
                </div>
              )}
              {!modalVisualizacao.revisadoManualmente &&
              motivosLeitura(modalVisualizacao).length ? (
                <div
                  className="sm:col-span-2 rounded-md bg-warn p-3 text-warn-foreground"
                  data-testid="motivos-leitura"
                >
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
              <Info
                label="Preço clube"
                value={
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {modalVisualizacao.precoClube ?? "—"}
                    {situacaoClube ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full bg-warn px-2 py-0.5 text-xs text-warn-foreground"
                        data-testid="aviso-preco-clube"
                      >
                        <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                        {AVISOS_PRECO_CLUBE[situacaoClube].completo}
                      </span>
                    ) : null}
                  </span>
                }
              />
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
        Preço Clube: {formatarPreco(oferta.precoClube)}. A oferta só pode ser exportada depois que o
        custo for conferido.
      </p>
      <ul className="mt-2 space-y-1 text-xs">
        {itens.map((item) => (
          <li key={item.codigo} className="break-words">
            {item.nome} ({item.codigo}): custo {formatarPreco(item.custo)}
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
