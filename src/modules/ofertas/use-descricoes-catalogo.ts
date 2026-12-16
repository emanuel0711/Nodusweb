import { useEffect, useMemo, useState } from "react";
import { carregarTodosProdutos } from "@/modules/catalogo/catalogo";
import { descricoesDoCatalogo } from "./variantes-vinculadas";

export type EstadoDescricoes = "pronto" | "carregando" | "erro";

/**
 * Descrição de cada código no modal da oferta. Usa as que a oferta já trouxe
 * do cruzamento e só carrega o catálogo (em cache) quando falta alguma.
 */
export function useDescricoesDoCatalogo(
  codigos: string[],
  conhecidas: Record<string, string>,
  porQuilo: boolean,
): { descricoes: Record<string, string>; estado: EstadoDescricoes } {
  const faltando = codigos.filter((codigo) => !conhecidas[codigo]?.trim());
  const chaveFaltando = [...new Set(faltando)].sort().join(";");
  const [buscadas, setBuscadas] = useState<Record<string, string>>({});
  const [estado, setEstado] = useState<EstadoDescricoes>("pronto");

  useEffect(() => {
    if (!chaveFaltando) {
      setEstado("pronto");
      return;
    }
    let ativo = true;
    setEstado("carregando");
    carregarTodosProdutos()
      .then((catalogo) => {
        if (!ativo) return;
        setBuscadas(descricoesDoCatalogo(catalogo, chaveFaltando.split(";"), porQuilo));
        setEstado("pronto");
      })
      .catch(() => {
        if (ativo) setEstado("erro");
      });
    return () => {
      ativo = false;
    };
  }, [chaveFaltando, porQuilo]);

  const descricoes = useMemo(() => ({ ...buscadas, ...conhecidas }), [buscadas, conhecidas]);
  return { descricoes, estado };
}
