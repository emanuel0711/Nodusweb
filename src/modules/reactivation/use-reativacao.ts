/**
 * Estado da aba Reativação: a planilha de sexta/sábado (enviada aqui ou o
 * rascunho ativo de Ofertas), o lote de campanhas e as decisões manuais
 * (salvos no navegador, por usuário), e os arquivos de saída. A lógica de
 * leitura, cruzamento e preço fica nas funções puras do módulo; aqui só há
 * estado de tela.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { confirmar } from "@/components/confirmar";
import { carregarTodosProdutos } from "@/modules/catalogo/catalogo";
import { useCarrosseis } from "@/modules/ofertas/use-carrosseis";
import { NOTA_MINIMA } from "@/modules/ofertas/pendencias";
import {
  conferirCusto as conferirCustoDaOferta,
  nomeExibido,
  renomearOferta,
  type Oferta,
} from "@/modules/ofertas/processar-ofertas";
import { lerRascunho, type Rascunho } from "@/modules/ofertas/use-ofertas";
import { carregarSobDemanda } from "@/modules/planilhas/carregar-sob-demanda";
import { lerPerfisLayout } from "@/modules/planilhas/ingestao";
import { criarEscopoOfertas } from "@/shared/armazenamento-ofertas";
import { baixarPlanilha } from "@/shared/baixar-planilha";
import { dataHoraParaClube } from "@/shared/data-hora";
import {
  ESTADO_INICIAL,
  itensDoRascunho,
  juntarAoLote,
  lerEstadoReativacao,
  salvarEstadoReativacao,
  type EstadoReativacao,
} from "./estado-reativacao";
import {
  ROTULOS_STATUS,
  linhaExportavel,
  linhaParaExportar,
  motivoBloqueioReativacao,
  resumoForaDaExportacao,
} from "./exportar-reativacao";
import { lerArquivoCampanha, registrosDoLote } from "./ler-campanhas";
import { aplicarRevisaoNoItem, itemComMapasDoCatalogo, lerPlanilhaSexta } from "./ler-sexta";
import {
  DECISOES_VAZIAS,
  confirmarCodigo,
  conferirCustoDaLinha,
  contarPendentes,
  contarStatus,
  desfazerEscolha,
  escolherRegistro,
  itemParaRevisao,
  marcarTratado,
  montarReativacao,
  usoDosRegistros,
} from "./montar-reativacao";
import type {
  ArquivoCampanha,
  FonteSexta,
  ItemOfertaSexta,
  LinhaReativacao,
  StatusReativacao,
} from "./tipos";

const NOME_ARQUIVO_CLUBE = "reativacao para o clube.xlsx";
const NOME_RELATORIO = "relatorio da reativacao.xlsx";

/** "Não foi possível <ação>: <motivo>", ou só a ação quando o erro não traz mensagem. */
function mensagemDeFalha(acao: string, erro: unknown): string {
  return erro instanceof Error && erro.message
    ? `Não foi possível ${acao}: ${erro.message}`
    : `Não foi possível ${acao}.`;
}

/** Itens da sexta conforme a fonte escolhida. */
function itensDaFonte(fonte: FonteSexta | null, rascunho: Rascunho | null): ItemOfertaSexta[] {
  if (!fonte) return [];
  if (fonte.tipo === "arquivo") return fonte.itens;
  return itensDoRascunho(rascunho);
}

function nomeDaFonte(fonte: FonteSexta | null, rascunho: Rascunho | null): string {
  if (!fonte) return "";
  if (fonte.tipo === "arquivo") return fonte.nomeArquivo;
  return rascunho?.nomeArquivo ?? "";
}

