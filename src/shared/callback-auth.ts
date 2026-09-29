export function ehRecuperacaoDeSenha(search: string, hash: string): boolean {
  return (
    new URLSearchParams(search).get("reset") === "1" ||
    new URLSearchParams(hash.replace(/^#/, "")).get("type") === "recovery"
  );
}

/** Não mostra a descrição arbitrária devolvida na URL do provedor. */
export function erroCallbackAuth(search: string, hash: string): string | null {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  const error = query.get("error") || fragment.get("error");
  const code = query.get("error_code") || fragment.get("error_code");
  if (!error && !code) return null;
  if (code === "otp_expired") return "Este link expirou ou já foi usado. Solicite um novo link.";
  if (error === "access_denied")
    return "A autorização foi cancelada ou recusada. Tente entrar novamente.";
  return "Não foi possível concluir a autenticação. Solicite um novo link ou tente entrar novamente.";
}
