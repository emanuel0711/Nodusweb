import { z } from "zod";
import type { EscopoOfertas } from "@/shared/armazenamento-ofertas";
import { desligarEvalDoZod } from "@/shared/zod-sem-eval";
import { CAMPOS_OFERTA, type ColunasMapeadas, type PerfilLayout } from "./tipos";

desligarEvalDoZod();

/** Layouts lembrados por usuário, só neste navegador (sem tabela nova no Supabase). */
export const CHAVE_PERFIS_LAYOUT = "nodus:layouts-planilha";
export const MAXIMO_PERFIS_LAYOUT = 30;

const indice = z.number().int().min(0).max(255);
const esquema = z.array(
  z.object({
    assinatura: z.string().min(1).max(40),
    colunas: z.object(
      Object.fromEntries(CAMPOS_OFERTA.map((campo) => [campo, indice.optional()])) as Record<
        (typeof CAMPOS_OFERTA)[number],
        z.ZodOptional<typeof indice>
      >,
    ),
    salvoEm: z.string(),
  }),
);

/** Perfis salvos; JSON corrompido ou de outro formato vira lista vazia. */
export function lerPerfisLayout(escopo: Pick<EscopoOfertas, "local">): PerfilLayout[] {
  try {
    const resultado = esquema.safeParse(
      JSON.parse(escopo.local.getItem(CHAVE_PERFIS_LAYOUT) ?? "[]"),
    );
    return resultado.success ? (resultado.data as PerfilLayout[]) : [];
  } catch {
    return [];
  }
}

/** Grava (ou troca) o perfil da assinatura; os mais recentes ficam na frente. */
export function salvarPerfilLayout(
  escopo: Pick<EscopoOfertas, "local">,
  assinatura: string,
  colunas: ColunasMapeadas,
  agora = new Date().toISOString(),
): PerfilLayout[] {
  const perfis = [
    { assinatura, colunas, salvoEm: agora },
    ...lerPerfisLayout(escopo).filter((perfil) => perfil.assinatura !== assinatura),
  ].slice(0, MAXIMO_PERFIS_LAYOUT);
  try {
    escopo.local.setItem(CHAVE_PERFIS_LAYOUT, JSON.stringify(perfis));
  } catch {
    // Armazenamento cheio ou bloqueado: o layout só não fica lembrado.
  }
  return perfis;
}
