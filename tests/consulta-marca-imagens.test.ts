import assert from "node:assert/strict";
import test from "node:test";
import { consultasImagem, expandirDescricaoImagem } from "../src/modules/imagens/consulta-imagem";
import { construirLexicoMarcas, marcaDoProduto } from "../src/modules/imagens/lexico-marcas";
import { recalcularScoreImagem } from "../src/modules/imagens/score-imagem";
import {
  analisarIdentidadeImagem,
  descritoresAusentes,
} from "../src/modules/imagens/identidade-imagem";

test("expande abreviações do ERP só para a busca de imagens", () => {
  assert.equal(
    expandirDescricaoImagem("BISC RECH NESTLE NEGRESCO 90G CHOC"),
    "biscoito recheado nestle negresco 90g chocolate",
  );
  assert.equal(expandirDescricaoImagem("SH INF JOHNSONS 200ML"), "shampoo infantil johnsons 200ml");
  assert.equal(expandirDescricaoImagem("COND JAYLUC 200G"), "condicionador jayluc 200g");
  assert.equal(
    expandirDescricaoImagem("DOCE 60G COCADA DE LEITE COND"),
    "doce 60g cocada de leite condensado",
  );
  assert.equal(
    expandirDescricaoImagem("BEB LACTEA UNIBABY 150G ABACAXI C/COCO GRF"),
    "bebida lactea unibaby 150g abacaxi com coco garrafa",
  );
});

test("guarda a vírgula decimal da medida", () => {
  assert.equal(
    expandirDescricaoImagem("ANEIS CEBOLA CONG BEM BRASIL 1,05KG"),
    "aneis cebola congelado bem brasil 1,05kg",
  );
});

test("consulta tira medida, embalagem e grade, mas mantém o tipo do produto", () => {
  assert.deepEqual(consultasImagem("QJ ST CLARA 150G BURRATA BUFALA CREME PT"), [
    "queijo santa clara burrata bufala creme",
  ]);
  assert.deepEqual(consultasImagem("POTE PLASUTIL 4L TRAVA MAIS C/ESCORREDOR A1"), [
    "pote plasutil trava mais escorredor",
  ]);
  assert.deepEqual(consultasImagem(""), []);
});

test("com marca, acrescenta a consulta curta tipo + marca", () => {
  assert.deepEqual(consultasImagem("SH SEDA 325ML PRETOS LUMINOSOS", ["seda"]), [
    "shampoo seda pretos luminosos",
    "shampoo pretos seda",
  ]);
  // Marca que não está na descrição não entra.
  assert.deepEqual(consultasImagem("SH SEDA 325ML", ["dove"]), ["shampoo seda"]);
});

const CATALOGO = [
  "MOLHO PRONTO ODERICH 340G",
  "MOLHO TOMATE ODERICH 300G TRADICIONAL",
  "ERVILHA ODERICH 200G",
  "SH SEDA 325ML PRETOS LUMINOSOS",
  "COND SEDA 325ML CACHOS",
  "SH PALMOLIVE 350ML HIALURONICO",
  "SABONETE PALMOLIVE 85G",
  "REQUEIJAO ST CLARA 180G LIGHT",
  "MANTEIGA ST CLARA 200G",
  "LEITE COND PIRACANJUBA 395G",
  "CREME LEITE PIRACANJUBA 200G",
  "LEITE COND ITALAC 395G",
  "CREME LEITE ITALAC 200G",
  "MASSA ESPAGUETE 500G",
  "MASSA PARAFUSO 500G",
  "MASSA PENNE 500G",
  "TORRESMO ST MASSA 40G",
  "PAO MASSA 40G",
  "SALGADINHO CHIPS 40G",
  "BATATA CHIPS 90G",
];

test("léxico de marcas: palavra antes da medida em 2+ produtos, fora tipos e genéricos", () => {
  const lexico = construirLexicoMarcas(CATALOGO);
  for (const marca of ["oderich", "seda", "palmolive", "clara", "piracanjuba", "italac"])
    assert.ok(lexico.has(marca), marca);
  // "massa" é o tipo de vários cadastros; "chips" é genérica.
  assert.ok(!lexico.has("massa"));
  assert.ok(!lexico.has("chips"));
  assert.ok(!lexico.has("pronto"));
});

test("marca do produto pelo léxico ignora o tipo e abreviações", () => {
  const lexico = construirLexicoMarcas(CATALOGO);
  assert.deepEqual(marcaDoProduto("QJ ST CLARA 150G BURRATA", lexico), ["clara"]);
  assert.deepEqual(marcaDoProduto("MOLHO PRONTO ODERICH 340G", lexico), ["oderich"]);
  assert.deepEqual(marcaDoProduto("PRODUTO SEM MARCA 1KG", lexico), []);
  assert.deepEqual(marcaDoProduto("MOLHO PRONTO ODERICH 340G", new Set()), []);
});

const URL = "https://zaffari.vteximg.com.br/arquivos/ids/1/1-00.jpg";

test("marca pelo léxico corrige o falso conflito da ordem do ERP", () => {
  const lexico = construirLexicoMarcas(CATALOGO);
  const descricao = "MOLHO PRONTO ODERICH 340G";
  const titulo = "Molho de Tomate Oderich Tradicional 340g";
  // Comparação antiga: "molho pronto oderich" contra "molho tomate oderich" = conflito.
  const antigo = analisarIdentidadeImagem(descricao, titulo, URL, false);
  assert.equal(antigo.dimensoes.marca.estado, "CONFLICT");
  const novo = analisarIdentidadeImagem(expandirDescricaoImagem(descricao), titulo, URL, false, {
    marca: marcaDoProduto(descricao, lexico),
    marcasConhecidas: lexico,
  });
  assert.equal(novo.dimensoes.marca.estado, "MATCH");
  assert.notEqual(novo.estado, "CONTRADICTORY");
});

