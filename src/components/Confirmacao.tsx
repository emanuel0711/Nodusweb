import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { registrarDialogoConfirmacao, type ConfirmacaoPendente } from "./confirmar";

/** Diálogo único de confirmação (mesma aparência do app; Esc/fora = Cancelar). */
export function DialogoConfirmacao() {
  const [pendente, setPendente] = useState<ConfirmacaoPendente | null>(null);

  useEffect(() => {
    registrarDialogoConfirmacao((pedido) =>
      setPendente((anterior) => {
        anterior?.responder(false);
        return pedido;
      }),
    );
    return () => registrarDialogoConfirmacao(null);
  }, []);

  const responder = (confirmou: boolean) => {
    pendente?.responder(confirmou);
    setPendente(null);
  };

  return (
    <Dialog open={Boolean(pendente)} onOpenChange={(aberto) => !aberto && responder(false)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{pendente?.titulo}</DialogTitle>
          {pendente?.descricao ? <DialogDescription>{pendente.descricao}</DialogDescription> : null}
        </DialogHeader>
        {pendente?.itens?.length ? (
          <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-sm break-words">
            {pendente.itens.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => responder(false)}>
            Cancelar
          </Button>
          <Button
            variant={pendente?.destrutiva ? "destructive" : "default"}
            onClick={() => responder(true)}
          >
            {pendente?.confirmar ?? "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
