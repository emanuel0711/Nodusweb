import "./lib/error-capture";

import type { ServerEntry } from "@tanstack/react-start/server-entry";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  aplicarCabecalhosSeguranca,
  gerarNonceCsp,
  prepararCabecalhosSeguranca,
} from "./lib/cabecalhos-seguranca";
import { urlSupabase } from "./integrations/supabase/url";

// Contexto que cada requisição entrega ao TanStack; `src/router.tsx` lê o nonce.
declare module "@tanstack/react-start" {
  interface Register {
    server: { requestContext: { nonceCsp: string } };
  }
}

const montarCabecalhos = prepararCabecalhosSeguranca(
  urlSupabase(),
  process.env["VERCEL_ENV"] === "preview",
);

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then((m) => m.default);
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request) {
    const nonceCsp = gerarNonceCsp();
    const cabecalhos = montarCabecalhos(nonceCsp);
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, { context: { nonceCsp } });
      return aplicarCabecalhosSeguranca(
        await normalizeCatastrophicSsrResponse(response),
        cabecalhos,
      );
    } catch (error) {
      console.error(error);
      return aplicarCabecalhosSeguranca(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        cabecalhos,
      );
    }
  },
};
