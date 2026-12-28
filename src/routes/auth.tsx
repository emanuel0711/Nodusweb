import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { isAuthSessionMissingError, type Factor } from "@supabase/supabase-js";
import { ehRecuperacaoDeSenha, erroCallbackAuth } from "@/shared/callback-auth";
import { criarFinalizadorLogin } from "@/shared/finalizar-login";
import { MENSAGENS_ACESSO, motivoAcessoNegado } from "@/shared/acesso";
import {
  autenticadoresConfirmados,
  mensagemErroMfa,
  querConfigurarMfa,
  situacaoMfa,
} from "@/shared/mfa";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CodigoMfa } from "@/components/auth/CodigoMfa";
import { ConfigurarMfa } from "@/components/auth/ConfigurarMfa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoading } from "@/components/LoadingState";
import {
  TAMANHO_MINIMO_SENHA,
  credenciaisLoginSchema,
  mensagemErroSenha,
  novaSenhaSchema,
} from "@/shared/senha";

// Acesso interno: só login por e-mail e senha de uma conta já existente.
// Não há cadastro público nem login social. Veja docs/seguranca/ACESSO-RESTRITO.md.
export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [{ title: "Entrar — Nódus" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AuthPage,
});

function getAuthErrorMessage(error: unknown) {
  if (!error) return "Não foi possível continuar";
  const value = error as { message?: string; code?: string; status?: number };
  const message = value.message || String(error);
  if (value.code === "insufficient_aal") return mensagemErroMfa(error);
  if (/invalid login credentials/i.test(message)) return "E-mail ou senha incorretos";
  if (/email not confirmed/i.test(message)) return "Confirme seu e-mail antes de entrar";
  const erroSenha = mensagemErroSenha(message);
  if (erroSenha) return erroSenha;
  if (/email rate limit|rate limit/i.test(message))
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (/failed to fetch|network|fetch/i.test(message))
    return "Não foi possível conectar ao serviço. Verifique sua conexão.";
  if (/apikey|api key|invalid jwt|jwt/i.test(message))
    return "A chave de acesso foi rejeitada. Verifique a configuração do projeto.";
  return "Não foi possível continuar. Tente novamente.";
}

/** Etapa que substitui o formulário enquanto há uma sessão aberta. */
type EtapaMfa =
  { tipo: "codigo" | "configurar"; autenticadores: Factor[] } | { tipo: "falha" } | null;

