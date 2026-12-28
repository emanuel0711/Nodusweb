import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { definirUsuarioDoCatalogo } from "@/modules/catalogo/catalogo";
import { supabase } from "@/integrations/supabase/client";
import { PageLoading } from "@/components/LoadingState";
import {
  acessoAprovadoRecente,
  atrasoAteExpirar,
  esquecerAcessoAprovado,
  lembrarAcessoAprovado,
  MENSAGENS_ACESSO,
  RPC_ACESSO,
  verificarAcesso,
} from "@/shared/acesso";
import { situacaoMfa } from "@/shared/mfa";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    // Este beforeLoad roda a cada troca de tela. Com a checagem completa
    // (usuário no Supabase + lista de acesso) aprovada há pouco para a mesma
    // conta, a sessão local basta e a página abre sem esperar a rede.
    const { data: local } = await supabase.auth.getSession();
    const usuarioLocal = local.session?.user;
    if (
      usuarioLocal &&
      acessoAprovadoRecente(usuarioLocal.id) &&
      (await situacaoMfa(usuarioLocal, supabase.auth.mfa)) === "dispensado"
    )
      return { user: usuarioLocal };
    esquecerAcessoAprovado();
    const { data, error } = await supabase.auth.getUser();
    if (definirUsuarioDoCatalogo(data.user?.id ?? null)) {
      await context.queryClient.cancelQueries();
      context.queryClient.clear();
    }
    if (error || !data.user) throw redirect({ to: "/auth" });
    // Sessão só com a senha, em conta com autenticador: o login pede o código
    // (ou mostra a falha, com nova tentativa). Vem antes da lista de acesso
    // para que a falta do código nunca vire "acesso negado".
    if ((await situacaoMfa(data.user, supabase.auth.mfa)) !== "dispensado")
      throw redirect({ to: "/auth", replace: true });
    // Sessão válida não basta: a conta precisa estar na lista de acesso do banco.
    const acesso = await verificarAcesso(() => supabase.rpc(RPC_ACESSO));
    if (acesso === "indisponivel") throw new Error(MENSAGENS_ACESSO.indisponivel);
    if (acesso !== "autorizado") {
      definirUsuarioDoCatalogo(null);
      esquecerAcessoAprovado();
      await context.queryClient.cancelQueries();
      context.queryClient.clear();
      await supabase.auth.signOut().catch(() => undefined);
      throw redirect({ href: `/auth?acesso=${acesso}`, replace: true });
    }
    lembrarAcessoAprovado(data.user.id);
    return { user: data.user };
  },
  pendingComponent: () => (
    <PageLoading
      title="Preparando o Nódus"
      description="Validando seu acesso e carregando o ambiente."
    />
  ),
  component: AreaAutenticada,
});

function AreaAutenticada() {
  const { user, queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const [sessaoValida, setSessaoValida] = useState(true);
  useEffect(() => {
    setSessaoValida(true);
    let ativo = true;
    let expiracao: ReturnType<typeof setTimeout> | undefined;
    const encerrar = () => {
      if (!ativo) return;
      setSessaoValida(false);
      definirUsuarioDoCatalogo(null);
      esquecerAcessoAprovado();
      // Não retorna uma promise ao listener de autenticação.
      void queryClient.cancelQueries().then(() => {
        if (!ativo) return;
        queryClient.clear();
        void navigate({ to: "/auth", replace: true });
      });
    };
    const { data } = supabase.auth.onAuthStateChange((_evento, sessao) => {
      clearTimeout(expiracao);
      if (sessao?.user.id !== user.id) {
        encerrar();
        return;
      }
      if (sessao.expires_at !== undefined) {
        expiracao = setTimeout(encerrar, atrasoAteExpirar(sessao.expires_at));
      }
    });
    return () => {
      ativo = false;
      clearTimeout(expiracao);
      data.subscription.unsubscribe();
    };
  }, [user.id, queryClient, navigate]);
  return sessaoValida ? <Outlet key={user.id} /> : <PageLoading title="Verificando sessão" />;
}
