import { useEffect, useState } from "react";
import { carregarTodosProdutos } from "@/modules/catalogo/catalogo";
import type { Oferta } from "./processar-ofertas";
import { sugerirPeloNomeEditado, type SugestaoDoNomeEditado } from "./sugestoes-nome-editado";

/**
 * Sugestões do catálogo para o nome editado da oferta aberta no modal. Só roda
 * com nome editado, usa o catálogo em cache e refaz quando o nome muda.
 */
export function useSugestoesDoNomeEditado(oferta: Oferta | null): {
  sugestoes: SugestaoDoNomeEditado[];
  erro: boolean;
} {
  const [sugestoes, setSugestoes] = useState<SugestaoDoNomeEditado[]>([]);
  const [erro, setErro] = useState(false);
  const nomeManual = oferta?.nomeManual;
  const chave = oferta && nomeManual ? `${oferta.id ?? oferta.nome}|${nomeManual}` : "";

  useEffect(() => {
    setSugestoes([]);
    setErro(false);
    if (!chave || !oferta) return;
    let ativo = true;
    carregarTodosProdutos()
      .then((catalogo) => {
        if (ativo) setSugestoes(sugerirPeloNomeEditado(oferta, catalogo));
      })
      .catch(() => {
        if (ativo) setErro(true);
      });
    return () => {
      ativo = false;
    };
    // Recalcula só quando a oferta ou o nome editado mudam, não a cada cópia da oferta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  return { sugestoes, erro };
}
