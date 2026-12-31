/**
 * Filtros de revisão da tabela de ofertas ("Revisar:").
 *
 * Uma fonte só para a contagem dos botões, o filtro da tabela e o total
 * "precisam de revisão", para os números nunca divergirem.
 *
 * - `sem_imagem`: sem imagem.
 * - `sem_codigo`: nenhum código escolhido.
 * - `com_duvida`: motivo de revisão ou nota abaixo de `NOTA_MINIMA`. Pode
 *   coincidir com "Sem código" (oferta sem marca com várias marcas no
 *   catálogo fica sem código e com dúvida).
 * - `sem_preco_clube`: sem preço promocional; bloqueia a exportação.
 * - `custo_acima`: custo acima do preço Clube sem conferência; bloqueia a
 *   exportação. O botão só aparece quando há algum item (ou está em uso).
 * - `clube_sem_desconto`: preço Clube igual ou maior que o da oferta. Não
 *   bloqueia a exportação; o botão só aparece quando há algum item (ou está em
 *   uso).
 * - `verificar_leitura`: a linha parece mal lida da planilha (Clube fora de
 *   30%–100% do normal, nome de uma palavra ou com preço dentro, limite
 *   estranho). Não bloqueia a exportação; o botão só aparece quando há algum
 *   item (ou está em uso).
 *
 * - `match_desatualizado`: o nome mudou depois dos códigos. Não bloqueia a
 *   exportação; o botão só aparece quando há algum item (ou está em uso). Sai ao
 *   reprocessar o match, ao marcar ou confirmar códigos e ao manter os atuais;
 *   uma confirmação anterior à troca do nome não o libera.
 *
 * "Revisado manualmente" libera os avisos (imagem, código, dúvida, Clube sem
 * desconto e leitura), mas não os bloqueios
 * de exportação: só a correção da planilha ou a conferência do custo liberam.
 */
import { situacaoPrecoClube } from "./precos";
import { custoAcimaDoClube, semPrecoClube, type Oferta } from "./processar-ofertas";
import { matchDesatualizado } from "./reprocessar-match";
import { precisaVerificarLeitura, type ItemLeitura } from "./verificar-leitura";

/**
 * Nota mínima do cruzamento para a oferta não cair em "Com dúvida" e contar
 * como correspondida. Era o campo "Sensibilidade" da tela (padrão 0,55); o
 * campo saiu da interface e o valor ficou fixo.
 */
export const NOTA_MINIMA = 0.55;

export type MotivoPendencia =
  | "sem_imagem"
  | "sem_codigo"
  | "com_duvida"
  | "sem_preco_clube"
  | "custo_acima"
  | "clube_sem_desconto"
  | "verificar_leitura"
  | "match_desatualizado";

export type FiltroPendencia = "todas" | MotivoPendencia;

type ItemPendencia = Pick<
  Oferta,
  | "codigos"
  | "preco"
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
> &
  Partial<ItemLeitura> &
  Pick<Oferta, "nomeDosCodigos">;

export type MotivosPendencia = Record<MotivoPendencia, boolean>;

export function motivosPendencia(item: ItemPendencia, notaMinima: number): MotivosPendencia {
  const livre = !item.revisadoManualmente;
  const codigoLivre = livre && !item.codigoRevisadoManualmente;
  return {
    sem_imagem: livre && !item.imagemRevisadaManualmente && !item.imagem?.trim(),
    sem_codigo: codigoLivre && !item.codigos.length,
    com_duvida: codigoLivre && (Boolean(item.motivoRevisao) || item.nota < notaMinima),
    sem_preco_clube: semPrecoClube(item),
    custo_acima: custoAcimaDoClube(item),
    clube_sem_desconto: livre && situacaoPrecoClube(item) !== null,
    verificar_leitura:
      livre && item.nome !== undefined && precisaVerificarLeitura(item as ItemLeitura),
    match_desatualizado:
      item.nome !== undefined && matchDesatualizado({ ...item, nome: item.nome }),
  };
}

export function precisaRevisao(item: ItemPendencia, notaMinima: number): boolean {
  return Object.values(motivosPendencia(item, notaMinima)).some(Boolean);
}

export function correspondeFiltro(
  item: ItemPendencia,
  filtro: FiltroPendencia,
  notaMinima: number,
): boolean {
  if (filtro === "todas") return true;
  return motivosPendencia(item, notaMinima)[filtro];
}

export interface OpcaoFiltro {
  valor: FiltroPendencia;
  rotulo: string;
  total: number;
}

const OPCOES: ReadonlyArray<Omit<OpcaoFiltro, "total">> = [
  { valor: "todas", rotulo: "Todas" },
  { valor: "sem_imagem", rotulo: "Sem imagem" },
  { valor: "sem_codigo", rotulo: "Sem código" },
  { valor: "com_duvida", rotulo: "Com dúvida" },
  { valor: "sem_preco_clube", rotulo: "Sem preço clube" },
  { valor: "custo_acima", rotulo: "Custo acima do Clube" },
  { valor: "clube_sem_desconto", rotulo: "Clube sem desconto" },
  { valor: "verificar_leitura", rotulo: "Verificar leitura" },
  { valor: "match_desatualizado", rotulo: "Match desatualizado" },
];

/** Nomes das pendências da oferta, iguais aos dos botões de filtro. */
export function rotulosPendencia(motivos: MotivosPendencia): string[] {
  return OPCOES.filter(({ valor }) => valor !== "todas" && motivos[valor]).map(
    ({ rotulo }) => rotulo,
  );
}

/** Filtros que só aparecem quando têm item (ou estão em uso). */
const SO_COM_ITENS: ReadonlySet<FiltroPendencia> = new Set([
  "custo_acima",
  "clube_sem_desconto",
  "verificar_leitura",
  "match_desatualizado",
]);

/**
 * Botões do filtro com as contagens. Todos aparecem sempre, mesmo zerados,
 * exceto os de `SO_COM_ITENS`, que só aparecem quando há item nessa situação (ou quando são o filtro em uso).
 */
export function opcoesFiltro(
  ofertas: readonly ItemPendencia[],
  notaMinima: number,
  filtroAtual: FiltroPendencia,
): OpcaoFiltro[] {
  const totais: Record<FiltroPendencia, number> = {
    todas: ofertas.length,
    sem_imagem: 0,
    sem_codigo: 0,
    com_duvida: 0,
    sem_preco_clube: 0,
    custo_acima: 0,
    clube_sem_desconto: 0,
    verificar_leitura: 0,
    match_desatualizado: 0,
  };
  for (const item of ofertas) {
    const motivos = motivosPendencia(item, notaMinima);
    for (const motivo of Object.keys(motivos) as MotivoPendencia[]) {
      if (motivos[motivo]) totais[motivo]++;
    }
  }
  return OPCOES.map((opcao) => ({ ...opcao, total: totais[opcao.valor] })).filter(
    (opcao) => !SO_COM_ITENS.has(opcao.valor) || opcao.total > 0 || filtroAtual === opcao.valor,
  );
}
