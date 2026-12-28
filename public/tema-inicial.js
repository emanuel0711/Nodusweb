/*
 * Aplica o tema salvo antes da primeira pintura, para a tela de carregamento não
 * piscar clara para quem usa o tema escuro. Arquivo externo, e não script inline,
 * para continuar válido numa CSP com `script-src 'self'`. A chave é a mesma do AppShell.
 */
(function () {
  var temaSalvo = null;
  try {
    temaSalvo = localStorage.getItem("nodus:tema");
  } catch (erro) {
    // Armazenamento bloqueado pelo navegador: não há preferência a ler, então vale o
    // tema do sistema. Um erro aqui deixaria a página sem tema nenhum.
    console.warn("[Tema] Não foi possível ler a preferência salva:", erro);
  }
  var escuro =
    temaSalvo === "dark" ||
    (temaSalvo === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", escuro);
})();
