/**
 * Regras de senha da tela de autenticação (`src/routes/auth.tsx`).
 *
 * Política:
 * - Senhas **novas** (cadastro e redefinição) precisam ter entre
 *   {@link TAMANHO_MINIMO_SENHA} e {@link TAMANHO_MAXIMO_SENHA} caracteres.
 * - O **login** não aplica o mínimo novo. Contas antigas foram criadas com
 *   mínimos menores (6 e depois 8 caracteres) e precisam continuar entrando;
 *   elas só passam a seguir a regra nova quando trocarem a senha.
 * - A força da senha (mínimo e caracteres obrigatórios do painel) é checada
 *   pelo Supabase Auth no servidor. A checagem de senha vazada só existe no
 *   plano Pro e não está ligada. Aqui só traduzimos a recusa
 *   ({@link mensagemErroSenha}); a validação local é uma conveniência de
 *   interface, não uma barreira de segurança.
 */
import { z } from "zod";
import { desligarEvalDoZod } from "./zod-sem-eval";

desligarEvalDoZod();

/**
 * Mínimo para senhas novas, igual ao do painel do Supabase (Authentication →
 * Email). Era 6 até dez/2026 e 8 até 14/12/2026.
 */
export const TAMANHO_MINIMO_SENHA = 12;

/**
 * Máximo aceito, em **bytes UTF-8** (não em caracteres). O Supabase Auth usa
 * bcrypt e recusa senhas com mais de 72 bytes; letras acentuadas ocupam 2 bytes
 * e emojis 4, então 72 caracteres podem passar de 72 bytes.
 */
export const TAMANHO_MAXIMO_SENHA = 72;

/** Tamanho da senha em bytes UTF-8, a unidade em que o Supabase Auth mede o limite. */
export function bytesSenha(senha: string): number {
  return new TextEncoder().encode(senha).length;
}

const mensagemMaximo = `A senha deve ter no máximo ${TAMANHO_MAXIMO_SENHA} bytes (acentos e emojis contam mais de 1)`;

const emailSchema = z.string().trim().email({ message: "Informe um e-mail válido" }).max(255);

/**
 * Senha nova, usada no cadastro e na redefinição: aplica o mínimo atual, o
 * limite de bytes do Supabase e recusa senhas feitas só de espaços. Espaços
 * dentro da senha continuam permitidos e não são removidos.
 */
export const novaSenhaSchema = z
  .string()
  .min(TAMANHO_MINIMO_SENHA, {
    message: `A senha deve ter ao menos ${TAMANHO_MINIMO_SENHA} caracteres`,
  })
  .refine((senha) => senha.trim().length > 0, {
    message: "A senha não pode ter só espaços",
  })
  .refine((senha) => bytesSenha(senha) <= TAMANHO_MAXIMO_SENHA, { message: mensagemMaximo });

/**
 * Credenciais de login. Só exige senha não vazia, para não bloquear contas
 * antigas com senhas de 6 ou 7 caracteres. O Supabase confere a senha de fato.
 */
export const credenciaisLoginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, { message: "Informe sua senha" })
    .refine((senha) => bytesSenha(senha) <= TAMANHO_MAXIMO_SENHA, { message: mensagemMaximo }),
});

/** Credenciais de cadastro: e-mail válido e senha nova ({@link novaSenhaSchema}). */
export const credenciaisCadastroSchema = z.object({
  email: emailSchema,
  password: novaSenhaSchema,
});

/**
 * Traduz as recusas de senha do Supabase Auth para português.
 *
 * O Supabase pode recusar uma senha nova por ser fraca ou por aparecer em
 * vazamentos conhecidos (proteção "leaked password", via HaveIBeenPwned).
 * Os textos dessas recusas variam entre versões, por isso a busca é por
 * palavras-chave.
 *
 * @param message Mensagem de erro original do Supabase.
 * @returns A mensagem em português, ou `null` se o erro não for de senha.
 */
export function mensagemErroSenha(message: string): string | null {
  if (/password.*(breach|leak|pwned)|known.*compromised|compromised.*password/i.test(message))
    return "Essa senha apareceu em vazamentos conhecidos. Escolha outra senha.";
  if (/password.*weak|weak.*password/i.test(message)) return "Escolha uma senha mais forte.";
  return null;
}
