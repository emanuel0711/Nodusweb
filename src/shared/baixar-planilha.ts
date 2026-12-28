/** Entrega uma planilha .xlsx gerada na tela como download do navegador. */
export function baixarPlanilha(conteudo: ArrayBuffer, nomeArquivo: string): void {
  const url = URL.createObjectURL(
    new Blob([conteudo], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Alguns navegadores só leem o endereço depois do clique.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
