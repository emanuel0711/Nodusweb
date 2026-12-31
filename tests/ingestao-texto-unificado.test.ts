/**
 * Um leitor só para planilha e texto digitado: célula com nome, preços e limite
 * juntos e limite escrito no nome do produto passam por `interpretar-texto.ts`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { processarLinhasOfertas } from "../src/modules/ofertas/processar-ofertas.ts";
import { montarPreviaDoTexto } from "../src/modules/ofertas/previa-texto.ts";
import {
  aplicarMapeamento,
  contarTextosSemPreco,
  erroDoMapeamento,
  type ColunasMapeadas,
} from "../src/modules/planilhas/ingestao/index.ts";
import {
  lerTextoDaCelula,
  separarLimiteDoNome,
} from "../src/modules/planilhas/ingestao/aplicar-mapeamento.ts";
import { catalogoDaFixture, lerComoATela, matrizDoHorti, xlsx } from "./ingestao-apoio.ts";

const ARROZ = "ARROZ BLUE VILLE 5KG PARBO";

/** Linhas de uma planilha que foi para o diálogo, aceitando a sugestão. */
async function aceitarSugestao(matriz: unknown[][]) {
  const { leitura, deteccao } = await lerComoATela(xlsx(matriz));
  assert.equal(deteccao.tipo, "ambiguo");
  const sugestao = deteccao.tipo === "ambiguo" ? deteccao.sugestao : null;
  assert.equal(erroDoMapeamento(leitura, sugestao!), null);
  return {
    colunas: sugestao!.colunas,
    linhas: aplicarMapeamento(leitura, sugestao!),
    semPreco: contarTextosSemPreco(leitura, sugestao!),
  };
}

test("célula com nome, preços e limite: o diálogo sugere e a linha sai canônica", async () => {
  const { colunas, linhas, semPreco } = await aceitarSugestao([
    ["PRODUTO"],
    [`${ARROZ} 18,99 CLUBE 17,99 LIM 6 CPF`],
    ["CAFE ALFA 500G R$ 21.99 normal 19.99 clube"],
    ["LEITE ALFA 1L CLUBE 4,49 NORMAL 4,99 LIMITE 12 UN"],
    ["FEIJAO CAMIL 1KG PROMOÇÃO 8,49 CLUBE 7,99"],
  ]);
  assert.deepEqual(colunas, { textoComPrecos: 0 });
  assert.equal(semPreco, 0);
  assert.deepEqual(linhas, [
    { PRODUTO: ARROZ, OFERTA: 18.99, CLUBE: 17.99, LIMITE: "LIM 6 CPF" },
    { PRODUTO: "CAFE ALFA 500G", OFERTA: 21.99, CLUBE: 19.99 },
    { PRODUTO: "LEITE ALFA 1L", OFERTA: 4.99, CLUBE: 4.49, LIMITE: "LIMITE 12 UN" },
    { PRODUTO: "FEIJAO CAMIL 1KG", OFERTA: 8.49, CLUBE: 7.99 },
  ]);
  // A ordem das chaves importa: a busca de limite segue a ordem das colunas.
  assert.deepEqual(Object.keys(linhas[0]!), ["PRODUTO", "OFERTA", "CLUBE", "LIMITE"]);
});

test("preços numa coluna e nome em outra: o nome de apoio nunca aparece", async () => {
  const { colunas, linhas } = await aceitarSugestao([
    ["PRODUTO", "PREÇO"],
    [ARROZ, "18,99 CLUBE 17,99 LIM 6 CPF"],
    ["CAFE ALFA 500G", "21,99 / 19,99 CLUBE"],
  ]);
  assert.deepEqual(colunas, { nome: 0, textoComPrecos: 1 });
  assert.deepEqual(linhas, [
    { PRODUTO: ARROZ, OFERTA: 18.99, CLUBE: 17.99, LIMITE: "LIM 6 CPF" },
    { PRODUTO: "CAFE ALFA 500G", OFERTA: 21.99, CLUBE: 19.99 },
  ]);
});

test("na dúvida a célula continua inteira como nome, sem preço, e é contada", () => {
  const duvidas = [
    "CAFE ALFA 500G 21,99 19,99", // qual é o Clube?
    "CAFE ALFA 500G 19,99 CLUBE LIM 3", // só o Clube: exportaria Preço 0
    "CAFE ALFA 500G DE 25,99 POR 21,99 CLUBE 19,99 LIM 3",
    "CAFE ALFA 500G 19,99 CLUBE 21,99", // Clube maior
    "COCA COLA 2L 2 POR 15,00",
    "SABAO ALFA LEVE 3 PAGUE 2 9,99",
    "CAFE ALFA 500G 21,99 CLUBE 19,99\nLEITE ALFA 1L 4,99 CLUBE 4,49", // dois produtos
    "21,99 / 19,99",
    "CAFE ALFA 500G",
  ];
  const leitura = { matriz: [["PRODUTO"], ...duvidas.map((texto) => [texto])] };
  const mapeamento = { indiceCabecalho: 0, colunas: { textoComPrecos: 0 } };
  assert.deepEqual(
    aplicarMapeamento(leitura, mapeamento),
    duvidas.map((PRODUTO) => ({ PRODUTO })),
  );
  assert.equal(contarTextosSemPreco(leitura, mapeamento), duvidas.length);
});

