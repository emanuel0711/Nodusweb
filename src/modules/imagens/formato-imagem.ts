import sharp, { type Metadata, type Sharp } from "sharp";

/**
 * Proteção dos decodificadores de imagem nas buscas de imagem.
 *
 * As imagens analisadas vêm de sites de terceiros. Antes de chegar ao sharp
 * (libvips e seus codecs: librsvg, libheif, etc.), o arquivo precisa começar
 * com a assinatura de um formato permitido. A extensão da URL e o
 * Content-Type não contam: um SVG servido como `foto.jpg` é recusado aqui e
 * nunca chega ao librsvg.
 *
 * - Formatos aceitos: JPEG, PNG e WebP (as imagens de produto usadas hoje).
 * - `limitInputPixels`: recusa imagens gigantes (bomba de descompressão).
 * - `failOn: "none"`: mantém o comportamento anterior para arquivos com
 *   pequenos defeitos de codificação.
 */

export type FormatoImagemPermitido = "jpeg" | "png" | "webp";

/** Maior imagem aceita, em pixels (largura × altura). 40 MP ≈ 8000 × 5000. */
export const LIMITE_PIXELS_ENTRADA = 40_000_000;

/**
 * Accept enviado ao baixar imagens: pede só os formatos aceitos, para que
 * CDNs que negociam formato (ex.: VTEX) entreguem WebP/JPEG em vez de AVIF.
 */
export const ACCEPT_IMAGEM = "image/webp,image/jpeg,image/png;q=0.9,image/*;q=0.5";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function comecaCom(bytes: Uint8Array, assinatura: number[], inicio = 0): boolean {
  if (bytes.length < inicio + assinatura.length) return false;
  return assinatura.every((byte, i) => bytes[inicio + i] === byte);
}

function ascii(texto: string): number[] {
  return [...texto].map((letra) => letra.charCodeAt(0));
}

/** Formato pelos bytes iniciais do arquivo; `null` quando não é JPEG, PNG nem WebP. */
export function detectarFormatoImagem(bytes: Uint8Array): FormatoImagemPermitido | null {
  if (comecaCom(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (comecaCom(bytes, PNG)) return "png";
  if (comecaCom(bytes, ascii("RIFF")) && comecaCom(bytes, ascii("WEBP"), 8)) return "webp";
  return null;
}

export type ImagemAberta =
  | { imagem: Sharp; metadata: Metadata; motivo: null }
  | { imagem: null; metadata: null; motivo: "formato_nao_permitido" };

/**
 * Abre a imagem no sharp somente se a assinatura for de um formato aceito e
 * o sharp ler o mesmo formato. Erros do sharp (inclusive o limite de pixels)
 * continuam sendo lançados, para cada busca tratar como já tratava.
 */
export async function abrirImagemSegura(buffer: Buffer): Promise<ImagemAberta> {
  const formato = detectarFormatoImagem(buffer);
  if (!formato) return { imagem: null, metadata: null, motivo: "formato_nao_permitido" };
  const imagem = sharp(buffer, { failOn: "none", limitInputPixels: LIMITE_PIXELS_ENTRADA });
  const metadata = await imagem.metadata();
  if (metadata.format !== formato)
    return { imagem: null, metadata: null, motivo: "formato_nao_permitido" };
  return { imagem, metadata, motivo: null };
}
