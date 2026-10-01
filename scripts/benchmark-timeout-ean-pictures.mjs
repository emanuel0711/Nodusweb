import { registerHooks } from "node:module";
import { readFile, writeFile } from "node:fs/promises";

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
          ? "export function getRequest() { return globalThis.__imageBenchmarkRequest; }"
          : specifier === "@/integrations/supabase/auth-middleware"
            ? "export const requireSupabaseAuth = {};"
            : null;
    return source
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(specifier, context);
  },
});

process.env.NODUS_IMAGE_OBSERVABILITY = "true";
Object.assign(globalThis, {
  __imageBenchmarkRequest: new Request("https://benchmark.local"),
});

const variante = process.argv[2];
const destino = process.argv[3];
const filtroIds = new Set(
  (process.argv[4] ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean),
);
if (!variante || !destino) {
  throw new Error("Informe a variante e o arquivo de saída.");
}

const base = JSON.parse(
  await readFile(
    new URL("../docs/avaliacoes/imagens/base-avaliacao-imagens.json", import.meta.url),
  ),
);
const { buscarCandidatosImagem } =
  await import("../src/modules/imagens/buscar-imagem.functions.ts");

const itens = [];
const itensAvaliados = filtroIds.size
  ? base.items.filter((item) => filtroIds.has(item.id))
  : base.items;
for (const item of itensAvaliados) {
  const inicio = performance.now();
  const resultado = await buscarCandidatosImagem({
    data: {
      ean: item.eans?.[0] ?? "",
      descricao: item.description,
      categoria: item.category,
    },
  });
  const duracaoObservadaMs = Math.round(performance.now() - inicio);
  itens.push({
    id: item.id,
    productType: item.productType,
    qualityLabel: item.qualityLabel,
    duracaoObservadaMs,
    candidatos: resultado.candidatos,
    observabilidade: resultado.observabilidade,
  });
  process.stdout.write(
    `${variante}: ${itens.length}/${itensAvaliados.length} ${item.id} ${duracaoObservadaMs}ms\n`,
  );
}

await writeFile(
  destino,
  `${JSON.stringify(
    {
      variante,
      coletadoEm: new Date().toISOString(),
      configuracao: {
        eanPicturesTimeoutMs: process.env.NODUS_EAN_PICTURES_TIMEOUT_MS ?? "general-default",
      },
      itens,
    },
    null,
    2,
  )}\n`,
);
