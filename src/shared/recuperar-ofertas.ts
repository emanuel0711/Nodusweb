import { z } from "zod";
import { desligarEvalDoZod } from "./zod-sem-eval";

desligarEvalDoZod();

const origem = z.object({
  nomeArquivo: z.string(),
  ofertas: z
    .array(
      z.object({
        nome: z.string().min(1),
        preco: z.number().nullable(),
        precoClube: z.number().nullable(),
        limiteBruto: z.string(),
      }),
    )
    .min(1),
});
/** Recupera somente a entrada; códigos e revisões sem dono exigem nova conferência. */
export function lerEntradaLegada(valor: string | null) {
  if (!valor) return null;
  try {
    const resultado = origem.safeParse(JSON.parse(valor));
    if (!resultado.success) return null;
    return {
      nomeArquivo: resultado.data.nomeArquivo,
      linhas: resultado.data.ofertas.map((o) => ({
        PRODUTO: o.nome,
        OFERTA: o.preco,
        CLUBE: o.precoClube,
        LIMITE: o.limiteBruto,
      })),
    };
  } catch {
    return null;
  }
}
