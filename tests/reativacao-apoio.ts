/**
 * Apoio dos testes da aba Reativação (não é um arquivo de teste): monta itens
 * da sexta como o rascunho de Ofertas os guarda e registros de campanha.
 */
import type { ItemOfertaSexta, RegistroCampanha } from "../src/modules/reactivation/tipos.ts";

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