export function useReativacao(usuarioId: string) {
  const escopo = useMemo(
    () => criarEscopoOfertas(usuarioId, window.localStorage, window.sessionStorage),
    [usuarioId],
  );
  const { carrosseis } = useCarrosseis(escopo);
  // O rascunho de Ofertas (a planilha ativa) é lido depois da montagem, e não
  // no primeiro render: vindo pelo menu, a aba Ofertas só grava o rascunho
  // pendente ao desmontar, o que acontece depois do primeiro render desta tela.
  // `undefined` = ainda não lido.
  const [rascunho, setRascunho] = useState<Rascunho | null | undefined>(undefined);
  useEffect(() => {
    setRascunho(lerRascunho(escopo));
  }, [escopo]);
  const leituraInicial = useRef(lerEstadoReativacao(escopo));
  const [estado, setEstado] = useState<EstadoReativacao>(() =>
    leituraInicial.current.tipo === "lido" ? leituraInicial.current.estado : ESTADO_INICIAL,
  );
  const itens = useMemo(
    () => itensDaFonte(estado.fonteSexta, rascunho ?? null),
    [estado.fonteSexta, rascunho],
  );
  const [lendoArquivos, setLendoArquivos] = useState(false);
  const [lendoSexta, setLendoSexta] = useState(false);
  const montado = useRef(true);
  useEffect(
    () => () => {
      montado.current = false;
    },
    [],
  );

  useEffect(() => {
    if (leituraInicial.current.tipo === "invalido")
      toast.warning(
        "O lote salvo da Reativação estava ilegível e foi descartado. Carregue as planilhas de novo.",
      );
  }, []);

  useEffect(() => {
    try {
      salvarEstadoReativacao(escopo, estado);
    } catch {
      toast.error("Não foi possível salvar a Reativação neste navegador (espaço cheio?).");
    }
  }, [escopo, estado]);

  const registros = useMemo(() => registrosDoLote(estado.arquivos), [estado.arquivos]);
  const linhas = useMemo(
    () => montarReativacao(itens, registros, estado.decisoes),
    [itens, registros, estado.decisoes],
  );
  const contagem = useMemo(() => contarStatus(linhas), [linhas]);
  const pendentes = useMemo(() => contarPendentes(linhas), [linhas]);
  const usoDoLote = useMemo(() => usoDosRegistros(linhas), [linhas]);

  function alterar(parcial: Partial<EstadoReativacao>) {
    setEstado((atual) => ({ ...atual, ...parcial }));
  }

  async function carregarArquivos(arquivos: File[]) {
    if (!arquivos.length || lendoArquivos) return;
    setLendoArquivos(true);
    try {
      const perfis = lerPerfisLayout(escopo);
      const lidos: ArquivoCampanha[] = [];
      for (const arquivo of arquivos) lidos.push(await lerArquivoCampanha(arquivo, perfis));
      if (!montado.current) return;
      setEstado((atual) => ({ ...atual, arquivos: juntarAoLote(atual.arquivos, lidos) }));
      const naoLidos = lidos.filter((arquivo) => arquivo.situacao === "nao_lido").length;
      if (naoLidos)
        toast.warning(`${naoLidos} arquivo(s) não lido(s). Veja o motivo na lista do lote.`);
      else toast.success(`${lidos.length} arquivo(s) lido(s).`);
    } catch (erro) {
      if (montado.current) toast.error(mensagemDeFalha("ler as planilhas", erro));
    } finally {
      if (montado.current) setLendoArquivos(false);
    }
  }

  /**
   * Troca a fonte dos itens da sexta. As decisões (escolhas, tratados, custos
   * e códigos conferidos) são do item da planilha anterior e saem junto: os
   * ids mudam e uma decisão antiga nunca deve cair num item novo.
   */
  function trocarFonte(fonteSexta: FonteSexta | null) {
    setEstado((atual) => ({ ...atual, fonteSexta, decisoes: DECISOES_VAZIAS }));
  }

  async function carregarSexta(arquivo: File) {
    if (lendoSexta) return;
    setLendoSexta(true);
    try {
      const catalogo = await carregarTodosProdutos();
      const leitura = await lerPlanilhaSexta(arquivo, lerPerfisLayout(escopo), catalogo);
      if (!montado.current) return;
      if (leitura.tipo === "nao_lida") {
        toast.error(`${leitura.nomeArquivo}: ${leitura.motivo}`);
        return;
      }
      trocarFonte({ tipo: "arquivo", nomeArquivo: leitura.nomeArquivo, itens: leitura.itens });
      toast.success(`${leitura.itens.length} item(ns) lido(s) de ${leitura.nomeArquivo}.`);
    } catch (erro) {
      if (montado.current) toast.error(mensagemDeFalha("ler a planilha", erro));
    } finally {
      if (montado.current) setLendoSexta(false);
    }
  }

  function usarPlanilhaDeOfertas() {
    trocarFonte({ tipo: "ofertas" });
  }

  function removerSexta() {
    trocarFonte(null);
  }

  function confirmarCodigoDoItem(item: ItemOfertaSexta) {
    setEstado((atual) => ({ ...atual, decisoes: confirmarCodigo(atual.decisoes, item) }));
  }

  function removerArquivo(nomeArquivo: string) {
    setEstado((atual) => ({
      ...atual,
      arquivos: atual.arquivos.filter((arquivo) => arquivo.nomeArquivo !== nomeArquivo),
    }));
  }

  function escolher(idItem: string, idRegistro: string) {
    setEstado((atual) => ({
      ...atual,
      decisoes: escolherRegistro(atual.decisoes, idItem, idRegistro),
    }));
  }

  function desfazer(idItem: string) {
    setEstado((atual) => ({ ...atual, decisoes: desfazerEscolha(atual.decisoes, idItem) }));
  }

  function alternarTratado(idItem: string, tratado: boolean) {
    setEstado((atual) => ({ ...atual, decisoes: marcarTratado(atual.decisoes, idItem, tratado) }));
  }

  function conferirCusto(linha: LinhaReativacao) {
    setEstado((atual) => ({ ...atual, decisoes: conferirCustoDaLinha(atual.decisoes, linha) }));
  }

  // Modal de revisão de Ofertas, só para a planilha enviada aqui: com a fonte
  // "aba Ofertas" o item é do rascunho de lá, e a revisão é feita lá.
  const [itemEmRevisao, setItemEmRevisao] = useState<ItemOfertaSexta | null>(null);
  const [selecaoExpandida, setSelecaoExpandida] = useState(false);
  const podeRevisarCodigos = estado.fonteSexta?.tipo === "arquivo";

  /**
   * Abre o item no modal (ou troca de item pela navegação do modal). O estado
   * salvo não guarda os códigos compatíveis; eles são refeitos com o catálogo.
   * O mesmo item (cópia atualizada pelo próprio modal) é aceito como veio.
   */
  async function abrirRevisao(alvo: Oferta | null) {
    if (!alvo) {
      setItemEmRevisao(null);
      setSelecaoExpandida(false);
      return;
    }
    if (alvo.id && alvo.id === itemEmRevisao?.id) {
      setItemEmRevisao({ ...alvo, id: alvo.id });
      return;
    }
    const linha = linhas.find((candidata) => candidata.item.id === alvo.id);
    if (!linha || !podeRevisarCodigos) return;
    let catalogo;
    try {
      catalogo = await carregarTodosProdutos();
    } catch {
      toast.error("Não foi possível carregar o catálogo para revisar os códigos.");
      return;
    }
    if (!montado.current) return;
    setItemEmRevisao(itemComMapasDoCatalogo(itemParaRevisao(linha, estado.decisoes), catalogo));
  }

  /** Troca um item da planilha de sexta enviada aqui, achado pelo id. */
  function trocarItemDaSexta(id: string, trocar: (item: ItemOfertaSexta) => ItemOfertaSexta) {
    setEstado((atual) => {
      const fonte = atual.fonteSexta;
      if (fonte?.tipo !== "arquivo") return atual;
      return {
        ...atual,
        fonteSexta: {
          ...fonte,
          itens: fonte.itens.map((item) => (item.id === id ? trocar(item) : item)),
        },
      };
    });
  }

  function alterarItem(alvo: Oferta, mudanca: Partial<Oferta>) {
    if (!alvo.id) return;
    const custoPorCodigo = itemEmRevisao?.id === alvo.id ? itemEmRevisao.custoPorCodigo : {};
    trocarItemDaSexta(alvo.id, (item) => aplicarRevisaoNoItem(item, mudanca, custoPorCodigo));
  }

  function renomearItem(alvo: Oferta, digitado: string): boolean {
    // Esta aba não refaz o match: aqui o nome editado só muda o que é exportado.
    const renomear = (item: Oferta) => {
      const renomeada = renomearOferta(item, digitado);
      return renomeada && { ...renomeada, nomeDosCodigos: nomeExibido(renomeada) };
    };
    const renomeado = renomear(alvo);
    if (!renomeado || !alvo.id) {
      toast.error("O nome da oferta não pode ficar vazio.");
      return false;
    }
    trocarItemDaSexta(alvo.id, (item) => {
      const salvo = renomear(item);
      return salvo ? { ...salvo, id: item.id } : item;
    });
    setItemEmRevisao((aberto) =>
      aberto && aberto.id === alvo.id ? { ...renomeado, id: aberto.id } : aberto,
    );
    return true;
  }

  /** "Custo conferido" do modal: a mesma conferência da linha, pelo preço da campanha. */
  function conferirCustoDoItem(alvo: Oferta) {
    const linha = linhas.find((candidata) => candidata.item.id === alvo.id);
    if (!linha) return;
    conferirCusto(linha);
    setItemEmRevisao((aberto) =>
      aberto && aberto.id === alvo.id
        ? { ...conferirCustoDaOferta(aberto), id: aberto.id }
        : aberto,
    );
  }

  /** Propriedades do modal de revisão de Ofertas (`DialogRevisaoOferta`). */
  const revisao = {
    modalVisualizacao: itemEmRevisao,
    setModalVisualizacao: (oferta: Oferta | null) => void abrirRevisao(oferta),
    ofertas: itens,
    alterar: alterarItem,
    renomear: renomearItem,
    notaMinima: NOTA_MINIMA,
    selecaoExpandida,
    setSelecaoExpandida,
    conferirCustoDaOferta: conferirCustoDoItem,
    descricao:
      "Conferência do item da sexta. Preço e preço Clube são os da campanha, quando já escolhida.",
  };

  const campos = {
    carrossel: estado.carrossel,
    ativarEm: estado.ativarEm,
    inativarEm: estado.inativarEm,
  };
  const bloqueioExportacao = motivoBloqueioReativacao(linhas, campos);

  async function exportar(): Promise<boolean> {
    if (bloqueioExportacao) {
      toast.error(bloqueioExportacao);
      return false;
    }
    const fora = resumoForaDaExportacao(linhas);
    const itensFora = (Object.entries(fora) as [StatusReativacao, number][]).map(
      ([status, total]) => `${ROTULOS_STATUS[status]}: ${total}`,
    );
    const exportaveis = linhas.filter(linhaExportavel);
    if (itensFora.length) {
      const seguir = await confirmar({
        titulo: `Exportar ${exportaveis.length} item(ns) para o Clube?`,
        descricao: "Estes itens ficam fora do arquivo:",
        itens: itensFora,
        confirmar: "Exportar",
      });
      if (!seguir) return false;
    }
    try {
      const { gerarPlanilhaDoClube } = await carregarSobDemanda(
        () => import("@/modules/planilhas/planilha"),
      );
      if (!montado.current) return false;
      baixarPlanilha(
        gerarPlanilhaDoClube(exportaveis.map(linhaParaExportar), {
          carrossel: estado.carrossel,
          ativarEm: dataHoraParaClube(estado.ativarEm),
          inativarEm: dataHoraParaClube(estado.inativarEm),
        }),
        NOME_ARQUIVO_CLUBE,
      );
    } catch (erro) {
      if (montado.current) toast.error(mensagemDeFalha("gerar o arquivo do Clube", erro));
      return false;
    }
    toast.success(`Arquivo do Clube gerado com ${exportaveis.length} item(ns).`);
    return true;
  }

  async function baixarRelatorio(): Promise<void> {
    try {
      const { gerarRelatorioReativacao } = await carregarSobDemanda(
        () => import("./relatorio-reativacao"),
      );
      if (!montado.current) return;
      baixarPlanilha(gerarRelatorioReativacao(linhas), NOME_RELATORIO);
    } catch (erro) {
      if (montado.current) toast.error(mensagemDeFalha("gerar o relatório", erro));
    }
  }

  return {
    carregandoSexta: rascunho === undefined,
    fonteSexta: estado.fonteSexta,
    nomeArquivoSexta: nomeDaFonte(estado.fonteSexta, rascunho ?? null),
    /** Rascunho de Ofertas disponível como fonte alternativa (nome e itens). */
    rascunhoDeOfertas: rascunho?.ofertas.length
      ? { nomeArquivo: rascunho.nomeArquivo, totalItens: rascunho.ofertas.length }
      : null,
    lendoSexta,
    carregarSexta,
    usarPlanilhaDeOfertas,
    removerSexta,
    confirmarCodigoDoItem,
    podeRevisarCodigos,
    abrirRevisao: (item: ItemOfertaSexta) => void abrirRevisao(item),
    revisao,
    itens,
    arquivos: estado.arquivos,
    linhas,
    contagem,
    pendentes,
    usoDoLote,
    lendoArquivos,
    carregarArquivos,
    removerArquivo,
    escolher,
    desfazer,
    alternarTratado,
    conferirCusto,
    carrossel: estado.carrossel,
    setCarrossel: (carrossel: string) => alterar({ carrossel }),
    ativarEm: estado.ativarEm,
    setAtivarEm: (ativarEm: string) => alterar({ ativarEm }),
    inativarEm: estado.inativarEm,
    setInativarEm: (inativarEm: string) => alterar({ inativarEm }),
    carrosseis,
    bloqueioExportacao,
    exportar,
    baixarRelatorio,
  };
}

/** Tudo o que a tela da Reativação recebe do hook. */
export type TelaReativacao = ReturnType<typeof useReativacao>;
