/**
 * Entrada de planilhas mais segura (auditoria de 10/12/2026, PR 5).
 *
 * - "2 por 10,00" virava preço 210: os dígitos eram colados. Texto com mais
 *   de um número agora não vira preço (a linha fica sem preço e vai para
 *   revisão, como qualquer preço ausente).
 * - Preço e custo negativos não entram. Estoque negativo continua valendo.
 * - Arquivo grande demais ou com linhas demais é recusado com aviso, antes
 *   de travar o navegador.
 * - Imagem só aceita endereço http(s).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { lerNumero, lerPreco } from "../src/shared/texto.ts";
import { urlImagemSegura } from "../src/shared/url-imagem.ts";
import { linhaParaProduto } from "../src/modules/catalogo/catalogo.ts";
import {
  LIMITE_BYTES_PLANILHA,
  LIMITE_LINHAS_PLANILHA,
  lerPlanilha,
} from "../src/modules/planilhas/planilha.ts";

test("preço com mais de um número não é colado num valor só", () => {
  assert.equal(lerPreco("2 por 10,00"), null);
  assert.equal(lerPreco("3 un 10,00"), null);
  assert.equal(lerPreco("10,00 (2 un)"), null);
});

test("formatos de preço comuns continuam iguais", () => {
  assert.equal(lerPreco("R$ 10,99"), 10.99);
  assert.equal(lerPreco("R$ 1.234,56"), 1234.56);
  assert.equal(lerPreco("R$ 1 234,56"), 1234.56);
  assert.equal(lerPreco("12.5"), 12.5);
  assert.equal(lerPreco("10,99 / kg"), 10.99);
  assert.equal(lerPreco(8.49), 8.49);
  assert.equal(lerPreco(0), 0);
  assert.equal(lerPreco(""), null);
  assert.equal(lerPreco("sem preço"), null);
  assert.equal(lerPreco(null), null);
});

test("preço negativo não entra; estoque negativo continua", () => {
  assert.equal(lerPreco("-5,00"), null);
  assert.equal(lerPreco("R$ -5,00"), null);
  assert.equal(lerPreco(-5), null);
  assert.equal(lerNumero("-3"), -3);
  assert.equal(lerNumero(-3), -3);
  assert.equal(lerNumero("2 por 10"), null);
  const produto = linhaParaProduto(
    { Descrição: "ARROZ TIPO 1 5KG", EAN: "7891234567895", "Preço Un.": "-2", "Qtd.": "-3" },
    "MERCEARIA",
  );
  assert.equal(produto?.stock_quantity, -3);
  assert.equal(produto?.unit_price, null);
});

test("imagem só aceita endereço http(s)", () => {
  assert.equal(urlImagemSegura(" https://exemplo.com/a.png "), "https://exemplo.com/a.png");
  assert.equal(urlImagemSegura("http://exemplo.com/a.png"), "http://exemplo.com/a.png");
  for (const valor of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:image/png;base64,AAAA",
    "ftp://exemplo.com/a.png",
    "//exemplo.com/a.png",
    "exemplo.com/a.png",
    "",
    null,
  ])
    assert.equal(urlImagemSegura(valor), null, String(valor));
  const produto = linhaParaProduto(
    { Descrição: "ARROZ TIPO 1 5KG", EAN: "7891234567895", "URL da imagem": "javascript:alert(1)" },
    "MERCEARIA",
  );
  assert.equal(produto?.image_url, null);
});

test("arquivo acima do limite é recusado antes de ser lido", async () => {
  const grande = new File([new Uint8Array(LIMITE_BYTES_PLANILHA + 1)], "grande.xlsx");
  await assert.rejects(lerPlanilha(grande), /limite/i);
});

test("planilha com linhas demais é recusada com aviso", async () => {
  const csv = (linhas: number) =>
    new File(
      [
        ["A;Produto;Preço", ...Array.from({ length: linhas }, (_, i) => `x;ITEM ${i};1,00`)].join(
          "\n",
        ),
      ],
      "ofertas.csv",
    );
  assert.equal((await lerPlanilha(csv(3))).length, 3);
  await assert.rejects(lerPlanilha(csv(LIMITE_LINHAS_PLANILHA + 1)), /linhas/i);
});

test("intervalo de colunas inflado não cria milhares de colunas vazias", async () => {
  const aba = XLSX.utils.aoa_to_sheet([
    ["Produto", "Preço"],
    ["ARROZ", 10],
  ]);
  aba["!ref"] = "A1:XFD2";
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, aba, "Ofertas");
  const bytes = XLSX.write(livro, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const linhas = await lerPlanilha(new File([bytes], "ofertas.xlsx"));
  assert.equal(linhas.length, 1);
  assert.ok(Object.keys(linhas[0]!).length <= 256, `${Object.keys(linhas[0]!).length} colunas`);
});

/** Livro com a primeira aba de ofertas e outras duas que não podem aparecer. */
function livroComVariasAbas() {
  const livro = XLSX.utils.book_new();
  for (const [nome, produto] of [
    ["Ofertas", "ARROZ"],
    ["Outra01", "NAO USAR 1"],
    ["Outra02", "NAO USAR 2"],
  ] as const)
    XLSX.utils.book_append_sheet(
      livro,
      XLSX.utils.aoa_to_sheet([
        ["Produto", "Preço"],
        [produto, 10],
      ]),
      nome,
    );
  return livro;
}

test("planilha com várias abas devolve só os dados da primeira", async () => {
  for (const bookType of ["xlsx", "biff8"] as const) {
    const nome = bookType === "xlsx" ? "ofertas.xlsx" : "ofertas.xls";
    for (const primeiraOculta of [false, true]) {
      const livro = livroComVariasAbas();
      livro.Workbook = { Sheets: [{ Hidden: primeiraOculta ? 1 : 0 }, {}, {}] };
      const bytes = XLSX.write(livro, { type: "array", bookType }) as ArrayBuffer;
      assert.deepEqual(
        await lerPlanilha(new File([bytes], nome)),
        [{ Produto: "ARROZ", Preço: 10 }],
        `${nome}, primeira aba oculta: ${primeiraOculta}`,
      );
    }
  }
});

test("as outras abas do .xlsx nem chegam a ser interpretadas", async () => {
  // A SheetJS guarda as abas lidas por nome. Com o nome da primeira repetido
  // nas outras, qualquer aba extra interpretada sobrescreveria a primeira e o
  // resultado viria com "NAO USAR".
  const original = XLSX.write(livroComVariasAbas(), {
    type: "buffer",
    bookType: "xlsx",
  }) as Buffer;
  const pacote = XLSX.CFB.read(original, { type: "buffer" });
  const entrada = XLSX.CFB.find(pacote, "/xl/workbook.xml");
  assert.ok(entrada);
  const xml = Buffer.from(entrada.content as Uint8Array).toString("utf8");
  const repetido = xml.replace(/name="Outra0\d"/g, 'name="Ofertas"');
  assert.equal(repetido.split('name="Ofertas"').length - 1, 3);
  entrada.content = Buffer.from(repetido);
  entrada.size = entrada.content.length;
  const bytes = XLSX.CFB.write(pacote, { type: "buffer", fileType: "zip" }) as Buffer;
  assert.deepEqual(await lerPlanilha(new File([new Uint8Array(bytes)], "ofertas.xlsx")), [
    { Produto: "ARROZ", Preço: 10 },
  ]);
});
