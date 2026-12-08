/**
 * Filtros de revisão da tabela de ofertas ("Revisar:").
 *
 * Uma fonte só para a contagem dos botões, o filtro da tabela e o total
 * "precisam de revisão", para os números nunca divergirem. São três motivos:
 *
 * - `codigo`: sem código, código com dúvida (motivo de revisão) ou nota abaixo
 *   da sensibilidade. Antes eram "Sem código" e "Com dúvida": as duas pedem a
 *   mesma ação (escolher o código na seta) e o item sem código quase sempre
 *   também tem motivo de revisão.
 * - `imagem`: sem imagem.
 * - `exportacao`: bloqueia o arquivo do Clube até corrigir (sem preço
 *   promocional) ou conferir (custo acima do preço Clube). Antes eram
 *   "Sem preço clube" e "Custo acima do Clube"; a linha continua dizendo qual é.
 *
 * Os bloqueios de exportação não somem com "revisado manualmente": só a
 * correção da planilha ou a conferência do custo liberam.
 */
import { custoAcimaDoClube, semPrecoClube, type Oferta } from "./processar-ofertas";

export type FiltroPendencia = "todas" | "pendentes" | "codigo" | "imagem" | "exportacao";

type ItemPendencia = Pick<
  Oferta,
  | "codigos"
  | "precoClube"
  | "custoPorCodigo"
  | "nomesPorCodigo"
  | "custoConferido"
  | "revisadoManualmente"
  | "codigoRevisadoManualmente"
  | "imagemRevisadaManualmente"
  | "imagem"
  | "motivoRevisao"
  | "nota"
>;

export interface MotivosPendencia {
  codigo: boolean;
  imagem: boolean;
  exportacao: boolean;
}

export function motivosPendencia(item: ItemPendencia, notaMinima: number): MotivosPendencia {
  const exportacao = semPrecoClube(item) || custoAcimaDoClube(item);
  if (item.revisadoManualmente) return { codigo: false, imagem: false, exportacao };
  return {
    codigo:
      !item.codigoRevisadoManualmente &&
      (!item.codigos.length || Boolean(item.motivoRevisao) || item.nota < notaMinima),
    imagem: !item.imagemRevisadaManualmente && !item.imagem?.trim(),
    exportacao,
  };
}

export function precisaRevisao(item: ItemPendencia, notaMinima: number): boolean {
  const motivos = motivosPendencia(item, notaMinima);
  return motivos.codigo || motivos.imagem || motivos.exportacao;
}

export function correspondeFiltro(
  item: ItemPendencia,
  filtro: FiltroPendencia,
  notaMinima: number,
): boolean {
  if (filtro === "todas") return true;
  if (filtro === "pendentes") return precisaRevisao(item, notaMinima);
  return motivosPendencia(item, notaMinima)[filtro];
}

export interface OpcaoFiltro {
  valor: FiltroPendencia;
  rotulo: string;
  total: number;
  dica: string;
}

const OPCOES: ReadonlyArray<Omit<OpcaoFiltro, "total">> = [
  { valor: "todas", rotulo: "Todas", dica: "Todas as ofertas da planilha." },
  {
    valor: "pendentes",
    rotulo: "Pendentes",
    dica: "Tudo que precisa de revisão antes de exportar.",
  },
  {
    valor: "codigo",
    rotulo: "Código",
    dica: "Sem código, código com dúvida ou abaixo da sensibilidade. Use a seta para escolher.",
  },
  { valor: "imagem", rotulo: "Imagem", dica: "Ofertas sem imagem." },
  {
    valor: "exportacao",
    rotulo: "Preço ou custo",
    dica: "Bloqueiam o arquivo do Clube: sem preço promocional (linha vermelha) ou custo acima do preço Clube sem conferência.",
  },
];

/**
 * Botões do filtro com as contagens. Esconde os motivos zerados, salvo o
 * filtro em uso, para a barra mostrar só o que ainda tem trabalho. "Todas" e
 * "Pendentes" ficam sempre.
 */
export function opcoesFiltro(
  ofertas: readonly ItemPendencia[],
  notaMinima: number,
  filtroAtual: FiltroPendencia,
): OpcaoFiltro[] {
  const totais: Record<FiltroPendencia, number> = {
    todas: ofertas.length,
    pendentes: 0,
    codigo: 0,
    imagem: 0,
    exportacao: 0,
  };
  for (const item of ofertas) {
    const motivos = motivosPendencia(item, notaMinima);
    if (motivos.codigo || motivos.imagem || motivos.exportacao) totais.pendentes++;
    if (motivos.codigo) totais.codigo++;
    if (motivos.imagem) totais.imagem++;
    if (motivos.exportacao) totais.exportacao++;
  }
  return OPCOES.map((opcao) => ({ ...opcao, total: totais[opcao.valor] })).filter(
    (opcao) =>
      opcao.valor === "todas" ||
      opcao.valor === "pendentes" ||
      opcao.valor === filtroAtual ||
      opcao.total > 0,
  );
}
