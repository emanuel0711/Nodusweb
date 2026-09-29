/** Uma finalização por identidade; falhas permitem nova tentativa. */
export function criarFinalizadorLogin(
  executar: (usuarioId: string, vigente: () => boolean) => Promise<void>,
) {
  let ativo = true;
  let identidade: string | null = null;
  let geracao = 0;
  const tarefas = new Map<string, Promise<void>>();
  return {
    finalizar(usuarioId: string): Promise<void> {
      if (!ativo) return Promise.resolve();
      if (identidade !== usuarioId) {
        identidade = usuarioId;
        geracao++;
        tarefas.clear();
      }
      const existente = tarefas.get(usuarioId);
      if (existente) return existente;
      const atual = geracao;
      const vigente = () => ativo && geracao === atual;
      const tarefa = Promise.resolve()
        .then(async () => {
          if (vigente()) await executar(usuarioId, vigente);
        })
        .catch((error: unknown) => {
          if (tarefas.get(usuarioId) === tarefa) tarefas.delete(usuarioId);
          throw error;
        });
      tarefas.set(usuarioId, tarefa);
      return tarefa;
    },
    invalidar() {
      geracao++;
      identidade = null;
      tarefas.clear();
    },
    cancelar() {
      ativo = false;
      tarefas.clear();
    },
  };
}
