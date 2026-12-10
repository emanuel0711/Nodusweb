/**
 * Acesso restrito a uma única conta interna.
 *
 * A lista de contas autorizadas fica no banco (`private.usuarios_autorizados`),
 * fora da API pública, e é consultada pela RPC `nodus_usuario_autorizado()`.
 * O código nunca guarda e-mail ou ID da conta: o repositório é público.
 *
 * Qualquer resposta diferente de `true` nega o acesso (falha fechada).
 */
export const RPC_ACESSO = "nodus_usuario_autorizado";

export type ResultadoAcesso = "autorizado" | "negado" | "nao_configurado" | "indisponivel";

type RespostaRpc = { data: unknown; error: unknown };

function erroDe(valor: unknown): { message: string; code: string; status: number } {
  const erro = (valor ?? {}) as { message?: unknown; code?: unknown; status?: unknown };
  return {
    message: typeof erro.message === "string" ? erro.message : "",
    code: typeof erro.code === "string" ? erro.code : "",
    status: typeof erro.status === "number" ? erro.status : 0,
  };
}

export async function verificarAcesso(
  chamar: () => PromiseLike<RespostaRpc>,
): Promise<ResultadoAcesso> {
  let resposta: RespostaRpc;
  try {
    resposta = await chamar();
  } catch {
    return "indisponivel";
  }
  if (resposta.error) {
    const { message, code, status } = erroDe(resposta.error);
    // Função ainda não criada no banco (migração não aplicada).
    if (code === "PGRST202" || code === "42883") return "nao_configurado";
    if (status >= 500 || /failed to fetch|network|timeout|fetch failed/i.test(message))
      return "indisponivel";
    return "negado";
  }
  return resposta.data === true ? "autorizado" : "negado";
}

export const MENSAGENS_ACESSO: Record<Exclude<ResultadoAcesso, "autorizado">, string> = {
  negado: "Esta conta não tem acesso ao Nódus.",
  nao_configurado:
    "O acesso ainda não foi configurado no banco de dados. Aplique a migração de acesso restrito.",
  indisponivel: "Não foi possível validar seu acesso. Tente novamente em instantes.",
};

/** Lê o motivo de recusa repassado para a tela de login. */
export function motivoAcessoNegado(search: string): Exclude<ResultadoAcesso, "autorizado"> | null {
  const valor = new URLSearchParams(search).get("acesso");
  return valor === "negado" || valor === "nao_configurado" || valor === "indisponivel"
    ? valor
    : null;
}

/** Maior atraso que o setTimeout aceita; acima disso ele dispara na hora. */
const ATRASO_MAXIMO = 2 ** 31 - 1;

/**
 * Milissegundos até a sessão expirar (`expiresAt` em segundos, como o
 * Supabase manda), limitado ao máximo do setTimeout. Sem o limite, uma sessão
 * com mais de ~24,8 dias de validade encerrava o login logo depois de entrar.
 */
export function atrasoAteExpirar(expiresAt: number, agora = Date.now()): number {
  return Math.min(ATRASO_MAXIMO, Math.max(0, expiresAt * 1000 - agora));
}

/**
 * Validade da última checagem de acesso aprovada. Dentro dela, trocar de
 * tela usa a sessão local, sem esperar dois pedidos ao Supabase (getUser +
 * RPC) antes de mostrar a página. Os dados continuam protegidos no banco: a
 * política "Somente conta autorizada" e as server functions checam o acesso
 * a cada pedido.
 */
export const VALIDADE_ACESSO_MS = 5 * 60_000;

let acessoAprovado: { usuarioId: string; ate: number } | null = null;

/** Só uma aprovação é lembrada: recusa e falha de rede nunca entram aqui. */
export function lembrarAcessoAprovado(usuarioId: string, agora = Date.now()) {
  acessoAprovado = { usuarioId, ate: agora + VALIDADE_ACESSO_MS };
}

export function acessoAprovadoRecente(usuarioId: string, agora = Date.now()): boolean {
  return acessoAprovado?.usuarioId === usuarioId && agora < acessoAprovado.ate;
}

export function esquecerAcessoAprovado() {
  acessoAprovado = null;
}
