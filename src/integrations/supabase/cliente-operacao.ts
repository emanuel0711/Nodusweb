import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

/** Token imutável: uma operação iniciada em A nunca continua com a sessão de B. */
export function criarClienteOperacao(
  url: string,
  chave: string,
  token: string,
  signal: AbortSignal,
) {
  return createClient<Database>(url, chave, {
    accessToken: async () => {
      signal.throwIfAborted();
      return token;
    },
    // Repetir uma RPC após perda da resposta pode duplicar uma carga já confirmada.
    db: { retry: false },
    global: {
      fetch: (input, init) => {
        signal.throwIfAborted();
        return fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
        });
      },
    },
  });
}

export type ClienteOperacao = ReturnType<typeof criarClienteOperacao>;
