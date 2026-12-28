import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  analisarIdentidadeImagem,
  candidatoElegivelAprovacaoAutomatica,
  type DimensaoIdentidadeImagem,
} from "../src/modules/imagens/identidade-imagem";
import { recalcularScoreImagem } from "../src/modules/imagens/score-imagem";
import type {
  CandidatoImagemServidor,
  TipoProdutoImagem,
} from "../src/modules/imagens/busca-imagens.functions";

type CasoPrecisao = {
  id: string;
  scenario: string;
  productType: TipoProdutoImagem;
  target: string;
  candidateTitle: string;
  candidateUrl: string;
  source: string;
  eanExact: boolean;
  width: number;
  height: number;
  backgroundScore: number;
  identityExpectation: "INCOMPATIBLE" | "PLAUSIBLE" | "INSUFFICIENT_METADATA";
  qualityLabel: "UNVERIFIED";
};

const matriz = JSON.parse(
  await readFile(
    new URL("../docs/avaliacoes/imagens/matriz-precisao-imagens.json", import.meta.url),
    "utf8",
  ),
) as { items: CasoPrecisao[] };

function pontuar(caso: CasoPrecisao): CandidatoImagemServidor {
  return recalcularScoreImagem(
    {
      url: caso.candidateUrl,
      titulo: caso.candidateTitle,
      source: caso.source,
      score: 0,
      scoreDetails: [],
      width: caso.width,
      height: caso.height,
      backgroundScore: caso.backgroundScore,
      eanExato: caso.eanExact,
    },
    caso.target,
    caso.productType,
  );
}

function analisar(alvo: string, candidato: string, eanExato = false) {
  return analisarIdentidadeImagem(alvo, candidato, "https://cdn.example/imagem.jpg", eanExato);
}

test("matriz preserva cobertura dos riscos auditados sem inventar rótulo humano", () => {
  const cenários = new Set(matriz.items.map((item) => item.scenario));
  for (const cenário of [
    "different_brand",
    "different_size",
    "different_variant",
    "different_package",
    "different_family_brand_and_size",
    "single_unit_vs_multipack",
    "same_brand_different_product",
    "same_brand_different_flavor",
    "exact_ean",
    "valid_textual_candidate",
    "missing_brand_metadata",
    "missing_size_metadata",
  ]) {
    assert.ok(cenários.has(cenário), `cenário ausente: ${cenário}`);
  }
  assert.ok(matriz.items.every((item) => item.qualityLabel === "UNVERIFIED"));
});

test("Red Horse não pode ser aprovado como Red Bull apesar do score antigo", () => {
  const caso = matriz.items.find((item) => item.id === "marca-red-horse-red-bull");
  assert.ok(caso);
  const candidato = pontuar(caso);
  // Score histórico 66; marca e medida diferentes agora limitam a nota a 49.
  assert.equal(candidato.score, 49);
  assert.equal(candidato.identidade?.estado, "CONTRADICTORY");
  assert.deepEqual(candidato.identidade?.conflitos.sort(), ["marca", "medida"]);
  assert.equal(candidatoElegivelAprovacaoAutomatica(candidato, 50), false);
});

test("todos os conflitos auditados ficam inelegíveis para aprovação automática", () => {
  const incompatíveis = matriz.items.filter((item) => item.identityExpectation === "INCOMPATIBLE");
  assert.equal(incompatíveis.length, 9);

  for (const caso of incompatíveis) {
    const candidato = pontuar(caso);
    // Marca ou medida diferente limita a nota a 49; os demais conflitos
    // (variante, embalagem, multipack) mantêm o score histórico e dependem só
    // da identidade para não aprovar sozinhos.
    const limitaNota = candidato.identidade?.conflitos.some(
      (dimensao) => dimensao === "marca" || dimensao === "medida",
    );
    if (limitaNota) assert.ok(candidato.score <= 49, `nota sem teto em ${caso.id}`);
    else assert.ok(candidato.score >= 50, `o score histórico mudou em ${caso.id}`);
    assert.equal(candidato.identidade?.estado, "CONTRADICTORY", caso.id);
    assert.equal(candidatoElegivelAprovacaoAutomatica(candidato, 50), false, caso.id);
  }
});

test("dimensões comerciais conflitantes são diagnosticadas separadamente", () => {
  const conflitosEsperados = new Map<string, DimensaoIdentidadeImagem>([
    ["marca-shampoo", "marca"],
    ["tamanho-amaciante", "medida"],
    ["variante-refrigerante", "variante"],
    ["embalagem-cafe", "embalagem"],
    ["multipack-cerveja", "multipack"],
    ["familia-leite-condensado", "familia"],
    ["produto-brilhante", "apresentacao"],
    ["sabor-pizza", "sabor"],
  ]);

  for (const [id, dimensão] of conflitosEsperados) {
    const caso = matriz.items.find((item) => item.id === id);
    assert.ok(caso);
    assert.ok(pontuar(caso).identidade?.conflitos.includes(dimensão), id);
  }
});

