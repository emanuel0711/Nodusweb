/**
 * Confirmação no lugar do `confirm()` nativo. Use `await confirmar({...})` em
 * qualquer lugar (componente ou hook); o diálogo fica montado uma vez na raiz
 * (`<DialogoConfirmacao />`). Sem o diálogo montado, responde "não".
 */
export interface PedidoConfirmacao {
  titulo: string;
  descricao?: string;
  /** Lista mostrada abaixo da descrição (ex.: arquivos que serão excluídos). */
  itens?: string[];
  confirmar?: string;
  destrutiva?: boolean;
}

export interface ConfirmacaoPendente extends PedidoConfirmacao {
  responder: (confirmou: boolean) => void;
}

let mostrar: ((pedido: ConfirmacaoPendente) => void) | null = null;

export function registrarDialogoConfirmacao(
  exibir: ((pedido: ConfirmacaoPendente) => void) | null,
) {
  mostrar = exibir;
}

export function confirmar(pedido: PedidoConfirmacao): Promise<boolean> {
  return new Promise((resolver) => {
    if (!mostrar) {
      resolver(false);
      return;
    }
    mostrar({ ...pedido, responder: resolver });
  });
}
