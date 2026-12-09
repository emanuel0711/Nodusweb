/**
 * Rótulos das escolhas feitas à mão na lista "Itens compatíveis encontrados".
 *
 * Só o item que de fato mudou recebe um rótulo: marcar um item o mostra como
 * "escolhido manualmente"; desmarcar um item que o sistema tinha incluído o
 * mostra como "removido manualmente". Desmarcar o que foi marcado à mão volta
 * ao estado original, ainda pendente.
 */
export type DecisaoCodigo = {
  nome: string;
  status: "incluido" | "descartado";
  motivos: string[];
};

const ESCOLHIDO = "escolhido manualmente";
const REMOVIDO = "removido manualmente";
/** Rótulo antigo, gravado em todos os itens a cada clique. Ignorado. */
const LEGADO = "decisão manual salva";
const ROTULOS = new Set([ESCOLHIDO, REMOVIDO, LEGADO]);
const AGUARDANDO = /;?\s*aguardando escolha manual.*$/;

export function aplicarEscolhaManual(
  decisoes: Record<string, DecisaoCodigo>,
  codigos: string[],
): Record<string, DecisaoCodigo> {
  return Object.fromEntries(
    Object.entries(decisoes).map(([codigo, decisao]) => {
      const marcado = codigos.includes(codigo);
      const escolhidoAntes = decisao.motivos.includes(ESCOLHIDO);
      const removidoAntes = decisao.motivos.includes(REMOVIDO);
      // Status que o sistema tinha dado antes de qualquer clique.
      const incluidoPeloSistema =
        removidoAntes || (decisao.status === "incluido" && !escolhidoAntes);
      const base = decisao.motivos.filter((motivo) => !ROTULOS.has(motivo));
      const rotulo =
        marcado && !incluidoPeloSistema
          ? ESCOLHIDO
          : !marcado && incluidoPeloSistema
            ? REMOVIDO
            : null;
      return [
        codigo,
        {
          ...decisao,
          status: marcado ? ("incluido" as const) : ("descartado" as const),
          motivos: rotulo ? [...base, rotulo] : base,
        },
      ];
    }),
  );
}

/** Motivos mostrados abaixo de cada item (sem estoque e sem rótulos antigos). */
export function motivosVisiveis(decisao: DecisaoCodigo): string[] {
  return decisao.motivos
    .filter((motivo) => motivo !== LEGADO && !motivo.toLowerCase().includes("estoque"))
    .map((motivo) =>
      decisao.status === "incluido" ? motivo.replace(AGUARDANDO, "").trim() : motivo,
    )
    .filter(Boolean);
}
