/**
 * Apoio dos testes da aba Reativação (não é um arquivo de teste): monta itens
 * da sexta como o rascunho de Ofertas os guarda, registros de campanha e
 * fins de semana reais gravados em `fixtures/reativacao/`.
 */
import { readFileSync } from "node:fs";
import { separarVariantesOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import { lerArquivoCampanha } from "../src/modules/reactivation/ler-campanhas.ts";
import type {
  ArquivoCampanha,
  ItemOfertaSexta,
  RegistroCampanha,
} from "../src/modules/reactivation/tipos.ts";
import { xlsx } from "./ingestao-apoio.ts";

let sequencia = 0;

export function itemSexta(nome: string, extra: Partial<ItemOfertaSexta> = {}): ItemOfertaSexta {
  sequencia++;
  const codigo = `789000000${String(sequencia).padStart(4, "0")}`;
  return {
    id: `item-${sequencia}`,
    nome,
    preco: 10,
    precoClube: 8,
    limiteBruto: "",
    ean: codigo,
    codigo,
    codigoInterno: "",
    codigos: [codigo],
    excecoes: [],
    imagem: "https://exemplo/imagem.png",
    encontrado: nome,
    nota: 0.95,
    porQuilo: false,
    unidade: "Unidade",
    limite: null,
    ...extra,
  };
}

export function registro(
  descricao: string,
  precoNormal: number | null,
  precoClube: number | null,
  extra: Partial<RegistroCampanha> = {},
): RegistroCampanha {
  sequencia++;
  return {
    id: `CLUBE.xlsx#${sequencia}`,
    nomeArquivo: "CLUBE.xlsx",
    ordemNoArquivo: sequencia,
    descricao,
    precoNormal,
    precoClube,
    limiteBruto: "LIMITE DE 06 UNDS POR CPF",
    ...extra,
  };
}

/**
 * Um fim de semana gravado: a planilha SEXTA E SÁBADO e o lote de campanhas,
 * cada um como matriz (nome do arquivo -> linhas). A fixture guarda só
 * DESCRICAO, REFERENCIA, EAN e os dois preços (o repositório é público).
 */
export interface FimDeSemanaGravado {
  nomeSexta: string;
  planilhas: Record<string, unknown[][]>;
}

export function lerFimDeSemanaGravado(nomeFixture: string, nomeSexta: string): FimDeSemanaGravado {
  const caminho = new URL(`./fixtures/reativacao/${nomeFixture}`, import.meta.url);
  const planilhas = JSON.parse(readFileSync(caminho, "utf8")) as Record<string, unknown[][]>;
  if (!planilhas[nomeSexta]) throw new Error(`A fixture ${nomeFixture} não tem "${nomeSexta}".`);
  return { nomeSexta, planilhas };
}

/** Lê cada campanha do lote pelo mesmo caminho da tela (`lerArquivoCampanha`). */
export async function loteDeCampanhas(fimDeSemana: FimDeSemanaGravado): Promise<ArquivoCampanha[]> {
  const arquivos: ArquivoCampanha[] = [];
  for (const [nome, matriz] of Object.entries(fimDeSemana.planilhas))
    if (nome !== fimDeSemana.nomeSexta) arquivos.push(await lerArquivoCampanha(xlsx(matriz, nome)));
  return arquivos;
}

/** Itens da sexta como a aba Ofertas os deixa: uma linha por variante listada. */
export async function itensDaSexta(fimDeSemana: FimDeSemanaGravado): Promise<ItemOfertaSexta[]> {
  const { nomeSexta, planilhas } = fimDeSemana;
  const sexta = await lerArquivoCampanha(xlsx(planilhas[nomeSexta]!, nomeSexta));
  return sexta.registros.flatMap((linha) =>
    separarVariantesOferta(linha.descricao).map((nome) =>
      itemSexta(nome, {
        preco: linha.precoNormal,
        precoClube: linha.precoClube,
        limiteBruto: linha.limiteBruto,
      }),
    ),
  );
}
