import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Endereço antigo do histórico. A página de Catálogo não tem <Outlet />, então
 * esta rota filha mostrava o catálogo em vez do histórico: agora só redireciona
 * para o endereço usado no menu.
 */
export const Route = createFileRoute("/_authenticated/catalogo/importacoes")({
  beforeLoad: () => {
    throw redirect({ to: "/historico-importacoes", replace: true });
  },
});
