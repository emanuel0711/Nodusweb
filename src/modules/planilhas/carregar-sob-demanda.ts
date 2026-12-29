/**
 * Baixa um módulo pesado (o leitor/gerador de planilhas) só quando a ação
 * precisa dele. Sem conexão, ou com a página aberta desde antes de uma
 * publicação, o navegador rejeita o import com uma mensagem técnica em inglês;
 * quem chama recebe um erro que pode ir direto para a tela.
 */
export async function carregarSobDemanda<Modulo>(importar: () => Promise<Modulo>): Promise<Modulo> {
  try {
    return await importar();
  } catch (causa) {
    throw new Error(
      "o módulo de planilhas não carregou. Confira a internet e recarregue a página.",
      { cause: causa },
    );
  }
}