test("um preço só é o normal; conta como sem Clube, a não ser que haja a coluna", () => {
  const leitura = {
    matriz: [
      ["PRODUTO", "CLUBE"],
      ["CARVAO ALFA 3KG 15,90", 13.9],
    ],
  };
  const ler = (colunas: ColunasMapeadas) => {
    const mapeamento = { indiceCabecalho: 0, colunas };
    return [aplicarMapeamento(leitura, mapeamento)[0], contarTextosSemPreco(leitura, mapeamento)];
  };
  assert.deepEqual(ler({ textoComPrecos: 0 }), [{ PRODUTO: "CARVAO ALFA 3KG", OFERTA: 15.9 }, 1]);
  assert.deepEqual(ler({ textoComPrecos: 0, precoClube: 1 }), [
    { PRODUTO: "CARVAO ALFA 3KG", OFERTA: 15.9, CLUBE: 13.9 },
    0,
  ]);
});

test("limite no nome: só sai quando é claro", () => {
  assert.deepEqual(separarLimiteDoNome(`${ARROZ} LIM 6 CPF`), { nome: ARROZ, limite: "LIM 6 CPF" });
  assert.deepEqual(separarLimiteDoNome("PALETA SUINA KG LIMITE DE 06KG POR"), {
    nome: "PALETA SUINA KG",
    limite: "LIMITE DE 06KG POR",
  });
  assert.deepEqual(separarLimiteDoNome("CERVEJA ALFA 350ML LIMITE 5 FARDOS"), {
    nome: "CERVEJA ALFA 350ML",
    limite: "LIMITE 5 FARDOS",
  });
  for (const nome of [
    ARROZ,
    "PAPEL HIGIENICO ALFA MAX 4 UN", // "MAX" é do nome
    "DETERGENTE ALFA LIM 500 ML", // limão
    "CAFE ALFA LIM 3 LIM 6",
    "ARROZ LIM 6 CPF BRANCO",
    "ARROZ LIM 6 CPF",
    "ARROZ ALFA 5KG SEM LIMITE",
    "ARROZ ALFA 5KG 18,99 LIM 6",
    "",
    42,
    null,
  ])
    assert.equal(separarLimiteDoNome(nome), null, String(nome));
});

test("layout padrão com limite no nome: o limite e o código voltam", async () => {
  for (const cabecalho of [
    ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE"],
    ["PRODUTO", "OFERTA", "CLUBE"],
  ]) {
    const { deteccao, linhas } = await lerComoATela(
      xlsx([cabecalho, [`${ARROZ} LIM 6 CPF`, 18.99, 17.99], ["CAFE ALFA 500G", 21.99, 19.99]]),
    );
    // "automatico" mostra o aviso para conferir as colunas.
    assert.equal(deteccao.tipo, "automatico");
    assert.deepEqual(linhas, [
      { PRODUTO: ARROZ, OFERTA: 18.99, CLUBE: 17.99, LIMITE: "LIM 6 CPF" },
      { PRODUTO: "CAFE ALFA 500G", OFERTA: 21.99, CLUBE: 19.99 },
    ]);
  }
  // Mesmo resultado de quem digita a oferta.
  const catalogo = await catalogoDaFixture();
  const nome = "BANANA CATURRA KG";
  const { linhas } = await lerComoATela(
    xlsx([
      ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE"],
      [`${nome} LIM 5KG`, 3.49, 2.99],
    ]),
  );
  const [daPlanilha] = processarLinhasOfertas(linhas!, catalogo);
  const [digitada] = await montarPreviaDoTexto(`${nome} 3,49 clube 2,99 LIM 5KG`, catalogo, []);
  const { oferta } = digitada!.ofertas[0]!;
  assert.ok(daPlanilha!.codigos.length);
  assert.equal(daPlanilha!.limite, 5);
  for (const campo of ["nome", "codigos", "preco", "precoClube", "limite", "unidade"] as const)
    assert.deepEqual(daPlanilha![campo], oferta[campo], campo);
});

