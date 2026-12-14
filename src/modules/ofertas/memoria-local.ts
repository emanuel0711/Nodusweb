import { toast } from "sonner";

/**
 * Gravação segura no armazenamento do navegador e limpeza das memórias locais
 * (imagens, revisões e custos conferidos) que antes cresciam sem limite.
 */

type Gravavel = Pick<Storage, "setItem">;

export const MEMORY_USAGE_KEY = "nodus:memoria-uso";
/** Itens sem uso há mais que isso saem das memórias locais. */
export const DIAS_RETENCAO_MEMORIA = 150;
/** Teto de chaves lembradas (nomes de oferta) somando as três memórias. */
export const LIMITE_CHAVES_MEMORIA = 5000;

const DIA_MS = 86_400_000;
const INTERVALO_AVISO_MS = 30_000;
let ultimoAviso = Number.NEGATIVE_INFINITY;

export function erroDeCota(erro: unknown): boolean {
  if (!(erro instanceof DOMException)) return false;
  return (
    erro.name === "QuotaExceededError" ||
    erro.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    erro.code === 22 ||
    erro.code === 1014
  );
}

/** Um aviso visível por vez (no máximo a cada 30 s), para não inundar a tela. */
export function avisarFalhaDeGravacao(erro: unknown, agora = Date.now()) {
  if (agora - ultimoAviso < INTERVALO_AVISO_MS) return;
  ultimoAviso = agora;
  toast.warning(
    erroDeCota(erro)
      ? "O armazenamento deste navegador está cheio."
      : "Não foi possível salvar neste navegador.",
    {
      id: "falha-armazenamento-local",
      description:
        "As alterações continuam na tela, mas podem se perder ao recarregar. Exporte a planilha para não perder o trabalho.",
      duration: 15_000,
    },
  );
}

/** `setItem` que nunca lança: devolve `false` e avisa quando a gravação falha. */
export function gravarLocal(
  storage: Gravavel,
  chave: string,
  valor: string,
  avisar: (erro: unknown) => void = avisarFalhaDeGravacao,
): boolean {
  try {
    storage.setItem(chave, valor);
    return true;
  } catch (erro) {
    avisar(erro);
    return false;
  }
}

/** Último dia (dias desde 1970) em que cada chave de oferta apareceu. */
export type UsoMemoria = Record<string, number>;

export interface MemoriasLocais {
  imagens: Record<string, string>;
  revisoes: string[];
  custos: Record<string, string[]>;
  uso: UsoMemoria;
}

export function diaDe(agoraMs: number): number {
  return Math.floor(agoraMs / DIA_MS);
}

/**
 * Marca as chaves em uso hoje e remove das memórias as chaves sem uso há mais
 * de `dias` (padrão 150) e, se ainda passar do teto, as menos usadas. Chave
 * antiga sem registro de uso conta como usada hoje: nada some na primeira vez.
 */
export function podarMemorias(
  memorias: MemoriasLocais,
  chavesEmUso: Iterable<string>,
  agoraMs: number,
  { dias = DIAS_RETENCAO_MEMORIA, limite = LIMITE_CHAVES_MEMORIA } = {},
): MemoriasLocais {
  const hoje = diaDe(agoraMs);
  const emUso = new Set(chavesEmUso);
  const todas = new Set([
    ...Object.keys(memorias.imagens),
    ...memorias.revisoes,
    ...Object.keys(memorias.custos),
  ]);
  const ultimoUso = (chave: string) => {
    const dia = memorias.uso[chave];
    return emUso.has(chave) || typeof dia !== "number" || !Number.isFinite(dia) ? hoje : dia;
  };
  const vivas = [...todas]
    .map((chave) => [chave, ultimoUso(chave)] as const)
    .filter(([, dia]) => hoje - dia <= dias)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, limite);
  const manter = new Set(vivas.map(([chave]) => chave));
  return {
    imagens: Object.fromEntries(
      Object.entries(memorias.imagens).filter(([chave]) => manter.has(chave)),
    ),
    revisoes: memorias.revisoes.filter((chave) => manter.has(chave)),
    custos: Object.fromEntries(
      Object.entries(memorias.custos).filter(([chave]) => manter.has(chave)),
    ),
    uso: Object.fromEntries(vivas),
  };
}
