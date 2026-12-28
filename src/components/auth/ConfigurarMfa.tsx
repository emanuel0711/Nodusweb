import { useState } from "react";
import type { Factor } from "@supabase/supabase-js";
import { ArrowLeft, Copy, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { confirmar } from "@/components/confirmar";
import { Button } from "@/components/ui/button";
import {
  iniciarAutenticador,
  mensagemErroMfa,
  TAMANHO_CODIGO,
  type NovoAutenticador,
} from "@/shared/mfa";
import { CampoCodigo } from "./CodigoMfa";

/** Cadastro e remoção de autenticadores. A sessão já passou pelo código, se havia um. */
export function ConfigurarMfa({
  autenticadores,
  aoMudar,
  aoVoltar,
}: {
  autenticadores: Factor[];
  /** Relê a conta no Supabase e atualiza a tela. */
  aoMudar: () => void;
  aoVoltar: () => void;
}) {
  const [novo, setNovo] = useState<NovoAutenticador | null>(null);
  const [codigo, setCodigo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const ativo = autenticadores.length > 0;

  async function executar(acao: () => Promise<void>) {
    if (ocupado) return;
    setOcupado(true);
    try {
      await acao();
    } catch (error) {
      toast.error(mensagemErroMfa(error));
    } finally {
      setOcupado(false);
    }
  }

  const iniciar = () =>
    executar(async () => {
      setCodigo("");
      setNovo(await iniciarAutenticador(supabase.auth.mfa));
    });

  const ativar = (factorId: string) =>
    executar(async () => {
      if (codigo.length !== TAMANHO_CODIGO) {
        toast.error(`Digite os ${TAMANHO_CODIGO} dígitos do código.`);
        return;
      }
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: codigo });
      if (error) {
        setCodigo("");
        throw error;
      }
      toast.success("Autenticador ativado. O próximo login vai pedir o código.");
      aoMudar();
    });

  const remover = (fator: Factor) =>
    executar(async () => {
      const ultimo = autenticadores.length === 1;
      const confirmou = await confirmar({
        titulo: `Remover ${fator.friendly_name || "autenticador"}?`,
        descricao: ultimo
          ? "O login volta a pedir só a senha."
          : "Os códigos deste autenticador deixam de funcionar.",
        confirmar: "Remover",
        destrutiva: true,
      });
      if (!confirmou) return;
      const { error } = await supabase.auth.mfa.unenroll({ factorId: fator.id });
      if (error) throw error;
      toast.success("Autenticador removido.");
      // O token atual continua valendo como verificado até ser renovado. Se a
      // renovação falhar, o Supabase corrige o nível na próxima automática.
      await supabase.auth.refreshSession();
      aoMudar();
    });

  async function copiarSegredo(segredo: string) {
    try {
      await navigator.clipboard.writeText(segredo);
      toast.success("Chave copiada.");
    } catch {
      toast.error("Não foi possível copiar. Selecione a chave e copie manualmente.");
    }
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={aoVoltar}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Voltar ao painel
      </button>
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-primary">
          Segurança
        </p>
        <h2 className="font-serif text-4xl tracking-tight">Verificação em duas etapas.</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {novo
            ? "Leia o QR Code com o aplicativo autenticador e digite o código que ele mostrar."
            : ativo
              ? "Ativada. O login pede a senha e o código do aplicativo."
              : "Desativada. Ative para que o login peça também um código do seu celular."}
        </p>
      </div>

      {novo ? (
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            void ativar(novo.id);
          }}
        >
          {/* Fundo branco fixo: no tema escuro, a câmera não leria o QR Code. */}
          <div className="mx-auto w-fit rounded-xl bg-white p-3">
            <img
              src={novo.qrCode}
              alt="QR Code para o aplicativo autenticador"
              className="size-44"
            />
          </div>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Não consegue ler o QR Code? Digite esta chave no aplicativo:
            </p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 select-all text-sm break-all">{novo.segredo}</code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copiarSegredo(novo.segredo)}
              >
                <Copy className="size-4" /> Copiar chave
              </Button>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              Guarde a chave em um lugar seguro, como um gerenciador de senhas. Com ela você
              recupera os códigos se perder o celular. Ela não será mostrada de novo.
            </p>
          </div>
          <CampoCodigo valor={codigo} aoMudar={setCodigo} />
          <Button type="submit" className="h-11 w-full rounded-xl" disabled={ocupado}>
            Ativar autenticador
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            disabled={ocupado}
            onClick={() => setNovo(null)}
          >
            Cancelar
          </Button>
        </form>
      ) : (
        <>
          {ativo ? (
            <ul className="space-y-3">
              {autenticadores.map((fator) => (
                <li key={fator.id} className="flex items-center gap-3">
                  <ShieldCheck className="size-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1 text-sm">
                    <strong className="block font-medium">
                      {fator.friendly_name || "Autenticador"}
                    </strong>
                    <span className="text-xs text-muted-foreground">
                      Desde {new Date(fator.created_at).toLocaleDateString("pt-BR")}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={ocupado}
                    onClick={() => void remover(fator)}
                  >
                    <Trash2 className="size-4" /> Remover
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <Button
            className="h-11 w-full rounded-xl"
            variant={ativo ? "outline" : "default"}
            disabled={ocupado}
            onClick={() => void iniciar()}
          >
            <Plus className="size-4" />
            {ativo ? "Adicionar outro autenticador" : "Ativar com aplicativo"}
          </Button>
          {autenticadores.length === 1 ? (
            <p className="text-xs leading-5 text-muted-foreground">
              Um segundo autenticador, em outro aparelho, evita ficar sem acesso se o celular for
              perdido.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