function AuthPage() {
  const navigate = useNavigate();
  const [verificandoSessao, setVerificandoSessao] = useState(true);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [forgotMode, setForgotMode] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [etapaMfa, setEtapaMfa] = useState<EtapaMfa>(null);
  const conferirSessao = useRef<() => void>(() => undefined);

  useEffect(() => {
    let active = true;
    const erroCallback = erroCallbackAuth(window.location.search, window.location.hash);
    const motivoRecusa = motivoAcessoNegado(window.location.search);
    let recuperando =
      !erroCallback && ehRecuperacaoDeSenha(window.location.search, window.location.hash);
    let configurando = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    if (motivoRecusa) {
      toast.error(MENSAGENS_ACESSO[motivoRecusa]);
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    const finalizador = criarFinalizadorLogin(async (usuarioId, vigente) => {
      // Consulta o Supabase: a lista de autenticadores guardada na sessão pode
      // ser antiga e divergir da rota protegida, que mandaria de volta para cá.
      const { data, error } = await supabase.auth.getUser();
      if (!vigente()) return;
      if (error) {
        setEtapaMfa(isAuthSessionMissingError(error) ? null : { tipo: "falha" });
        return;
      }
      if (data.user.id !== usuarioId) return;
      const situacao = await situacaoMfa(data.user, supabase.auth.mfa);
      if (!vigente()) return;
      if (situacao === "indisponivel") {
        setEtapaMfa({ tipo: "falha" });
        return;
      }
      const autenticadores = autenticadoresConfirmados(data.user);
      if (situacao === "exigido") {
        setEtapaMfa({ tipo: "codigo", autenticadores });
        return;
      }
      if (recuperando) {
        setEtapaMfa(null);
        return;
      }
      if (querConfigurarMfa(window.location.search)) {
        configurando = true;
        setEtapaMfa({ tipo: "configurar", autenticadores });
        return;
      }
      window.history.replaceState({}, document.title, window.location.pathname);
      // A rota protegida confere se a conta está autorizada antes de mostrar qualquer dado.
      await navigate({ to: "/painel", replace: true });
    });

    conferirSessao.current = () => {
      setVerificandoSessao(true);
      configurando = false;
      finalizador.invalidar();
      void (async () => {
        try {
          const { data, error } = await supabase.auth.getSession();
          if (error) throw error;
          if (data.session) await finalizador.finalizar(data.session.user.id);
          else if (active) setEtapaMfa(null);
        } catch (error) {
          if (active) toast.error(getAuthErrorMessage(error));
        } finally {
          if (active) setVerificandoSessao(false);
        }
      })();
    };

    const verificarSessao = async () => {
      try {
        const hash = window.location.hash;
        const search = window.location.search;
        const hasTokens = hash.includes("access_token=") || hash.includes("refresh_token=");
        if (erroCallback) {
          window.history.replaceState({}, document.title, window.location.pathname);
          throw new Error(erroCallback);
        }
        const isRecovery = ehRecuperacaoDeSenha(search, hash);
        if (isRecovery) setRecoveryMode(true);

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        let session = data.session;
        if (hasTokens && !session) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          const retry = await supabase.auth.getSession();
          if (retry.error) throw retry.error;
          session = retry.data.session;
        }

        if (active && session && !motivoRecusa) {
          await finalizador.finalizar(session.user.id);
        }
      } catch (error) {
        console.error("[Auth] Falha ao verificar a sessão:", error);
        if (active)
          toast.error(
            error instanceof Error && erroCallback ? error.message : getAuthErrorMessage(error),
          );
      } finally {
        if (active) setVerificandoSessao(false);
      }
    };

    void verificarSessao();

    // Não chamar APIs Supabase dentro do lock do evento de autenticação.
    const agendar = (acao: () => void) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        acao();
      }, 0);
      timers.add(timer);
    };
    const agendarFinalizacao = (usuarioId: string) =>
      agendar(() => {
        void finalizador.finalizar(usuarioId).catch((error: unknown) => {
          if (active) toast.error(getAuthErrorMessage(error));
        });
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        finalizador.invalidar();
        if (recuperando) {
          // Sem sessão não há como trocar a senha: volta ao login.
          window.history.replaceState({}, document.title, window.location.pathname);
          recuperando = false;
          setRecoveryMode(false);
          setNewPassword("");
        }
        configurando = false;
        setEtapaMfa(null);
        return;
      }
      if (event === "PASSWORD_RECOVERY") {
        // Descarta uma entrada no painel já em andamento.
        if (!recuperando) finalizador.invalidar();
        recuperando = true;
        setRecoveryMode(true);
        setForgotMode(false);
        if (session) agendarFinalizacao(session.user.id);
        return;
      }
      if (event === "MFA_CHALLENGE_VERIFIED") {
        // A tela de configuração trata o próprio código.
        if (!configurando) agendar(() => conferirSessao.current());
        return;
      }
      if (session && active && !erroCallback && event === "SIGNED_IN") {
        const isRecovery = ehRecuperacaoDeSenha(window.location.search, window.location.hash);
        if (isRecovery) return;
        agendarFinalizacao(session.user.id);
      }
    });

    return () => {
      active = false;
      finalizador.cancelar();
      timers.forEach(clearTimeout);
      listener.subscription.unsubscribe();
    };
  }, [navigate]);

  async function entrar() {
    const parsed = credenciaisLoginSchema.safeParse({ email, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Dados inválidos");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      if (error) throw error;
    } catch (error) {
      console.error("[Auth] Erro de autenticação:", error);
      toast.error(getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function sairDaConta() {
    // Só esta sessão: cancelar o código não derruba os outros aparelhos. A
    // volta ao login acontece no evento SIGNED_OUT, que chega mesmo quando o
    // servidor não responde, porque o Supabase apaga a sessão local.
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) toast.error(getAuthErrorMessage(error));
    else setPassword("");
  }

  async function enviarRecuperacao() {
    const parsed = z.string().trim().email("Informe um e-mail válido").safeParse(email);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Informe seu e-mail.");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
        redirectTo: `${window.location.origin}/auth?reset=1`,
      });
      if (error) throw error;
      toast.success("Se o e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.");
      setForgotMode(false);
    } catch (error) {
      toast.error(getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function atualizarSenha() {
    const novaSenha = novaSenhaSchema.safeParse(newPassword);
    if (!novaSenha.success) {
      toast.error(novaSenha.error.issues[0]?.message ?? "Senha inválida.");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: novaSenha.data });
      if (error) throw error;
      toast.success("Senha atualizada com sucesso.");
      setRecoveryMode(false);
      setNewPassword("");
      window.history.replaceState({}, document.title, "/auth");
      await navigate({ to: "/painel", replace: true });
    } catch (error) {
      toast.error(getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  if (verificandoSessao) {
    return (
      <PageLoading
        title="Preparando o acesso"
        description="Verificando sua sessão com segurança."
      />
    );
  }

  return (
    <main className="auth-page min-h-screen px-5 py-8 text-foreground md:px-8">
      <div className="auth-shell mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl overflow-hidden md:grid-cols-[1.05fr_.95fr]">
        <section className="auth-story hidden flex-col justify-between p-10 md:flex lg:p-14">
          <span className="font-serif text-3xl tracking-tight">
            Nódus<span className="text-primary">.</span>
          </span>
          <div className="max-w-lg">
            <p className="mb-4 text-xs font-medium uppercase tracking-[0.22em] text-background/50">
              Organização · Automação · Clareza
            </p>
            <h1 className="font-serif text-5xl leading-[1.02] tracking-tight lg:text-6xl">
              Tudo conectado. Menos trabalho manual.
            </h1>
            <p className="mt-6 max-w-md text-sm leading-7 text-background/65">
              Área interna. Acesso restrito à conta autorizada.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-background/50">
            <ShieldCheck className="size-4" /> Acesso protegido
          </div>
        </section>

        <section className="auth-form-panel flex items-center justify-center p-6 md:p-10 lg:p-14">
          <div className="w-full max-w-md">
            <div className="mb-8 md:hidden">
              <span className="font-serif text-3xl tracking-tight">
                Nódus<span className="text-primary">.</span>
              </span>
            </div>

            {etapaMfa?.tipo === "codigo" ? (
              <CodigoMfa
                autenticadores={etapaMfa.autenticadores}
                recuperandoSenha={recoveryMode}
                aoCancelar={sairDaConta}
              />
            ) : etapaMfa?.tipo === "configurar" ? (
              <ConfigurarMfa
                autenticadores={etapaMfa.autenticadores}
                aoMudar={() => conferirSessao.current()}
                aoVoltar={() => void navigate({ to: "/painel" })}
              />
            ) : etapaMfa?.tipo === "falha" ? (
              <div className="space-y-6" role="alert">
                <div>
                  <h2 className="font-serif text-4xl tracking-tight">Não deu para verificar.</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Não foi possível confirmar a segurança da sua sessão. Verifique sua conexão e
                    tente novamente.
                  </p>
                </div>
                <Button className="h-11 w-full rounded-xl" onClick={() => conferirSessao.current()}>
                  Tentar novamente
                </Button>
                <Button
                  variant="outline"
                  className="h-11 w-full rounded-xl"
                  onClick={() => void sairDaConta()}
                >
                  Sair
                </Button>
              </div>
            ) : recoveryMode ? (
              <div className="space-y-6">
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-primary">
                    Segurança
                  </p>
                  <h2 className="font-serif text-4xl tracking-tight">Defina uma nova senha.</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Escolha uma senha nova para concluir a recuperação da sua conta.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new-password">Nova senha</Label>
                  <Input
                    id="new-password"
                    className="h-11 rounded-xl"
                    type="password"
                    autoComplete="new-password"
                    maxLength={72}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="••••••••"
                  />
                  <p className="text-xs text-muted-foreground">
                    Use pelo menos {TAMANHO_MINIMO_SENHA} caracteres, com letras maiúsculas e
                    minúsculas, números e símbolos.
                  </p>
                </div>
                <Button
                  className="h-11 w-full rounded-xl"
                  disabled={loading}
                  onClick={atualizarSenha}
                >
                  Atualizar senha <ArrowRight className="ml-1 size-4" />
                </Button>
              </div>
            ) : forgotMode ? (
              <div className="space-y-6">
                <button
                  type="button"
                  onClick={() => setForgotMode(false)}
                  className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="size-4" /> Voltar para o login
                </button>
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-primary">
                    Recuperação
                  </p>
                  <h2 className="font-serif text-4xl tracking-tight">Esqueceu sua senha?</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Informe o e-mail da sua conta. Você receberá um link seguro para criar uma nova
                    senha.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="recovery-email">E-mail</Label>
                  <Input
                    id="recovery-email"
                    className="h-11 rounded-xl"
                    type="email"
                    autoComplete="email"
                    maxLength={255}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="voce@empresa.com.br"
                  />
                </div>
                <Button
                  className="h-11 w-full rounded-xl"
                  disabled={loading}
                  onClick={enviarRecuperacao}
                >
                  Enviar link de recuperação
                </Button>
              </div>
            ) : (
              <form
                className="space-y-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void entrar();
                }}
              >
                <div className="mb-8">
                  <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-primary">
                    Acesso interno
                  </p>
                  <h2 className="font-serif text-4xl tracking-tight">Entrar no Nódus.</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Use o e-mail e a senha da conta autorizada.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="login-email">E-mail</Label>
                  <Input
                    id="login-email"
                    className="h-11 rounded-xl"
                    type="email"
                    autoComplete="email"
                    maxLength={255}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="voce@empresa.com.br"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="login-password">Senha</Label>
                    <button
                      type="button"
                      onClick={() => setForgotMode(true)}
                      className="text-xs text-primary hover:underline"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                  <Input
                    id="login-password"
                    className="h-11 rounded-xl"
                    type="password"
                    autoComplete="current-password"
                    maxLength={72}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••"
                  />
                </div>
                <Button type="submit" className="h-11 w-full rounded-xl" disabled={loading}>
                  Entrar
                  <ArrowRight className="ml-1 size-4" />
                </Button>
              </form>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
