import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  resumirAvaliacaoImagens,
  type ItemAvaliacaoImagem,
} from "../src/modules/imagens/avaliacao-qualidade-imagens";

test("base representativa mantém rótulos não verificados", async () => {
  const base = JSON.parse(
    await readFile(
      new URL("../docs/avaliacoes/imagens/base-avaliacao-imagens.json", import.meta.url),
      "utf8",
    ),
  );
  assert.ok(base.items.length >= 20);
  assert.ok(new Set(base.items.map((item: ItemAvaliacaoImagem) => item.category)).size >= 10);
  assert.ok(base.items.every((item: ItemAvaliacaoImagem) => item.qualityLabel === "UNVERIFIED"));
  assert.ok(base.items.some((item: ItemAvaliacaoImagem) => item.productType === "variable"));
  assert.ok(base.items.some((item: ItemAvaliacaoImagem) => item.eans.length > 1));
});

test("resumo não inventa qualidade nem percentil sem amostra suficiente", () => {
  const item: ItemAvaliacaoImagem = {
    id: "amostra",
    category: "BEBIDAS",
    productType: "industrialized",
    scenario: "teste",
    description: "PRODUTO",
    eans: [],
    candidates: [
      {
        source: "cosmos",
        url: "https://example/imagem",
        score: 70,
        technicalValidation: "VALID",
        rejectionReason: null,
      },
    ],
    selectedCandidate: "https://example/imagem",
    selectedSource: "cosmos",
    selectedScore: 70,
    qualityLabel: "UNVERIFIED",
    notes: "",
    metrics: { totalMs: 100, firstUsefulMs: 80, cacheOrigin: "nova", fallbackStages: 0 },
  };
  const resumo = resumirAvaliacaoImagens([item]);
  assert.equal(resumo.rotulados, 0);
  assert.equal(resumo.naoVerificados, 1);
  assert.equal(resumo.latencia.p95TotalMs, null);
  assert.equal(resumo.fontes[0]?.corretosOuAceitaveis, 0);
  assert.ok(resumo.limitacoes.length >= 2);
});
