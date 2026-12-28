import { useState } from "react";
import type { Factor } from "@supabase/supabase-js";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { mensagemErroMfa, normalizarCodigo, TAMANHO_CODIGO } from "@/shared/mfa";

export function CampoCodigo({
  valor,
  aoMudar,
}: {
  valor: string;
  aoMudar: (codigo: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor="codigo-mfa">Código de {TAMANHO_CODIGO} dígitos</Label>
      <Input
        id="codigo-mfa"
        className="h-11 rounded-xl text-lg tracking-[0.3em] md:text-lg"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={valor}
        onChange={(event) => aoMudar(normalizarCodigo(event.target.value))}
        placeholder="000000"
      />
    </div>
  );
}

/**
 * Pede o código do aplicativo depois da senha ou do link de recuperação. Quem
 * segue o fluxo é a tela de login, ao receber o evento MFA_CHALLENGE_VERIFIED
 * (que também chega às outras abas).
 */
export function CodigoMfa({
  autenticadores,
  recuperandoSenha,
  aoCancelar,
}: {
  autenticadores: Factor[];
  recuperandoSenha: boolean;
  aoCancelar: () => Promise<void>;
}) {
  const [autenticadorId, setAutenticadorId] = useState(autenticadores[0]?.id ?? "");
  const [codigo, setCodigo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function verificar() {
    if (ocupado) return;
    if (codigo.length !== TAMANHO_CODIGO) {
      toast.error(`Digite os ${TAMANHO_CODIGO} dígitos do código.`);
      return;
    }
    setOcupado(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: autenticadorId,
        code: codigo,
      });
      if (error) throw error;
    } catch (error) {
      toast.error(mensagemErroMfa(error));
      setCodigo("");
    } finally {
      setOcupado(false);
    }
  }

  async function cancelar() {
    setOcupado(true);
    try {
      await aoCancelar();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void verificar();
      }}
    >
      <button
        type="button"
        disabled={ocupado}
        onClick={() => void cancelar()}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Cancelar e voltar para o login
      </button>
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-primary">
          Verificação em duas etapas
        </p>
        <h2 className="font-serif text-4xl tracking-tight">Digite o código.</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Abra o aplicativo autenticador e informe o código do Nódus
          {recuperandoSenha ? " para poder definir uma nova senha." : " para concluir a entrada."}
        </p>
      </div>
      {autenticadores.length > 1 ? (
        <div className="space-y-2">
          <Label htmlFor="autenticador-mfa">Autenticador</Label>
          <Select value={autenticadorId} onValueChange={setAutenticadorId}>
            <SelectTrigger id="autenticador-mfa" className="h-11 rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {autenticadores.map((fator) => (
                <SelectItem key={fator.id} value={fator.id}>
                  {fator.friendly_name || "Autenticador"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <CampoCodigo valor={codigo} aoMudar={setCodigo} />
      <Button type="submit" className="h-11 w-full rounded-xl" disabled={ocupado}>
        Verificar <ArrowRight className="ml-1 size-4" />
      </Button>
    </form>
  );
}
