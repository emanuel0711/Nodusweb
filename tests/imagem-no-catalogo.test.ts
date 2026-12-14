import assert from "node:assert/strict";
import test from "node:test";
import type { Produto } from "../src/modules/catalogo/catalogo";
import {
  alvosNoCatalogo,
  ORIGEM_IMAGEM_OFERTA,
  passosDesfazer,
  podeUsarNoCatalogo,
  selecaoInicial,
} from "../src/modules/ofertas/imagem-no-catalogo";

function produto(extra: Partial<Produto> & Pick<Produto, "id">): Produto {
  return {
    internal_code: null,
    promotion_code: null,
    ean: null,
    description: `PRODUTO ${extra.id}`,
    unit: "UN",
    unit_price: 10,
    cost: 5,
    category: null,
    image_url: null,
    ...extra,
  };
}

const NOVA = "https://zaffari.vteximg.com.br/arquivos/ids/1/a.jpg";
const catalogo = [
  produto({ id: "a", ean: "7891000100011", image_url: "https://antiga.test/a.jpg" }),
  // Mesmo cadastro visto por dois EANs (família), como o catálogo expande.
  produto({ id: "b", ean: "7891000200018" }),
  produto({ id: "b", ean: "7891000200025" }),
  produto({ id: "c", ean: "7891000300015", image_url: NOVA }),
  produto({ id: "kg", internal_code: "1663", unit: "KG", description: "ALCATRA KG" }),
];

test("alvos seguem a ordem dos códigos, um por cadastro, e marcam quem já usa a imagem", () => {
  const alvos = alvosNoCatalogo(
    {
      codigos: ["7891000200018", "7891000100011", "7891000200025", "7891000300015", "999"],
      porQuilo: false,
      imagem: NOVA,
    },
    catalogo,
  );
  assert.deepEqual(
    alvos.map((alvo) => [alvo.codigo, alvo.produtoId, alvo.jaUsa]),
    [
      ["7891000200018", "b", false],
      ["7891000100011", "a", false],
      ["7891000300015", "c", true],
    ],
  );
  assert.equal(alvos[1]?.imagemAtual, "https://antiga.test/a.jpg");
});

test("produto por quilo é encontrado pelo código interno", () => {
  const alvos = alvosNoCatalogo({ codigos: ["1663"], porQuilo: true, imagem: NOVA }, catalogo);
  assert.deepEqual(
    alvos.map((alvo) => alvo.produtoId),
    ["kg"],
  );
});

test("só o primeiro produto que ainda não usa a imagem vem marcado", () => {
  const alvos = alvosNoCatalogo(
    { codigos: ["7891000300015", "7891000100011", "7891000200018"], porQuilo: false, imagem: NOVA },
    catalogo,
  );
  assert.deepEqual(selecaoInicial(alvos), ["a"]);
  assert.deepEqual(selecaoInicial([]), []);
});

test("botão exige URL http(s) e algum produto que ainda não use a imagem", () => {
  const todos = alvosNoCatalogo(
    { codigos: ["7891000100011"], porQuilo: false, imagem: NOVA },
    catalogo,
  );
  assert.equal(podeUsarNoCatalogo(NOVA, todos), true);
  assert.equal(podeUsarNoCatalogo("javascript:alert(1)", todos), false);
  assert.equal(podeUsarNoCatalogo("", todos), false);
  const jaUsa = alvosNoCatalogo(
    { codigos: ["7891000300015"], porQuilo: false, imagem: NOVA },
    catalogo,
  );
  assert.equal(podeUsarNoCatalogo(NOVA, jaUsa), false);
  assert.equal(podeUsarNoCatalogo(NOVA, []), false);
});

test("desfazer devolve produto, candidato e pendentes ao estado anterior", () => {
  const passos = passosDesfazer({
    url: NOVA,
    produtos: [
      {
        produtoId: "a",
        imageUrl: "https://antiga.test/a.jpg",
        imageStatus: "found",
        imageLastCheckedAt: "2026-10-01T00:00:00Z",
        candidatoAnterior: null,
        pendentesRejeitados: ["p1", "p2"],
      },
      {
        produtoId: "b",
        imageUrl: null,
        imageStatus: "pending_approval",
        imageLastCheckedAt: null,
        candidatoAnterior: { id: "c9", status: "rejected", reviewedAt: "2026-11-01T00:00:00Z" },
        pendentesRejeitados: [],
      },
    ],
  });
  assert.deepEqual(passos, [
    {
      tipo: "produto",
      produtoId: "a",
      dados: {
        image_url: "https://antiga.test/a.jpg",
        image_status: "found",
        image_last_checked_at: "2026-10-01T00:00:00Z",
      },
    },
    { tipo: "remover_candidato", produtoId: "a", url: NOVA },
    { tipo: "reabrir_pendentes", ids: ["p1", "p2"] },
    {
      tipo: "produto",
      produtoId: "b",
      dados: { image_url: null, image_status: "pending_approval", image_last_checked_at: null },
    },
    {
      tipo: "restaurar_candidato",
      id: "c9",
      status: "rejected",
      reviewedAt: "2026-11-01T00:00:00Z",
    },
  ]);
  assert.equal(ORIGEM_IMAGEM_OFERTA, "manual_oferta");
});
