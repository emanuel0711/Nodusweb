import { createFileRoute, redirect } from "@tanstack/react-router";

// Sem página pública de apresentação: a entrada do Nódus é sempre o login.
// Quem já tem sessão é levado ao painel pela própria tela de login.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/auth", replace: true });
  },
});
