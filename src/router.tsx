import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  // Nonce da CSP, criado por requisição em src/server.ts. No navegador não há contexto:
  // a hidratação lê o mesmo valor da meta `csp-nonce`.
  const contexto = getGlobalStartContext();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    ...(contexto ? { ssr: { nonce: contexto.nonceCsp } } : {}),
    scrollRestoration: true,
    // Baixa o código da tela ao passar o mouse no link, antes do clique.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  return router;
};
