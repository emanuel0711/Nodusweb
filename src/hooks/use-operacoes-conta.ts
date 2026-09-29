import { useCallback, useEffect, useRef } from "react";
import { useRouteContext } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { criarClienteOperacao } from "@/integrations/supabase/cliente-operacao";

export function useOperacoesConta() {
  const { user } = useRouteContext({ from: "/_authenticated" });
  const vida = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    vida.current = controller;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== user.id) controller.abort();
    });
    return () => {
      controller.abort();
      data.subscription.unsubscribe();
    };
  }, [user.id]);
  const ativa = useCallback(() => !vida.current.signal.aborted, []);
  const iniciar = useCallback(async () => {
    const signal = vida.current.signal;
    signal.throwIfAborted();
    const { data, error } = await supabase.auth.getSession();
    signal.throwIfAborted();
    const session = data.session;
    if (
      error ||
      !session ||
      session.user.id !== user.id ||
      (session.expires_at !== undefined && session.expires_at * 1000 <= Date.now())
    ) {
      throw new Error("Sessão expirada. Entre novamente.");
    }
    const cliente = criarClienteOperacao(
      import.meta.env["VITE_SUPABASE_URL"] || "https://amcfgvgyaqwkoxmoncwo.supabase.co",
      import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
      session.access_token,
      signal,
    );
    return { cliente, signal, usuarioId: user.id, token: session.access_token };
  }, [user.id]);
  return { iniciar, ativa };
}
