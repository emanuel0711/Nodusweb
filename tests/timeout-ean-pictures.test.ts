import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { registerHooks } from "node:module";
import sharp from "sharp";

const startMock = `
export function createServerFn() {
  let validar = valor => valor;
  const builder = {
    inputValidator(fn) { validar = fn; return builder; },
    middleware() { return builder; },
    handler(fn) { return async ({ data }) => fn({ data: validar(data) }); },
  };
  return builder;
}`;

registerHooks({
  resolve(specifier, context, next) {
    const source =
      specifier === "@tanstack/react-start"
        ? startMock
        : specifier === "@tanstack/react-start/server"
          ? "export function getRequest() { return globalThis.__timeoutImageRequest; }"
          : specifier === "@/integrations/supabase/auth-middleware"
            ? "export const requireSupabaseAuth = {};"
            : null;
    return source
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(specifier, context);
  },
});

process.env.NODUS_IMAGE_OBSERVABILITY = "true";
const fetchOriginal = globalThis.fetch;
let imagem: Buffer;

before(async () => {
  imagem = await sharp({
    create: { width: 240, height: 240, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
});

after(() => {
  globalThis.fetch = fetchOriginal;
  delete process.env.NODUS_EAN_PICTURES_TIMEOUT_MS;
});

function respostaImagem(): Response {
  return new Response(imagem, { status: 200, headers: { "content-type": "image/png" } });
}

function esperaAbort(signal?: AbortSignal): Promise<Response> {
  return new Promise((_, reject) => {
    const abortar = () => reject(new DOMException("Abortado", "AbortError"));
    if (signal?.aborted) abortar();
    else signal?.addEventListener("abort", abortar, { once: true });
  });
}

const modulo = await import("../src/modules/imagens/busca-imagens.functions");
const { buscarCandidatosImagem, obterTimeoutEanPicturesMs } = modulo;

test("timeout específico aceita configuração válida e limita valor ao timeout geral", () => {
  process.env.NODUS_EAN_PICTURES_TIMEOUT_MS = "75";
  assert.equal(obterTimeoutEanPicturesMs(), 75);
  process.env.NODUS_EAN_PICTURES_TIMEOUT_MS = "99999";
  assert.equal(obterTimeoutEanPicturesMs(), 6000);
  process.env.NODUS_EAN_PICTURES_TIMEOUT_MS = "inválido";
  assert.equal(obterTimeoutEanPicturesMs(), 1500);
});

test("Cosmos permanece disponível quando EAN Pictures excede seu orçamento", async () => {
  process.env.NODUS_EAN_PICTURES_TIMEOUT_MS = "40";
  Object.assign(globalThis, {
    __timeoutImageRequest: new Request("https://teste.local"),
  });
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("upcitemdb")) return new Response("{}", { status: 404 });
    if (url.includes("cdn-cosmos")) return respostaImagem();
    if (url.includes("eanpictures")) return esperaAbort(init?.signal ?? undefined);
    return new Response("", { status: 404 });
  };

  const inicio = performance.now();
  const resultado = await buscarCandidatosImagem({
    data: { ean: "7897395031626", descricao: "ENERGETICO TNT 473ML ORIGINAL LT" },
  });

  assert.ok(performance.now() - inicio < 500);
  assert.equal(resultado.candidatos[0]?.source, "cosmos");
  const fonte = resultado.observabilidade?.fontes.find((item) => item.fonte === "ean_pictures");
  assert.equal(fonte?.timeouts, 1);
  assert.equal(fonte?.candidatosFinais, 0);
});

test("EAN Pictures ainda contribui quando responde antes do timeout", async () => {
  process.env.NODUS_EAN_PICTURES_TIMEOUT_MS = "200";
  Object.assign(globalThis, {
    __timeoutImageRequest: new Request("https://teste.local"),
  });
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("upcitemdb")) return new Response("{}", { status: 404 });
    if (url.includes("cdn-cosmos")) return new Response("", { status: 404 });
    if (url.includes("eanpictures")) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return respostaImagem();
    }
    return new Response("", { status: 404 });
  };

  const resultado = await buscarCandidatosImagem({
    data: { ean: "7897395031626", descricao: "ENERGETICO TNT 473ML ORIGINAL LT" },
  });

  assert.equal(resultado.candidatos[0]?.source, "ean_pictures");
  const fonte = resultado.observabilidade?.fontes.find((item) => item.fonte === "ean_pictures");
  assert.equal(fonte?.timeouts, 0);
  assert.equal(fonte?.candidatosFinais, 1);
});

test("cancelamento externo prevalece sobre o orçamento específico", async () => {
  process.env.NODUS_EAN_PICTURES_TIMEOUT_MS = "500";
  const controller = new AbortController();
  Object.assign(globalThis, {
    __timeoutImageRequest: new Request("https://teste.local", { signal: controller.signal }),
  });
  globalThis.fetch = (_input, init) => esperaAbort(init?.signal ?? undefined);
  setTimeout(() => controller.abort(), 20);

  const resultado = await buscarCandidatosImagem({
    data: { ean: "7897395031626", descricao: "ENERGETICO TNT 473ML ORIGINAL LT" },
  });
  const cancelamentos = resultado.observabilidade?.fontes.reduce(
    (total, fonte) => total + fonte.cancelamentos,
    0,
  );
  assert.ok((cancelamentos ?? 0) > 0);
  assert.equal(resultado.candidatos.length, 0);
});
