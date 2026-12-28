/**
 * Verificação em duas etapas (TOTP) com o Supabase Auth.
 *
 * Conta sem autenticador confirmado entra só com a senha. Com autenticador, a
 * sessão da senha (`aal1`) só passa das telas do app depois do código (`aal2`).
 * Esta regra vale só para a interface; a trava no banco é outra etapa. Veja
 * docs/seguranca/MFA.md.
 */
import type { Factor, SupabaseClient, User } from "@supabase/supabase-js";

type ClienteMfa = SupabaseClient["auth"]["mfa"];

export const TAMANHO_CODIGO = 6;
const EMISSOR = "Nodus";

/** Abre a tela de autenticadores em `/auth` (exige sessão, e o código se já houver um). */
export const ROTA_CONFIGURAR_MFA = "/auth?configurar=mfa";

export function querConfigurarMfa(search: string): boolean {
  return new URLSearchParams(search).get("configurar") === "mfa";
}

/** Autenticadores que valem como segunda etapa. O app só cadastra TOTP. */
export function autenticadoresConfirmados(usuario: Pick<User, "factors">): Factor[] {
  return (usuario.factors ?? []).filter(
    (fator) => fator.factor_type === "totp" && fator.status === "verified",
  );
}

export type SituacaoMfa = "dispensado" | "exigido" | "indisponivel";

/**
 * Diz se a sessão atual ainda deve o código. O nível é lido do token local,
 * sem rede, e só quando há autenticador: conta sem segundo fator nunca é
 * barrada por falha aqui. Passe um `usuario` vindo de `getUser()` para decidir
 * com a lista atual; a cópia guardada na sessão pode estar desatualizada.
 */
export async function situacaoMfa(
  usuario: Pick<User, "factors">,
  mfa: Pick<ClienteMfa, "getAuthenticatorAssuranceLevel">,
): Promise<SituacaoMfa> {
  if (!autenticadoresConfirmados(usuario).length) return "dispensado";
  try {
    const { data, error } = await mfa.getAuthenticatorAssuranceLevel();
    if (error || !data.currentLevel) return "indisponivel";
    return data.currentLevel === "aal2" ? "dispensado" : "exigido";
  } catch {
    return "indisponivel";
  }
}

/** Só os dígitos: os aplicativos mostram o código como "123 456". */
export function normalizarCodigo(valor: string): string {
  return valor.replace(/\D/g, "").slice(0, TAMANHO_CODIGO);
}

/** O Supabase recusa dois autenticadores com o mesmo nome na conta. */
export function nomeNovoAutenticador(existentes: Pick<Factor, "friendly_name">[]): string {
  const usados = new Set(existentes.map((fator) => fator.friendly_name));
  let numero = 1;
  while (usados.has(`Autenticador ${numero}`)) numero++;
  return `Autenticador ${numero}`;
}

export interface NovoAutenticador {
  id: string;
  qrCode: string;
  segredo: string;
}

/** Remove cadastros abandonados (QR gerado e nunca confirmado) e gera um novo. */
export async function iniciarAutenticador(
  mfa: Pick<ClienteMfa, "listFactors" | "unenroll" | "enroll">,
): Promise<NovoAutenticador> {
  const lista = await mfa.listFactors();
  if (lista.error) throw lista.error;
  const mantidos: Factor[] = [];
  for (const fator of lista.data.all) {
    if (fator.factor_type !== "totp" || fator.status === "verified") {
      mantidos.push(fator);
      continue;
    }
    const { error } = await mfa.unenroll({ factorId: fator.id });
    // Já removido por outra aba ou pela limpeza do próprio Supabase.
    if (error && error.code !== "mfa_factor_not_found") throw error;
  }
  const { data, error } = await mfa.enroll({
    factorType: "totp",
    issuer: EMISSOR,
    friendlyName: nomeNovoAutenticador(mantidos),
  });
  if (error) throw error;
  return { id: data.id, qrCode: data.totp.qr_code, segredo: data.totp.secret };
}

const MENSAGENS_POR_CODIGO: Record<string, string> = {
  mfa_verification_failed:
    "Código incorreto ou vencido. Digite o código que aparece agora no aplicativo.",
  mfa_challenge_expired: "O código venceu. Digite o código que aparece agora no aplicativo.",
  mfa_verification_rejected: "A verificação foi recusada. Entre novamente.",
  mfa_ip_address_mismatch: "Sua conexão mudou durante a verificação. Tente novamente.",
  mfa_factor_not_found: "Este autenticador não está mais disponível. Recomece o processo.",
  too_many_enrolled_mfa_factors:
    "A conta atingiu o limite de autenticadores. Remova um antes de adicionar outro.",
  mfa_totp_enroll_not_enabled:
    "A verificação por aplicativo está desligada no Supabase. Ligue em Authentication → Multi-Factor.",
  mfa_totp_verify_not_enabled:
    "A verificação por aplicativo está desligada no Supabase. Ligue em Authentication → Multi-Factor.",
  insufficient_aal: "Confirme o código do autenticador antes de continuar.",
};

export function mensagemErroMfa(erro: unknown): string {
  const { code, message, name, status } = (erro ?? {}) as Partial<
    Record<"code" | "message" | "name", string> & { status: number }
  >;
  const conhecida = code ? MENSAGENS_POR_CODIGO[code] : undefined;
  if (conhecida) return conhecida;
  if (status === 429 || code === "over_request_rate_limit")
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (name === "AuthSessionMissingError") return "Sua sessão expirou. Entre novamente.";
  if (
    name === "AuthRetryableFetchError" ||
    (status ?? 0) >= 500 ||
    /failed to fetch|network/i.test(message ?? "")
  )
    return "Não foi possível conectar ao serviço. Verifique sua conexão e tente novamente.";
  return "Não foi possível concluir a verificação. Tente novamente.";
}
