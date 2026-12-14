import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
process.env.NODUS_IMAGE_OBSERVABILITY = "true";
const chamadas: string[] = [];
let cancelar: AbortController | undefined;
let falhaTransitoriaFabricante = false;
Object.assign(globalThis, {
  __fonteAuditoria: async (fonte: string) => {
    chamadas.push(fonte);
    if (fonte === "base") cancelar?.abort();
    return {
      candidatos: [],
      falhaTransitoria: fonte === "fabricante" && falhaTransitoriaFabricante,
    };
  },
});
registerHooks({
  resolve(specifier, context, next) {
    const nome =
      specifier === "./busca-imagens.functions"
        ? "buscarCandidatosImagem"
        : specifier === "./busca-fabricantes.functions"
          ? "buscarCandidatosFabricante"
          : specifier === "./busca-web-imagens.functions"
            ? "buscarCandidatosWeb"
            : null;
    if (!nome) return next(specifier, context);
    const fonte =
      nome === "buscarCandidatosImagem"
        ? "base"
        : nome === "buscarCandidatosFabricante"
          ? "fabricante"
          : "web";
    return {
      url: `data:text/javascript,${encodeURIComponent(`export const ${nome}=()=>globalThis.__fonteAuditoria('${fonte}');`)}`,
      shortCircuit: true,
    };
  },
});
const { buscarCandidatosImagem } = await import("../src/modules/imagens/buscar-imagem.functions");
test("cancelamento após base impede fallback e não grava resultado em cache", async () => {
  cancelar = new AbortController();
  await assert.rejects(
    buscarCandidatosImagem({ data: { descricao: "cancelamento" }, signal: cancelar.signal }),
    { name: "AbortError" },
  );
  assert.deepEqual(chamadas, ["base"]);
  cancelar = undefined;
  chamadas.length = 0;
  await buscarCandidatosImagem({ data: { descricao: "cancelamento" } });
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);
});
test("consultas simultâneas compartilham busca; repetição usa cache", async () => {
  chamadas.length = 0;
  const [nova, compartilhada] = await Promise.all([
    buscarCandidatosImagem({ data: { descricao: "cache" } }),
    buscarCandidatosImagem({ data: { descricao: "cache" } }),
  ]);
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);
  assert.equal(nova.observabilidade?.pipeline.origem, "nova");
  assert.equal(compartilhada.observabilidade?.pipeline.origem, "compartilhada");
  const cache = await buscarCandidatosImagem({ data: { descricao: "cache" } });
  assert.equal(cache.observabilidade?.pipeline.origem, "cache");
  assert.equal(chamadas.length, 3);
});

test("falha transitória (429/503) chega ao resultado e não entra no cache", async () => {
  chamadas.length = 0;
  falhaTransitoriaFabricante = true;
  const primeira = await buscarCandidatosImagem({ data: { descricao: "transitoria" } });
  assert.equal(primeira.falhaTransitoria, true);
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);

  falhaTransitoriaFabricante = false;
  const segunda = await buscarCandidatosImagem({ data: { descricao: "transitoria" } });
  assert.equal(segunda.falhaTransitoria, false);
  assert.equal(segunda.observabilidade?.pipeline.origem, "nova");
  assert.deepEqual(chamadas, ["base", "fabricante", "web", "base", "fabricante", "web"]);
});
