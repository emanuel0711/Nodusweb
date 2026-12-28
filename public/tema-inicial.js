/*
 * Aplica o tema salvo antes da primeira pintura, para a tela de carregamento não
 * piscar clara para quem usa o tema escuro. Arquivo externo, e não script inline,
 * para continuar válido numa CSP com `script-src 'self'`. A chave é a mesma do AppShell.
 */
(function () {
  var temaSalvo = localStorage.getItem("nodus:tema");
  var escuro =
    temaSalvo === "dark" ||
    (temaSalvo === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", escuro);
})();
