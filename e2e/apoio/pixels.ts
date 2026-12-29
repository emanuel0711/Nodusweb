import type { Page } from "@playwright/test";
import sharp from "sharp";

export type Rgb = [number, number, number];

/** Retângulo em px de CSS, relativo à janela. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Foto da janela em pixels: o que de fato aparece na tela, com desfoque e transparência. */
export async function fotografar(page: Page) {
  // Estilos recém-trocados só valem na foto depois de pintados.
  await page.evaluate(
    () => new Promise((pintado) => requestAnimationFrame(() => requestAnimationFrame(pintado))),
  );
  const { data, info } = await sharp(
    await page.screenshot({ scale: "css", animations: "disabled" }),
  )
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    /** Cores distintas dentro da área, arredondada para dentro. */
    coresEm({ x, y, width, height }: Area): Rgb[] {
      const cores = new Map<number, Rgb>();
      for (let linha = Math.ceil(y); linha < Math.floor(y + height); linha++)
        for (let coluna = Math.ceil(x); coluna < Math.floor(x + width); coluna++) {
          const inicio = (linha * info.width + coluna) * info.channels;
          const cor: Rgb = [data[inicio]!, data[inicio + 1]!, data[inicio + 2]!];
          cores.set((cor[0] << 16) | (cor[1] << 8) | cor[2], cor);
        }
      return [...cores.values()];
    },
  };
}

function luminancia(rgb: Rgb) {
  const [r, g, b] = rgb.map((canal) => {
    const v = canal / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Menor contraste da cor contra cada um dos fundos fotografados. */
export function menorContraste(cor: Rgb, fundos: Rgb[]) {
  if (!fundos.length) throw new Error("Nenhum pixel de fundo na área medida.");
  return Math.min(
    ...fundos.map((fundo) => {
      const [maior, menor] = [luminancia(cor), luminancia(fundo)].sort((a, b) => b - a);
      return (maior! + 0.05) / (menor! + 0.05);
    }),
  );
}