test("coluna de limite preenchida vence; vazia aceita o limite do nome", async () => {
  const { linhas } = await lerComoATela(
    xlsx([
      ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE", "LIMITE"],
      [`${ARROZ} LIM 6 CPF`, 18.99, 17.99, ""],
      ["CAFE ALFA 500G LIM 6 CPF", 21.99, 19.99, "LIMITE DE 03 UNDS"],
    ]),
  );
  assert.deepEqual(linhas, [
    { PRODUTO: ARROZ, OFERTA: 18.99, CLUBE: 17.99, LIMITE: "LIM 6 CPF" },
    // Nome intacto: "Verificar leitura" continua apontando os dois limites.
    {
      PRODUTO: "CAFE ALFA 500G LIM 6 CPF",
      OFERTA: 21.99,
      CLUBE: 19.99,
      LIMITE: "LIMITE DE 03 UNDS",
    },
  ]);
});

test("fica no layout padrão quando outra linha perderia limite, exceção ou preço", async () => {
  const comLimite = `${ARROZ} LIM 6 CPF`;
  const casos: Record<string, unknown[][]> = {
    "limite solto numa coluna sem nome conhecido": [
      ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE", "AVISOS"],
      [comLimite, 18.99, 17.99, "novo"],
      ["CAFE ALFA 500G", 21.99, 19.99, "limite de 3 und"],
      ["LEITE ALFA 1L", 4.99, 4.49, "novo"],
    ],
    "exceção numa coluna sem nome conhecido": [
      ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE", "AVISOS"],
      [comLimite, 18.99, 17.99, ""],
      ["CAFE ALFA 500G", 21.99, 19.99, "exceto descafeinado"],
    ],
    "duas colunas de preço normal": [
      ["PRODUTO", "PREÇO", "VALOR", "PREÇO CLUBE"],
      [comLimite, 18.99, 20.99, 17.99],
      ["CAFE ALFA 500G", 21.99, 22.99, 19.99],
    ],
    "nenhum limite no nome": [
      ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE"],
      [ARROZ, 18.99, 17.99],
    ],
  };
  for (const [caso, matriz] of Object.entries(casos)) {
    const { leitura, deteccao, linhas } = await lerComoATela(xlsx(matriz));
    assert.equal(deteccao.tipo, "padrao", caso);
    assert.equal(linhas, leitura.linhas, caso);
  }
});

test("modelo de cartazes real: um limite no nome não muda as outras linhas", async () => {
  const catalogo = await catalogoDaFixture();
  const [cabecalho, ...dados] = matrizDoHorti();
  const nome = cabecalho!.indexOf("DESCRICAO");
  const limite = cabecalho!.indexOf("REFERENCIA");
  const alterados = dados.map((linha) => [...linha]);
  const escolhida = alterados.find((linha) => String(linha[limite]).trim())!;
  const posicao = alterados.indexOf(escolhida);
  escolhida[nome] = `${String(escolhida[nome]).trim()} ${String(escolhida[limite]).trim()}`;
  escolhida[limite] = "";

  const original = await lerComoATela(xlsx([cabecalho!, ...dados]));
  const mudada = await lerComoATela(xlsx([cabecalho!, ...alterados]));
  assert.equal(original.deteccao.tipo, "padrao");
  assert.equal(mudada.deteccao.tipo, "automatico");
  const resumo = (linhas: typeof original.linhas) =>
    processarLinhasOfertas(linhas!, catalogo).map(
      ({ id: _id, linhaOrigem: _linha, limiteBruto, ...resto }) => ({
        ...resto,
        limiteBruto: limiteBruto.trim(),
      }),
    );
  assert.ok(posicao >= 0);
  assert.deepEqual(resumo(mudada.linhas), resumo(original.linhas));
});

test("planilhas reais das fixtures: mesmo array, nada passa pelo mapeamento", async () => {
  let planilhas = 0;
  for (const arquivo of ["planilhas-reais.json", "fim-de-semana-11-12-dez.json"]) {
    const conteudo = JSON.parse(
      readFileSync(new URL(`./fixtures/reativacao/${arquivo}`, import.meta.url), "utf8"),
    ) as Record<string, unknown[][]>;
    for (const [nome, matriz] of Object.entries(conteudo)) {
      const { leitura, deteccao, linhas } = await lerComoATela(xlsx(matriz, nome));
      assert.equal(deteccao.tipo, "padrao", nome);
      assert.equal(linhas, leitura.linhas, nome);
      planilhas++;
    }
  }
  assert.equal(planilhas, 14);
});

test("o texto original nunca vai para a linha canônica", () => {
  const celula = `${ARROZ} 18,99 CLUBE 17,99 LIM 6 CPF`;
  const [linha] = aplicarMapeamento(
    {
      matriz: [
        ["PRODUTO", "SETOR"],
        [celula, "MERCEARIA"],
      ],
    },
    { indiceCabecalho: 0, colunas: { textoComPrecos: 0 } },
  );
  assert.ok(lerTextoDaCelula(celula));
  assert.ok(!Object.values(linha!).includes(celula));
  assert.deepEqual(Object.keys(linha!), ["PRODUTO", "OFERTA", "CLUBE", "LIMITE"]);
});
