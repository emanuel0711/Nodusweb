/**
 * Apoio dos testes de ingestão de planilhas (não é um arquivo de teste).
 * Monta planilhas em memória, passa pelo mesmo caminho da tela
 * (`lerMatrizPlanilha` -> detecção -> linhas) e resume o cruzamento.
 */
import { readdirSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import {
  categoriaPeloNomeDoArquivo,
  lerMatrizPlanilha,
  lerPlanilha,
} from "../src/modules/planilhas/planilha.ts";
import {
  expandirCodigosDoProduto,
  linhaParaProdutos,
  type Produto,
} from "../src/modules/catalogo/catalogo.ts";
import {
  camposLidosPeloLeitorAtual,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
import {
  aplicarMapeamento,
  detectarLayoutOfertas,
  type PerfilLayout,
  type ResultadoDeteccao,
} from "../src/modules/planilhas/ingestao/index.ts";

export const PASTA = new URL("./fixtures/planilhas/", import.meta.url);
export const ARQUIVO_HORTI = "CLUBE DO HORTI 08.12-09.12.xlsx";

export function matrizDoHorti(): unknown[][] {
  const livro = XLSX.read(readFileSync(new URL(ARQUIVO_HORTI, PASTA)));
  return XLSX.utils.sheet_to_json<unknown[]>(livro.Sheets[livro.SheetNames[0]!]!, {
    header: 1,
    defval: "",
    raw: true,
  });
}

export function xlsx(matriz: unknown[][], nome = "planilha.xlsx"): File {
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(matriz), "Ofertas");
  return new File([XLSX.write(livro, { type: "array", bookType: "xlsx" }) as ArrayBuffer], nome);
}

export function csv(texto: string, nome = "planilha.csv", latin1 = false): File {
  const bytes = latin1
    ? Uint8Array.from([...texto].map((c) => Math.min(c.charCodeAt(0), 0xff)))
    : new TextEncoder().encode(texto);
  return new File([bytes], nome);
}

/** O caminho de `processar` na tela, sem o diálogo: devolve as linhas e o tipo detectado. */
export async function lerComoATela(arquivo: File, perfis: PerfilLayout[] = []) {
  const leitura = await lerMatrizPlanilha(arquivo, { preservarColunaA: true });
  const deteccao: ResultadoDeteccao = detectarLayoutOfertas(
    leitura,
    perfis,
    camposLidosPeloLeitorAtual,
  );
  const linhas =
    deteccao.tipo === "padrao"
      ? leitura.linhas
      : deteccao.tipo === "ambiguo"
        ? null
        : aplicarMapeamento(leitura, deteccao.mapeamento);
  return { leitura, deteccao, linhas };
}

let catalogo: Promise<Produto[]> | null = null;
/** Recorte do catálogo real (fixtures), igual ao de desempenho-cruzamento.test.ts. */
export function catalogoDaFixture(): Promise<Produto[]> {
  catalogo ??= (async () => {
    const pasta = new URL("catalogo/", PASTA);
    const produtos: Produto[] = [];
    for (const nome of readdirSync(pasta).sort()) {
      const arquivo = new File([readFileSync(new URL(encodeURIComponent(nome), pasta))], nome);
      for (const linha of await lerPlanilha(arquivo))
        for (const p of linhaParaProdutos(linha, categoriaPeloNomeDoArquivo(nome), "2026-12-08"))
          produtos.push(
            ...expandirCodigosDoProduto({
              ...p,
              id: `${nome}-${produtos.length}`,
              image_url: p.image_url ?? "",
            } as Produto),
          );
    }
    return produtos;
  })();
  return catalogo;
}

/** O mesmo resumo de horti-cruzamento-esperado.json. */
export function resumoGravado(ofertas: Oferta[]) {
  return ofertas.map((o) => ({
    nome: o.nome,
    codigos: o.codigos,
    nota: o.nota,
    motivoRevisao: o.motivoRevisao ?? null,
    candidatos: Object.keys(o.decisoesPorCodigo ?? {}).sort(),
  }));
}

/** Tudo o que chega à tela e ao Clube, menos a linha de origem e o id. */
export function resumoCompleto(ofertas: Oferta[]) {
  return ofertas.map(({ linhaOrigem: _linha, id: _id, ...resto }) => resto);
}

export function esperadoHorti(): unknown {
  return JSON.parse(readFileSync(new URL("horti-cruzamento-esperado.json", PASTA), "utf8"));
}
