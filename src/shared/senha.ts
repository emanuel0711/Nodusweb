import { z } from "zod";

export const TAMANHO_MINIMO_SENHA = 8;
export const TAMANHO_MAXIMO_SENHA = 72;

const emailSchema = z.string().trim().email({ message: "Informe um e-mail válido" }).max(255);

/** Senha nova (cadastro ou redefinição): exige o mínimo atual. */
export const novaSenhaSchema = z
  .string()
  .min(TAMANHO_MINIMO_SENHA, {
    message: `A senha deve ter ao menos ${TAMANHO_MINIMO_SENHA} caracteres`,
  })
  .max(TAMANHO_MAXIMO_SENHA, {
    message: `A senha deve ter no máximo ${TAMANHO_MAXIMO_SENHA} caracteres`,
  });

/** Login não aplica o mínimo novo, para contas antigas com senhas de 6 ou 7 caracteres. */
export const credenciaisLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { message: "Informe sua senha" }).max(TAMANHO_MAXIMO_SENHA),
});

export const credenciaisCadastroSchema = z.object({
  email: emailSchema,
  password: novaSenhaSchema,
});

/** Traduz recusas de senha do Supabase Auth (vazada ou fraca); null se não for o caso. */
export function mensagemErroSenha(message: string): string | null {
  if (/password.*(breach|leak|pwned)|known.*compromised|compromised.*password/i.test(message))
    return "Essa senha apareceu em vazamentos conhecidos. Escolha outra senha.";
  if (/password.*weak|weak.*password/i.test(message)) return "Escolha uma senha mais forte.";
  return null;
}
