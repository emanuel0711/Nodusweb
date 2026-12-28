import { createSupabaseFetch } from "./fetch";
import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { MENSAGENS_ACESSO, RPC_ACESSO, verificarAcesso } from "@/shared/acesso";

const MENSAGEM_INDISPONIVEL = "Não foi possível validar sua sessão. Tente novamente em instantes.";

/**
 * Recusa genérica. É uma Response, e não um Error, porque o TanStack Start
 * registra todo Error com a pilha e devolve a mensagem dele, com status 500,
 * a quem chamou, mesmo anônimo.
 * Lançada com `throw` porque os tipos do middleware não aceitam Response como
 * retorno; o TanStack a envia como está, sem registrar.
 */
function recusar(status: 401 | 403 | 503): Response {
  const corpo = { 401: "Unauthorized", 403: "Forbidden", 503: MENSAGEM_INDISPONIVEL }[status];
  return new Response(corpo, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function mensagemRecusa(status: number): string {
  if (status === 401) return "Sessão expirada. Entre novamente.";
  if (status === 403) return MENSAGENS_ACESSO.negado;
  return MENSAGEM_INDISPONIVEL;
}

export const requireSupabaseAuth = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const retorno = await next();
    // O TanStack entrega a Response do servidor como resultado, sem rejeitar.
    // Sem esta checagem, a recusa passaria por resultado da busca. O campo
    // `result` existe em tempo de execução, mas não nos tipos do TanStack.
    const { result } = retorno as { result?: unknown };
    if (result instanceof Response && !result.ok) throw new Error(mensagemRecusa(result.status));
    return retorno;
  })
  .server(async ({ next }) => {
    const SUPABASE_URL = process.env["SUPABASE_URL"];
    const SUPABASE_PUBLISHABLE_KEY = process.env["SUPABASE_PUBLISHABLE_KEY"];

    if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
      const missing = [
        ...(!SUPABASE_URL ? ["SUPABASE_URL"] : []),
        ...(!SUPABASE_PUBLISHABLE_KEY ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
      ];
      console.error(`[Supabase] Variáveis ausentes no servidor: ${missing.join(", ")}`);
      throw recusar(503);
    }

    // Todo 401 é idêntico: a resposta não diz qual checagem falhou.
    const authHeader = getRequest()?.headers?.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) throw recusar(401);

    const token = authHeader.replace("Bearer ", "");
    if (token.split(".").length !== 3) throw recusar(401);

    let supabase: SupabaseClient<Database>;
    try {
      supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        global: {
          fetch: createSupabaseFetch(SUPABASE_PUBLISHABLE_KEY),
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
        auth: {
          storage: undefined,
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    } catch {
      // createClient lança quando o endereço não é uma URL válida.
      console.error("[Supabase] Configuração inválida no servidor: confira SUPABASE_URL");
      throw recusar(503);
    }

    // getClaims lança (em vez de devolver `error`) quando o token não contém
    // JSON válido. Falha de rede não cai aqui: chega em `error`.
    const validacao = await supabase.auth.getClaims(token).catch(() => null);
    if (!validacao) throw recusar(401);

    const { data, error } = validacao;
    if (
      error &&
      (error.name === "AuthRetryableFetchError" || (error.status != null && error.status >= 500))
    ) {
      throw recusar(503);
    }
    if (error || !data?.claims?.sub) throw recusar(401);

    // Token válido não basta: só a conta da lista de acesso do banco chega ao handler.
    const acesso = await verificarAcesso(() => supabase.rpc(RPC_ACESSO));
    if (acesso === "indisponivel") throw recusar(503);
    if (acesso !== "autorizado") throw recusar(403);

    return next({
      context: {
        supabase,
        userId: data.claims.sub,
        claims: data.claims,
      },
    });
  });
