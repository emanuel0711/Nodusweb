/**
 * Sugestões de produtos do catálogo para o nome editado de uma oferta.
 *
 * Renomear muda só o `nomeManual` (tabela e arquivo do Clube): os códigos da
 * oferta continuam vindo do nome da planilha. Para o nome editado também ajudar
 * a achar o produto certo (ex.: planilha "TALHARIM", nome editado "ESPAGUETE"),
 * rodamos o mesmo cruzamento (`cruzarOferta`, sem regra nova) com o nome
 * editado e devolvemos o que ele acharia. Nada é marcado sozinho: o usuário
 * escolhe no modal, como em qualquer código compatível, ou reprocessa o match
 * (`reprocessar-match.ts`).
 */
import type { Produto } from "@/modules/catalogo/catalogo";
import { cruzarOferta, type Oferta } from "./processar-ofertas";
import { linhaComNome } from "./reprocessar-match";

export interface SugestaoDoNomeEditado {
  codigo: string;
  descricao: string;
  imagem: string;
  /** O cruzamento marcaria este código para o nome editado. */
  escolhidoPeloCruzamento: boolean;
}

export function sugerirPeloNomeEditado(
  oferta: Oferta,
  catalogo: Produto[],
): SugestaoDoNomeEditado[] {
  if (!oferta.nomeManual) return [];
  const cruzada = cruzarOferta(
    linhaComNome(oferta, oferta.nomeManual),
    catalogo,
    oferta.nomeManual,
    [],
    oferta.fardoManual,
  );
  // Código por quilo (interno) e por unidade (EAN) não se misturam na mesma oferta.
  if (!cruzada || Boolean(cruzada.porQuilo) !== Boolean(oferta.porQuilo)) return [];
  const descartados = new Set(
    Object.entries(cruzada.decisoesPorCodigo ?? {})
      .filter(([, decisao]) => decisao.status === "descartado")
      .map(([codigo]) => codigo),
  );
  const codigos = [
    ...new Set([...cruzada.codigos, ...Object.keys(cruzada.nomesPorCodigo ?? {})]),
  ].filter((codigo) => !descartados.has(codigo));
  return codigos.map((codigo) => ({
    codigo,
    descricao: cruzada.nomesPorCodigo?.[codigo] ?? "",
    imagem: cruzada.imagemPorCodigo?.[codigo] ?? "",
    escolhidoPeloCruzamento: cruzada.codigos.includes(codigo),
  }));
}
