export const VERSAO_TERMOS = "2026-09-04";
const CHAVE = "nodus:aceite-oauth-pendente";
type Armazenamento = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function iniciarAceiteOAuth(storage: Armazenamento, nonce: string, agora = Date.now()) {
  storage.setItem(CHAVE, JSON.stringify({ nonce, criadoEm: agora }));
}

export function limparAceiteOAuth(storage: Armazenamento) {
  storage.removeItem(CHAVE);
}

/** Aceite explícito desta aba e deste fluxo; nunca reutiliza o marcador legado global. */
export async function concluirAceiteOAuth(
  storage: Armazenamento,
  search: string,
  registrar: () => Promise<void>,
  agora = Date.now(),
): Promise<boolean> {
  const salvo = storage.getItem(CHAVE);
  if (!salvo) return false;
  let pendente: { nonce?: string; criadoEm?: number };
  try {
    pendente = JSON.parse(salvo);
  } catch {
    return false;
  }
  const params = new URLSearchParams(search);
  if (
    !pendente ||
    typeof pendente.nonce !== "string" ||
    typeof pendente.criadoEm !== "number" ||
    params.has("error") ||
    params.get("aceite") !== pendente.nonce ||
    agora < pendente.criadoEm ||
    agora - pendente.criadoEm > 15 * 60_000
  )
    return false;
  await registrar();
  if (storage.getItem(CHAVE) === salvo) storage.removeItem(CHAVE);
  return true;
}
