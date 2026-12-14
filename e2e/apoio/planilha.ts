import * as XLSX from "xlsx";

/** Cabeçalho do modelo padrão de ofertas (o mesmo das planilhas reais). */
const CABECALHO = [
  "REFERENCIA",
  "EAN",
  "DESCRICAO",
  "UNIDADE",
  "EMBALAGEM",
  "VALOR PARCELA",
  "OBSERVACAO",
  "TAMANHO",
  "NRO PARCELAS",
  "PRECO NORMAL",
  "PRECO PROMOCIONAL",
  "VALOR FARDO",
  "ECONOMIZE VALOR",
];

export interface LinhaOferta {
  descricao: string;
  precoNormal: number;
  precoPromocional: number;
  limite?: string;
  unidade?: string;
}

/** Monta uma planilha .xlsx de ofertas no layout padrão, em memória. */
export function planilhaDeOfertas(linhas: LinhaOferta[]): Buffer {
  const matriz = [
    CABECALHO,
    ...linhas.map((linha) => [
      linha.limite ?? "",
      "",
      linha.descricao,
      linha.unidade ?? "UN",
      "",
      "",
      "",
      "",
      "",
      linha.precoNormal,
      linha.precoPromocional,
      "",
      "",
    ]),
  ];
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(matriz), "Ofertas");
  return XLSX.write(livro, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** Lê a primeira aba de um .xlsx como matriz de valores. */
export function lerPlanilha(arquivo: Buffer): unknown[][] {
  const livro = XLSX.read(arquivo);
  return XLSX.utils.sheet_to_json<unknown[]>(livro.Sheets[livro.SheetNames[0]!]!, {
    header: 1,
    defval: "",
  });
}
