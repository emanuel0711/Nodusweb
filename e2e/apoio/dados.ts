import type { ProdutoFalso } from "./supabase-falso";
import type { LinhaOferta } from "./planilha";

/** Catálogo sintético pequeno: um item claro, uma dúvida entre variantes e um custo alto. */
export const CATALOGO: ProdutoFalso[] = [
  {
    id: "p-arroz",
    internal_code: "1001",
    ean: "7891000100011",
    description: "ARROZ ALFA TIPO 1 5KG",
    unit: "UN",
    unit_price: 27.9,
    cost: 15,
    category: "CEREAIS",
    stock_quantity: 50,
  },
  {
    id: "p-feijao-carioca",
    internal_code: "2001",
    ean: "7891000200018",
    description: "FEIJAO BETA CARIOCA 1KG",
    unit: "UN",
    unit_price: 9.9,
    cost: 5,
    category: "CEREAIS",
    stock_quantity: 30,
  },
  {
    id: "p-feijao-preto",
    internal_code: "2002",
    ean: "7891000200025",
    description: "FEIJAO BETA PRETO 1KG",
    unit: "UN",
    unit_price: 9.9,
    cost: 5,
    category: "CEREAIS",
    stock_quantity: 30,
  },
  {
    id: "p-oleo",
    internal_code: "3001",
    ean: "7891000300015",
    description: "OLEO GAMA SOJA 900ML",
    unit: "UN",
    unit_price: 10.9,
    cost: 9.5,
    category: "MERCEARIA",
    stock_quantity: 20,
  },
  {
    id: "p-sabao",
    internal_code: "4001",
    ean: "7891000400012",
    description: "SABAO PO DELTA 800G",
    unit: "UN",
    unit_price: 14.9,
    cost: 8,
    category: "LIMPEZA",
    stock_quantity: 10,
  },
];

export const OFERTAS: LinhaOferta[] = [
  { descricao: "ARROZ ALFA 5KG", precoNormal: 27.9, precoPromocional: 22.9, limite: "5" },
  { descricao: "FEIJAO BETA 1KG", precoNormal: 9.9, precoPromocional: 7.49 },
  { descricao: "OLEO GAMA SOJA 900ML", precoNormal: 10.9, precoPromocional: 8.99 },
];
