type StorageBasico = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function tokenDoUsuario(
  usuarioId: string,
  sessao: { user: { id: string }; access_token: string } | null,
): string {
  if (!sessao || sessao.user.id !== usuarioId || !sessao.access_token)
    throw new Error("A sessão mudou. Entre novamente antes de sincronizar as ofertas.");
  return sessao.access_token;
}
export interface EscopoOfertas {
  usuarioId: string;
  local: StorageBasico;
  sessao: StorageBasico;
}

/** Não atribui chaves legadas sem dono à próxima pessoa que entrar. */
export function criarEscopoOfertas(
  usuarioId: string,
  local: StorageBasico,
  sessao: StorageBasico,
): EscopoOfertas {
  if (!usuarioId.trim()) throw new Error("Usuário obrigatório para acessar ofertas salvas");
  const envolver = (storage: StorageBasico): StorageBasico => {
    const chave = (nome: string) => `nodus:usuario:${encodeURIComponent(usuarioId)}:${nome}`;
    return {
      getItem: (nome) => storage.getItem(chave(nome)),
      setItem: (nome, valor) => storage.setItem(chave(nome), valor),
      removeItem: (nome) => storage.removeItem(chave(nome)),
    };
  };
  return { usuarioId, local: envolver(local), sessao: envolver(sessao) };
}
