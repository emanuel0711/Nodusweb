/**
 * Busca do Catálogo sem diferenciar maiúsculas, acentos e cedilha. A busca
 * roda no Postgres (PostgREST, paginada), então o teste confere os filtros
 * gerados: o padrão de regex (`imatch`) é testado aqui como RegExp do JS,
 * que aceita a mesma sintaxe usada (classes de caracteres e literais).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  filtrosBuscaCatalogo,
  padraoSemAcento,
  tokensBuscaCatalogo,
} from "../src/modules/catalogo/catalogo.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

/** Mesma regra do Postgres `~*`: todas as palavras precisam aparecer. */
function encontra(busca: string, descricao: string): boolean {
  return tokensBuscaCatalogo(busca).every((token) =>
    new RegExp(padraoSemAcento(token), "i").test(descricao),
  );
}

test("busca: palavras normalizadas, sem acento, sem caixa e sem espaços sobrando", () => {
  assert.deepEqual(tokensBuscaCatalogo("  Açúcar   CRISTAL  "), ["acucar", "cristal"]);
  assert.deepEqual(tokensBuscaCatalogo("CAÇA caca"), ["caca"]);
  assert.deepEqual(tokensBuscaCatalogo("   "), []);
  assert.equal(tokensBuscaCatalogo("a b c d e f g h i j k").length, 8);
});

test("busca: caca/caça acha Cachaça e Caçador em qualquer grafia", () => {
  for (const busca of ["caca", "caça", "CAÇA", "Caca"]) {
    assert.ok(encontra(busca, "CACHAÇA 51 965ML") === false, "cachaça não contém 'caca' seguido");
    assert.ok(encontra(busca, "Caçador de sabores"), busca);
    assert.ok(encontra(busca, "PINGA CAÇA 1L"), busca);
  }
  for (const busca of ["cachaca", "cachaça", "CACHAÇA", "Cachaca"]) {
    assert.ok(encontra(busca, "Cachaça Ypioca 965ml"), busca);
    assert.ok(encontra(busca, "CACHACA YPIOCA 965ML"), busca);
  }
  for (const busca of ["acucar", "açúcar", "AÇUCAR", "Acúcar"]) {
    assert.ok(encontra(busca, "AÇÚCAR CRISTAL 5KG"), busca);
    assert.ok(encontra(busca, "Acucar refinado 1kg"), busca);
  }
});

test("busca: todas as vogais acentuadas, ü e ñ", () => {
  assert.ok(encontra("pao", "PÃO DE FORMA"));
  assert.ok(encontra("pão", "PAO DE FORMA"));
  assert.ok(encontra("cafe", "Café Pilão"));
  assert.ok(encontra("pilao", "Café Pilão"));
  assert.ok(encontra("feijao", "FEIJÃO CARIOCA"));
  assert.ok(encontra("agua", "ÁGUA MINERAL"));
  assert.ok(encontra("vo", "Vô Antônio"));
  assert.ok(encontra("antonio", "VÔ ANTÔNIO"));
  assert.ok(encontra("linguica", "LINGÜIÇA TOSCANA"));
  assert.ok(encontra("macarrao", "MACARRÃO À BOLONHESA"));
  assert.ok(encontra("a bolonhesa", "MACARRÃO À BOLONHESA"));
  assert.ok(encontra("pina", "PIÑA COLADA"));
  assert.ok(encontra("oleo", "ÓLEO DE SOJA"));
  assert.ok(encontra("ice", "ÍCE TEA"));
  assert.ok(encontra("pure", "PURÊ"));
  assert.ok(encontra("acai", "AÇAÍ"));
  assert.ok(!encontra("arroz", "FEIJÃO CARIOCA"));
});

test("busca: várias palavras em qualquer ordem e com pontuação", () => {
  assert.ok(encontra("coca 2l", "REFRIGERANTE COCA-COLA 2L"));
  assert.ok(encontra("2l coca", "REFRIGERANTE COCA-COLA 2L"));
  assert.ok(encontra("coca-cola", "REFRIGERANTE COCA-COLA 2L"));
  assert.ok(!encontra("coca-cola", "COCA COLA 2L"), "o hífen continua literal");
  assert.ok(encontra("1.5l", "AGUA 1.5L"));
  assert.ok(!encontra("1.5l", "AGUA 125L"), "o ponto não vira curinga");
  assert.ok(encontra("d'or", "PRESUNTO D'OR"));
  assert.ok(encontra("[x]^$|?+", "A [X]^$|?+ B"), "metacaracteres ficam literais");
});

test("busca: filtros do PostgREST seguros, um por palavra", () => {
  const filtros = filtrosBuscaCatalogo("Açúcar  cristal");
  assert.equal(filtros.length, 2);
  assert.match(filtros[0]!, /^description\.imatch\."[^"]+",ean\.ilike\."%acucar%"/);
  assert.match(filtros[0]!, /internal_code\.ilike\."%acucar%",promotion_code\.ilike\."%acucar%"$/);
  for (const payload of [
    "leite,user_id.neq.0",
    "a),or(id.not.is.null",
    'x" ,\\%*',
    "café; drop table products",
  ]) {
    for (const filtro of filtrosBuscaCatalogo(payload)) {
      // Fora das aspas só sobram os quatro filtros e as vírgulas entre eles.
      const semValores = filtro.replace(/"[^"]*"/g, '""');
      assert.equal(
        semValores,
        'description.imatch."",ean.ilike."",internal_code.ilike."",promotion_code.ilike.""',
        payload,
      );
      assert.doesNotMatch(filtro.replace(/^[^"]*"|"[^"]*$/g, ""), /\\/, payload);
    }
  }
  assert.deepEqual(filtrosBuscaCatalogo("   "), []);
});

test("busca: o catálogo usa os filtros normalizados em toda a base (servidor)", async () => {
  const hook = await ler("src/modules/catalogo/use-catalogo.ts");
  // A tabela aplica a seleção pela função compartilhada com a fila de imagens,
  // que monta um filtro normalizado por palavra.
  assert.match(hook, /aplicarSelecaoCatalogo\(/);
  const modulo = await ler("src/modules/catalogo/catalogo.ts");
  assert.match(modulo, /for \(const filtro of filtrosBuscaCatalogo\(termo\)\)/);
  assert.doesNotMatch(hook, /description\.ilike\.%\$\{termo\}%/);
  // A busca espera o usuário parar de digitar antes de consultar.
  assert.match(hook, /buscaAplicada/);
});
