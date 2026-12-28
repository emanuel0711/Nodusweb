import type { Locator, Page } from "@playwright/test";

/** WCAG 2.2: texto comum e componentes de interface (foco, bordas, ícones). */
export const MINIMO_TEXTO = 4.5;
export const MINIMO_COMPONENTE = 3;

interface Medida {
  contraste: number;
  /** Cores finais (já compostas), para a mensagem de falha. */
  cor: string;
  fundo: string;
}

/**
 * Contraste de uma cor do elemento contra o que está atrás dela. O fundo é a soma
 * das camadas translúcidas dos ancestrais, pintadas num canvas: assim oklch,
 * color-mix e transparências viram a cor que aparece na tela.
 */
function medir(alvo: Locator, propriedade: "color" | "outlineColor"): Promise<Medida> {
  return alvo.evaluate((elemento, prop) => {
    const tela = document.createElement("canvas");
    tela.width = tela.height = 1;
    const pincel = tela.getContext("2d", { willReadFrequently: true })!;
    const pintar = (cor: string) => {
      pincel.fillStyle = cor;
      pincel.fillRect(0, 0, 1, 1);
      return [...pincel.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminancia = (rgb: number[]) => {
      const [r, g, b] = rgb.map((canal) => {
        const v = canal / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };

    // O contorno de foco fica fora do elemento: o fundo dele é o do pai.
    const inicio = prop === "outlineColor" ? elemento.parentElement : elemento;
    const camadas: string[] = [];
    for (let atual = inicio; atual; atual = atual.parentElement)
      camadas.unshift(getComputedStyle(atual).backgroundColor);
    let fundo = pintar("white");
    for (const camada of camadas) fundo = pintar(camada);
    const cor = pintar(getComputedStyle(elemento)[prop]);

    const [maior, menor] = [luminancia(cor), luminancia(fundo)].sort((a, b) => b - a);
    return {
      contraste: (maior! + 0.05) / (menor! + 0.05),
      cor: `rgb(${cor.join(", ")})`,
      fundo: `rgb(${fundo.join(", ")})`,
    };
  }, propriedade);
}

export const contrasteDoTexto = (alvo: Locator) => medir(alvo, "color");

/** Contorno de foco: espessura em px (0 quando não há) e contraste com o que o cerca. */
export async function contornoDeFoco(alvo: Locator): Promise<Medida & { espessura: number }> {
  const espessura = await alvo.evaluate((elemento) => {
    const estilo = getComputedStyle(elemento);
    return estilo.outlineStyle === "none" ? 0 : parseFloat(estilo.outlineWidth);
  });
  return { ...(await medir(alvo, "outlineColor")), espessura };
}

/** Tema salvo antes de abrir a página, sem transições: as cores medidas são as finais. */
export async function usarTema(
  page: Page,
  tema: "light" | "dark",
  sistema: "light" | "dark" = tema,
) {
  await page.emulateMedia({ colorScheme: sistema, reducedMotion: "reduce" });
  await page.addInitScript((valor) => localStorage.setItem("nodus:tema", valor), tema);
}

/** Aperta Tab até o elemento receber o foco, como quem navega só pelo teclado. */
export async function tabularAte(page: Page, alvo: Locator, limite = 80) {
  for (let i = 0; i < limite; i++) {
    await page.keyboard.press("Tab");
    if (await alvo.evaluate((elemento) => elemento === document.activeElement)) return;
  }
  throw new Error(`Tab não chegou em ${String(alvo)} em ${limite} passos.`);
}
