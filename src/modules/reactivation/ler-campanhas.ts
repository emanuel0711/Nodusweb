/**
 * Leitura do lote de planilhas de campanha do Clube.
 *
 * Passa pelo mesmo caminho da aba Ofertas (`lerMatrizPlanilha` -> detecção
 * de layout -> títulos de seção) e lê nome, preços e limite com as mesmas
 * colunas de `cruzarOferta` (`lerCamposDaLinha`). Nada é cruzado com o
 * catálogo aqui: o código do produto vem do item da sexta, que já passou
 * pelo cruzamento na aba Ofertas.
 *
 * Layout que a detecção não reconhece com segurança não abre o diálogo de
 * mapeamento nesta aba: o arquivo fica "não lido", com o motivo. Mapeado uma
 * vez na aba Ofertas com "Lembrar", ele passa a ser lido aqui também.
 */
import { lerCamposDaLinha, camposLidosPeloLeitorAtual } from "@/modules/ofertas/processar-ofertas";
import { carregarSobDemanda } from "@/modules/planilhas/carregar-sob-demanda";
import {
  aplicarMapeamento,
  detectarLayoutOfertas,
  separarCabecalhosDeSecao,
  type LeituraParaIngestao,
  type PerfilLayout,
} from "@/modules/planilhas/ingestao";
import type { LinhaPlanilha } from "@/modules/planilhas/campos";
import type { ArquivoCampanha, RegistroCampanha } from "./tipos";

export const MOTIVO_LAYOUT_NAO_RECONHECIDO =
  'Colunas não reconhecidas com segurança. Importe este arquivo uma vez na aba Ofertas, mapeie as colunas com "Lembrar" e carregue de novo aqui.';
export const MOTIVO_SEM_PRODUTOS = "A planilha não tem linhas de produto.";

/** Linhas de produto da planilha, ou `null` quando o layout pede mapeamento manual. */
export function linhasDoLayout(
  leitura: LeituraParaIngestao,
  perfis: PerfilLayout[],
): LinhaPlanilha[] | null {
  const deteccao = detectarLayoutOfertas(leitura, perfis, camposLidosPeloLeitorAtual);
  if (deteccao.tipo === "padrao") return leitura.linhas;
  if (deteccao.tipo === "ambiguo") return null;
  return aplicarMapeamento(leitura, deteccao.mapeamento);
}

/** Transforma as linhas já resolvidas em registros (função pura, testável sem arquivo). */
function registrosDasLinhas(
  nomeArquivo: string,
  linhasResolvidas: readonly LinhaPlanilha[],
): Pick<ArquivoCampanha, "registros" | "linhasIgnoradas"> {
  const { linhas } = separarCabecalhosDeSecao(linhasResolvidas);
  const registros: RegistroCampanha[] = [];
  let linhasIgnoradas = linhasResolvidas.length - linhas.length;
  for (const linha of linhas) {
    const campos = lerCamposDaLinha(linha);
    if (!campos.nome) {
      linhasIgnoradas++;
      continue;
    }
    const ordemNoArquivo = registros.length + 1;
    registros.push({
      id: `${nomeArquivo}#${ordemNoArquivo}`,
      nomeArquivo,
      ordemNoArquivo,
      descricao: campos.nome,
      precoNormal: campos.preco,
      precoClube: campos.precoClube,
      limiteBruto: campos.limiteBruto,
    });
  }
  return { registros, linhasIgnoradas };
}

/** Lê um arquivo do lote. Erro de leitura (arquivo corrompido, grande demais) vira "não lido". */
export async function lerArquivoCampanha(
  arquivo: File,
  perfis: PerfilLayout[] = [],
): Promise<ArquivoCampanha> {
  const naoLido = (motivo: string): ArquivoCampanha => ({
    nomeArquivo: arquivo.name,
    situacao: "nao_lido",
    motivo,
    registros: [],
    linhasIgnoradas: 0,
  });
  // Fora do try: falha ao baixar o leitor não é defeito do arquivo, e quem chama avisa.
  const { lerMatrizPlanilha } = await carregarSobDemanda(
    () => import("@/modules/planilhas/planilha"),
  );
  let leitura: LeituraParaIngestao;
  try {
    leitura = await lerMatrizPlanilha(arquivo, { preservarColunaA: true });
  } catch (erro) {
    return naoLido(
      erro instanceof Error && erro.message ? erro.message : "Não foi possível ler o arquivo.",
    );
  }
  if (!leitura.linhas.length) return naoLido(MOTIVO_SEM_PRODUTOS);
  const linhas = linhasDoLayout(leitura, perfis);
  if (!linhas) return naoLido(MOTIVO_LAYOUT_NAO_RECONHECIDO);
  const { registros, linhasIgnoradas } = registrosDasLinhas(arquivo.name, linhas);
  if (!registros.length) return naoLido(MOTIVO_SEM_PRODUTOS);
  return { nomeArquivo: arquivo.name, situacao: "lido", motivo: null, registros, linhasIgnoradas };
}

/** Todos os registros dos arquivos lidos do lote, na ordem dos arquivos. */
export function registrosDoLote(arquivos: readonly ArquivoCampanha[]): RegistroCampanha[] {
  return arquivos.flatMap((arquivo) => arquivo.registros);
}