test("outra marca conhecida no achado continua sendo conflito", () => {
  const lexico = construirLexicoMarcas(CATALOGO);
  const descricao = "LEITE COND PIRACANJUBA 395G";
  const resultado = analisarIdentidadeImagem(
    expandirDescricaoImagem(descricao),
    "Leite Condensado Italac 395g",
    URL,
    false,
    { marca: marcaDoProduto(descricao, lexico), marcasConhecidas: lexico },
  );
  assert.equal(resultado.estado, "CONTRADICTORY");
  assert.deepEqual(resultado.conflitos, ["marca"]);
});

test("achado sem marca conhecida fica para revisão, não conflita", () => {
  const lexico = construirLexicoMarcas(CATALOGO);
  const descricao = "LEITE COND PIRACANJUBA 395G";
  const resultado = analisarIdentidadeImagem(
    expandirDescricaoImagem(descricao),
    "Leite Condensado 395g",
    URL,
    false,
    { marca: marcaDoProduto(descricao, lexico), marcasConhecidas: lexico },
  );
  assert.equal(resultado.dimensoes.marca.estado, "UNKNOWN");
  assert.equal(resultado.estado, "UNKNOWN");
});

test("palavra do produto ausente no achado impede a aprovação automática", () => {
  const lexico = construirLexicoMarcas(CATALOGO);
  const opcoes = (descricao: string) => ({
    marca: marcaDoProduto(descricao, lexico),
    marcasConhecidas: lexico,
  });
  const hialuronico = "SH PALMOLIVE 350ML HIALURONICO";
  const kids = analisarIdentidadeImagem(
    expandirDescricaoImagem(hialuronico),
    "Shampoo Palmolive Kids 350ml",
    URL,
    false,
    opcoes(hialuronico),
  );
  assert.equal(kids.estado, "UNKNOWN");
  const seda = "SH SEDA 325ML PRETOS LUMINOSOS";
  const certo = analisarIdentidadeImagem(
    expandirDescricaoImagem(seda),
    "Shampoo Seda Pretos Luminosos 325ml",
    URL,
    false,
    opcoes(seda),
  );
  assert.equal(certo.estado, "COMPATIBLE");
});

test("descritores aceitam abreviação de um lado e palavra inteira do outro", () => {
  assert.deepEqual(
    descritoresAusentes("shampoo dove hidrat intensa", "Shampoo Dove Hidratação Intensa 400ml"),
    [],
  );
  assert.deepEqual(descritoresAusentes("shampoo palmolive hialuronico", "Shampoo Palmolive Kids"), [
    "hialuronico",
  ]);
});

test("SC do ERP vira sache na descrição e sai da consulta, como GRF, PT e VD", () => {
  assert.equal(
    expandirDescricaoImagem("AMACIANTE CONC DOWNY 750ML BRISA SUAVE SC"),
    "amaciante concentrado downy 750ml brisa suave sache",
  );
  assert.deepEqual(consultasImagem("AMACIANTE CONC DOWNY 750ML BRISA SUAVE SC", ["downy"]), [
    "amaciante concentrado downy brisa suave",
    "amaciante concentrado downy",
  ]);
});

test("saco e sache são a mesma embalagem na identidade da imagem", () => {
  const lexico = construirLexicoMarcas([...CATALOGO, "AMACIANTE DOWNY 1L", "SABAO DOWNY 1KG"]);
  const descricao = "AMACIANTE CONC DOWNY 900ML BRISA SUAVE SC";
  const opcoes = { marca: marcaDoProduto(descricao, lexico), marcasConhecidas: lexico };
  for (const titulo of [
    "Amaciante Concentrado Downy Brisa Suave Saco 900ml",
    "Amaciante Concentrado Downy Brisa Suave Sachê 900ml",
  ]) {
    const resultado = analisarIdentidadeImagem(
      expandirDescricaoImagem(descricao),
      titulo,
      URL,
      false,
      opcoes,
    );
    assert.equal(resultado.dimensoes.embalagem.estado, "MATCH", titulo);
    assert.equal(resultado.estado, "COMPATIBLE", titulo);
  }
  // Cadastro que já diz "SACO" bate com o achado que diz "sachê".
  const saco = analisarIdentidadeImagem(
    "racao gato saco 1kg",
    "Ração para Gato Sachê 1kg",
    URL,
    false,
  );
  assert.equal(saco.dimensoes.embalagem.estado, "MATCH");
});

test("saco e sache não contam como palavra ausente", () => {
  assert.deepEqual(descritoresAusentes("racao gato saco", "Ração para Gato Sachê 1kg"), []);
  assert.deepEqual(descritoresAusentes("racao gato sache", "Ração para Gato Saco 1kg"), []);
  assert.deepEqual(descritoresAusentes("racao gato saco", "Ração para Gato Lata 1kg"), ["saco"]);
});

test("saco e sache valem o mesmo na pontuação por descrição", () => {
  const candidato = (titulo: string) =>
    recalcularScoreImagem(
      {
        url: URL,
        titulo,
        source: "zaffari",
        score: 0,
        scoreDetails: [],
        width: 1000,
        height: 1000,
        backgroundScore: 1,
        eanExato: false,
      },
      "racao gato sache 1kg",
      "industrializado",
    );
  assert.equal(candidato("Ração Gato Saco 1kg").score, candidato("Ração Gato Sachê 1kg").score);
});
