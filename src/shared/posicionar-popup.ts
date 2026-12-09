/**
 * Posição de um pop-up ancorado a um controle, em coordenadas da janela.
 *
 * Abre embaixo do controle, alinhado à esquerda dele. Se não couber embaixo,
 * vira para cima; se não couber em nenhum dos dois, fica do lado com mais
 * espaço e é empurrado para dentro da janela. Sempre respeita a margem.
 */
export interface RetanguloAncora {
  topo: number;
  esquerda: number;
  base: number;
  direita: number;
}

export interface Tamanho {
  largura: number;
  altura: number;
}

export interface PosicaoPopup {
  topo: number;
  esquerda: number;
  lado: "abaixo" | "acima";
}

export function posicionarPopup(
  ancora: RetanguloAncora,
  popup: Tamanho,
  janela: Tamanho,
  distancia = 6,
  margem = 8,
): PosicaoPopup {
  const espacoAbaixo = janela.altura - margem - (ancora.base + distancia);
  const espacoAcima = ancora.topo - distancia - margem;
  const lado = popup.altura <= espacoAbaixo || espacoAbaixo >= espacoAcima ? "abaixo" : "acima";
  let topo = lado === "abaixo" ? ancora.base + distancia : ancora.topo - distancia - popup.altura;
  topo = Math.max(margem, Math.min(topo, janela.altura - margem - popup.altura));
  const esquerda = Math.max(
    margem,
    Math.min(ancora.esquerda, janela.largura - margem - popup.largura),
  );
  return { topo, esquerda, lado };
}