test("medidas equivalentes são normalizadas antes da comparação", () => {
  for (const [alvo, candidato, esperado] of [
    ["AMACIANTE MARCA 2L", "Amaciante Marca 2000 ml", "2000ml"],
    ["LEITE MARCA 1 L", "Leite Marca 1000ML", "1000ml"],
    ["SUCO MARCA 0,5L", "Suco Marca 500 ml", "500ml"],
    ["SUCO MARCA 0.5 l", "Suco Marca 500ML", "500ml"],
    ["ARROZ MARCA 1KG", "Arroz Marca 1000 g", "1000g"],
    ["MASSA MARCA 500 G", "Massa Marca 0,5kg", "500g"],
  ]) {
    const identidade = analisar(alvo, candidato);
    assert.equal(identidade.dimensoes.medida.estado, "MATCH", `${alvo} / ${candidato}`);
    assert.ok(identidade.dimensoes.medida.alvo.includes(esperado));
    assert.ok(identidade.dimensoes.medida.candidato.includes(esperado));
    assert.equal(identidade.dimensoes.medida.explicitoAlvo, true);
    assert.equal(identidade.dimensoes.medida.explicitoCandidato, true);
    assert.equal(identidade.dimensoes.medida.confiancaAlvo, "HIGH");
    assert.ok(identidade.dimensoes.medida.originaisAlvo.length > 0);
  }
});

test("medida ausente é UNKNOWN e medida incompatível é CONFLICT", () => {
  const ausente = analisar("SHAMPOO DARLING 350ML", "Shampoo Darling");
  assert.equal(ausente.dimensoes.medida.estado, "UNKNOWN");
  assert.equal(ausente.estado, "UNKNOWN");

  const incompatível = analisar("SHAMPOO DARLING 350ML", "Shampoo Darling 500ml");
  assert.equal(incompatível.dimensoes.medida.estado, "CONFLICT");
  assert.equal(incompatível.estado, "CONTRADICTORY");
});

test("quantidades iguais de multipack combinam e quantidades diferentes conflitam", () => {
  const igual = analisar("CERVEJA HEINEKEN PACK 6 330ML", "Kit Cerveja Heineken 6 unidades 330ml");
  assert.equal(igual.dimensoes.multipack.estado, "MATCH");

  const diferente = analisar(
    "CERVEJA HEINEKEN PACK 6 330ML",
    "Pack Cerveja Heineken 12 unidades 330ml",
  );
  assert.equal(diferente.dimensoes.multipack.estado, "CONFLICT");
  assert.equal(diferente.estado, "CONTRADICTORY");
});

test("metadados incompletos permanecem em revisão e não viram conflito", () => {
  const incompletos = matriz.items.filter(
    (item) => item.identityExpectation === "INSUFFICIENT_METADATA",
  );
  assert.equal(incompletos.length, 2);
  for (const caso of incompletos) {
    const candidato = pontuar(caso);
    assert.equal(candidato.identidade?.estado, "UNKNOWN");
    assert.deepEqual(candidato.identidade?.conflitos, []);
    assert.equal(candidatoElegivelAprovacaoAutomatica(candidato, 50), false);
  }

  const alvoSemMarca = analisar("SHAMPOO 350ML", "Shampoo Darling 350ml");
  assert.equal(alvoSemMarca.dimensoes.marca.estado, "UNKNOWN");
  assert.equal(alvoSemMarca.estado, "UNKNOWN");
});

test("sinônimo comercial e nome abreviado não são tratados como contradição", () => {
  const sinônimo = analisar("SHAMPOO DARLING 350ML", "Xampu Darling 350 ml");
  assert.equal(sinônimo.estado, "COMPATIBLE");

  const abreviado = analisar("REFRIGERANTE COCA COLA 2L", "Coca-Cola PET 2 L");
  assert.equal(abreviado.estado, "UNKNOWN");
  assert.deepEqual(abreviado.conflitos, []);

  const atributoApósMedida = analisar(
    "MASSA ISABELA 400G SEMOLA",
    "Massa Isabela 400g Sêmola Parafuso",
  );
  assert.notEqual(atributoApósMedida.dimensoes.marca.estado, "CONFLICT");
});

test("EAN exato mantém elegibilidade mesmo com pouco texto descritivo", () => {
  const caso = matriz.items.find((item) => item.id === "ean-exato");
  assert.ok(caso);
  const candidato = pontuar(caso);
  assert.equal(candidato.identidade?.estado, "COMPATIBLE");
  assert.equal(candidato.identidade?.motivo, "ean_exato");
  assert.equal(candidatoElegivelAprovacaoAutomatica(candidato, 50), true);

  const textoConflitante = analisarIdentidadeImagem(
    "ENERGETICO RED HORSE 2L",
    "Energético Red Bull 355ml",
    "https://fonte-ean.example/produto",
    true,
  );
  assert.equal(textoConflitante.estado, "COMPATIBLE");
  assert.equal(textoConflitante.motivo, "ean_exato");
});

test("candidato textual completo e compatível continua aprovável", () => {
  const caso = matriz.items.find((item) => item.id === "texto-completo");
  assert.ok(caso);
  const candidato = pontuar(caso);
  assert.equal(candidato.identidade?.estado, "COMPATIBLE");
  assert.equal(candidatoElegivelAprovacaoAutomatica(candidato, 50), true);
});

test("fonte confiável e qualidade alta não vencem conflito de identidade", () => {
  const candidato = recalcularScoreImagem(
    {
      url: "https://fabricante.example/red-bull-355ml.jpg",
      titulo: "Energético Red Bull Lata 355ml",
      source: "oficial_fabricante",
      score: 0,
      scoreDetails: [],
      width: 2400,
      height: 2400,
      backgroundScore: 1,
      eanExato: false,
    },
    "ENERGETICO RED HORSE 2L",
    "industrializado",
  );
  // Fonte e qualidade máximas não tiram a nota do teto de marca/medida diferente.
  assert.equal(candidato.score, 49);
  assert.equal(candidato.identidade?.estado, "CONTRADICTORY");
  assert.equal(candidatoElegivelAprovacaoAutomatica(candidato, 50), false);
});
