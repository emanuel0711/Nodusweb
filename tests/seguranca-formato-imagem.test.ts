import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";
import {
  ACCEPT_IMAGEM,
  abrirImagemSegura,
  detectarFormatoImagem,
  LIMITE_PIXELS_ENTRADA,
} from "../src/modules/imagens/formato-imagem.ts";

const BUSCAS = [
  "src/modules/imagens/busca-imagens.functions.ts",
  "src/modules/imagens/busca-web-imagens.functions.ts",
  "src/modules/imagens/busca-fabricantes.functions.ts",
];

function imagemBase() {
  return sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } },
  });
}

const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#fff"/></svg>',
);

test("aceita JPEG, PNG e WebP de verdade e lê o mesmo formato no sharp", async () => {
  for (const [formato, buffer] of [
    ["jpeg", await imagemBase().jpeg().toBuffer()],
    ["png", await imagemBase().png().toBuffer()],
    ["webp", await imagemBase().webp().toBuffer()],
  ] as const) {
    assert.equal(detectarFormatoImagem(buffer), formato);
    const aberta = await abrirImagemSegura(buffer);
    assert.equal(aberta.motivo, null, formato);
    assert.equal(aberta.metadata?.width, 200);
    assert.equal(aberta.metadata?.height, 200);
  }
});

test("SVG disfarçado de imagem nunca chega ao sharp", async () => {
  assert.equal(detectarFormatoImagem(SVG), null);
  assert.deepEqual(await abrirImagemSegura(SVG), {
    imagem: null,
    metadata: null,
    motivo: "formato_nao_permitido",
  });
  // Com espaço ou BOM antes da tag continua recusado.
  const comBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), SVG]);
  assert.equal(detectarFormatoImagem(comBom), null);
});

test("recusa outros formatos, HTML e arquivos curtos ou truncados", async () => {
  const gif = await imagemBase().gif().toBuffer();
  const tiff = await imagemBase().tiff().toBuffer();
  const avif = await imagemBase()
    .avif()
    .toBuffer()
    .catch(() => null);
  for (const buffer of [
    gif,
    tiff,
    ...(avif ? [avif] : []),
    Buffer.from("<!doctype html><html></html>"),
    Buffer.from([0xff, 0xd8]),
    Buffer.from("RIFF\0\0\0\0WAVE"),
    Buffer.alloc(0),
  ]) {
    assert.equal(detectarFormatoImagem(buffer), null);
    assert.equal((await abrirImagemSegura(buffer)).motivo, "formato_nao_permitido");
  }
});

test("assinatura de um formato com conteúdo de outro é recusada", async () => {
  // Começa como PNG, mas o resto é um SVG: o sharp não lê PNG.
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const falso = Buffer.concat([png, SVG]);
  assert.equal(detectarFormatoImagem(falso), "png");
  const resultado = await abrirImagemSegura(falso).catch(() => "erro_sharp" as const);
  assert.ok(resultado === "erro_sharp" || resultado.motivo === "formato_nao_permitido");
});

test("imagem acima do limite de pixels é recusada pelo sharp", async () => {
  const lado = Math.ceil(Math.sqrt(LIMITE_PIXELS_ENTRADA)) + 10;
  const enorme = await sharp({
    create: { width: lado, height: lado, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await assert.rejects(async () => {
    const aberta = await abrirImagemSegura(enorme);
    assert.equal(aberta.motivo, null);
    await aberta.imagem!.resize(48, 48, { fit: "fill" }).raw().toBuffer();
  }, /pixel limit/i);
});

test("as três buscas usam só a análise única, que passa pela abertura segura", async () => {
  assert.doesNotMatch(ACCEPT_IMAGEM, /avif|svg|\*\/\*/);
  const analise = await readFile(
    new URL("../src/modules/imagens/analise-imagem.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(analise, /\bsharp\(/);
  assert.doesNotMatch(analise, /from "sharp"/);
  assert.match(analise, /abrirImagemSegura\(buffer\)/);
  assert.match(analise, /Accept: ACCEPT_IMAGEM/);
  assert.doesNotMatch(analise, /image\/avif/);
  for (const caminho of BUSCAS) {
    const codigo = await readFile(new URL(`../${caminho}`, import.meta.url), "utf8");
    assert.doesNotMatch(codigo, /\bsharp\(/, caminho);
    assert.doesNotMatch(codigo, /from "sharp"/, caminho);
    assert.doesNotMatch(codigo, /baixarRespostaLimitada|\bfetch\(/, caminho);
    assert.match(codigo, /from "\.\/analise-imagem"/, caminho);
    assert.doesNotMatch(codigo, /image\/avif/, caminho);
  }
});
