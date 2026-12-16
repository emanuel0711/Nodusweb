/**
 * Cores dos status da Reativação, iguais em todos os componentes da aba:
 * verde vai para o Clube, amarelo pede uma escolha, vermelho está bloqueado,
 * cinza ficou só na sexta.
 */
import type { StatusReativacao } from "@/modules/reactivation/tipos";

export const CLASSE_PONTO_STATUS: Record<StatusReativacao, string> = {
  pronto: "bg-success",
  ambiguo: "bg-warn",
  preco_invalido: "bg-destructive",
  sem_codigo: "bg-destructive",
  so_sexta: "bg-muted-foreground/40",
};

export const CLASSE_TEXTO_STATUS: Record<StatusReativacao, string> = {
  pronto: "text-success",
  ambiguo: "text-warn-foreground",
  preco_invalido: "text-destructive",
  sem_codigo: "text-destructive",
  so_sexta: "text-muted-foreground",
};
