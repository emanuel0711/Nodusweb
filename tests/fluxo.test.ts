import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import {
  cruzarOferta,
  custoAcimaDoClube,
  itemComEstoqueZerado,
  processarLinhasOfertas,
  validarCodigosNoCatalogo,
} from "../src/modules/ofertas/processar-ofertas.ts";
import {
  selecionarCodigosOferta,
  separarVariantesOferta,
  extrairExcecoes,
} from "../src/modules/ofertas/codigos-oferta.ts";
import {
  lerPlanilha,
  gerarPlanilhaDoClube,
  valorDoCampo,
  categoriaPeloNomeDoArquivo,
} from "../src/modules/planilhas/planilha.ts";
import { ehPorQuilo } from "../src/modules/ofertas/regras-oferta.ts";
import {
  codigoExatoDaBusca,
  erroCategoriaDaImportacao,
  linhaParaProduto,
  linhaParaProdutos,
  expandirCodigosDoProduto,
  prepararItensImportacao,
  type Produto,
} from "../src/modules/catalogo/catalogo.ts";

test("pesquisa reconhece código interno sem perder zeros à esquerda", () => {
  assert.equal(codigoExatoDaBusca(" 001663 "), "001663");
  assert.equal(codigoExatoDaBusca("1663.0"), "1663");
  assert.equal(codigoExatoDaBusca("1663"), "1663");
});

test("pesquisa não confunde descrição com código interno", () => {
  assert.equal(codigoExatoDaBusca("ABACAXI 1663"), "");
  assert.equal(codigoExatoDaBusca("15L"), "");
});

test("cópia baixada do CSV continua atualizando a categoria original", () => {
  assert.equal(categoriaPeloNomeDoArquivo("PERFUMARIA (1).csv"), "PERFUMARIA");
  assert.equal(categoriaPeloNomeDoArquivo("BEBIDAS (23).CSV"), "BEBIDAS");
  assert.equal(categoriaPeloNomeDoArquivo("FRUTEIRA - Cópia.csv"), "FRUTEIRA");
});

const produto = (id: string, description: string, extra: Partial<Produto> = {}): Produto => ({
  id,
  description,
  ean: "789000000" + id.padStart(4, "0"),
  internal_code: null,
  promotion_code: null,
  unit: "UN",
  unit_price: null,
  cost: null,
  category: null,
  image_url: null,
  ...extra,
});
const catalogo = [
  produto("1", "Refresco em pó Frisco uva 25g"),
  produto("2", "Refresco em pó Frisco laranja 25g"),
  produto("3", "Refresco em pó Frisco limão 25g"),
  produto("4", "Refresco em pó Tang uva 25g"),
  produto("5", "Refresco em pó Frisco uva 18g"),
  produto("6", "Coca Cola tradicional 2L"),
  produto("7", "Coca Cola zero 2L"),
  produto("8", "Arroz Tio João branco 5kg"),
  produto("9", "Arroz Tio João parboilizado 5kg"),
  produto("10", "Banana prata KG", { unit: "KG", ean: null, internal_code: "0012" }),
];
const linha = (PRODUTO: string) => ({ PRODUTO, OFERTA: 5.99, CLUBE: 4.99, LIMITE: "3 unidades" });
test("estoque zerado exige que todos os códigos tenham saldo conhecido e não positivo", () => {
  const base = {
    ...processarLinhasOfertas([linha("Frisco sabores 25g")], catalogo)[0]!,
    codigos: ["a", "b"],
  };
  assert.equal(itemComEstoqueZerado({ ...base, estoquePorCodigo: { a: 0, b: null } }), false);
  assert.equal(itemComEstoqueZerado({ ...base, estoquePorCodigo: { a: 0, b: -2 } }), true);
});
test("importação do catálogo lê Qtd. como estoque e registra a data da carga", () => {
  const atualizadoEm = "2026-09-08T12:34:56.000Z";
  const item = linhaParaProduto(
    {
      "Cód. Interno": "10001",
      Código: "7898064990046",
      Descrição: "CARVAO IVOTI 4KG",
      "Un.": "UN",
      "Qtd.": "20",
      "Custo Merc. Compra": "R$ 10,00",
    },
    "CARVAO",
    atualizadoEm,
  );

  assert.equal(item?.stock_quantity, 20);
  assert.equal(item?.stock_updated_at, atualizadoEm);
});
test("estoque zero também é importado e recebe data de atualização", () => {
  const atualizadoEm = "2026-09-08T12:34:56.000Z";
  const item = linhaParaProduto(
    { Código: "7898064990084", Descrição: "LENHA IVOTI 10KG", "Un.": "UN", "Qtd.": 0 },
    "CARVAO",
    atualizadoEm,
  );

  assert.equal(item?.stock_quantity, 0);
  assert.equal(item?.stock_updated_at, atualizadoEm);
});
test("categoria declarada diferente do arquivo bloqueia a carga", () => {
  const item = linhaParaProduto(
    { Código: "7898064990046", Descrição: "CARVAO IVOTI 4KG", Categoria: "BAZAR" },
    "CARVAO",
  )!;
  assert.match(erroCategoriaDaImportacao("CARVAO", [item], []) ?? "", /outra categoria/);
});
test("arquivo sem nenhum produto válido é bloqueado", () => {
  assert.match(erroCategoriaDaImportacao("CARVAO", [], []) ?? "", /nenhum produto válido/);
});
test("preparação da carga remove duplicata e vincula somente na mesma categoria", () => {
  const importado = linhaParaProduto(
    {
      Código: "7898064990046",
      Descrição: "CARVAO IVOTI 4KG ATUALIZADO",
      "Un.": "FD",
      Preço: "15,50",
      "Qtd.": "30",
      Custo: "11,25",
    },
    "CARVAO",
  )!;
  const existente = produto("201", "CARVAO IVOTI 4KG", {
    ean: "7898064990046",
    category: "CARVAO",
    image_url: "https://exemplo.com/carvao.png",
  });
  const mesmaChaveOutraCategoria = {
    ...existente,
    id: "202",
    category: "BAZAR",
  };

  const preparados = prepararItensImportacao(
    [importado, { ...importado, description: "LINHA REPETIDA" }],
    [mesmaChaveOutraCategoria, existente],
  );

  assert.equal(preparados.duplicados, 1);
  assert.equal(preparados.itens.length, 1);
  assert.equal(preparados.itens[0]!.existing_id, existente.id);
  assert.equal(preparados.itens[0]!.description, "CARVAO IVOTI 4KG ATUALIZADO");
  assert.equal(preparados.itens[0]!.unit, "FD");
  assert.equal(preparados.itens[0]!.unit_price, 15.5);
  assert.equal(preparados.itens[0]!.cost, 11.25);
  assert.equal(preparados.itens[0]!.stock_quantity, 30);
  assert.equal("image_status" in preparados.itens[0]!, false);
});
test("preparação reconhece correção de EAN pela descrição ou código promocional", () => {
  const existente = produto("205", "PRODUTO TESTE 500G", {
    ean: "7890000000205",
    promotion_code: "PROMO-205",
    category: "TESTE",
  });
  const base = linhaParaProduto(
    { Código: "7890000000999", Descrição: "PRODUTO TESTE 500G", "Un.": "UN" },
    "TESTE",
  )!;
  const porDescricao = prepararItensImportacao([base], [existente]);
  const porPromocao = prepararItensImportacao(
    [{ ...base, description: "PRODUTO TESTE CORRIGIDO 500G", promotion_code: "PROMO-205" }],
    [existente],
  );

  assert.equal(porDescricao.itens[0]!.existing_id, existente.id);
  assert.equal(porPromocao.itens[0]!.existing_id, existente.id);
});
test("reimportação preserva imagem ao desdobrar um produto em vários códigos", () => {
  const existente = produto("206", "PRODUTO TESTE 500G", {
    ean: "7890000000206",
    category: "TESTE",
    image_url: "https://exemplo.com/produto.png",
  });
  const base = linhaParaProduto(
    { Código: "7890000000207", Descrição: "PRODUTO TESTE 500G", "Un.": "UN" },
    "TESTE",
  )!;
  const preparados = prepararItensImportacao(
    [
      { ...base, promotion_code: "COD-207" },
      { ...base, ean: "7890000000208", promotion_code: "COD-208" },
    ],
    [existente],
  );

  assert.equal(preparados.itens.length, 2);
  assert.equal(preparados.itens.filter((item) => item.existing_id === existente.id).length, 1);
  assert.equal(preparados.itens.filter((item) => item.existing_id == null).length, 1);
  assert.equal(preparados.itens[0]!.image_url, null); // Banco preserva a imagem atual, não o snapshot antigo.
  assert.ok(preparados.itens.slice(1).every((item) => item.image_url === existente.image_url));
});
test("arquivo renomeado que corresponde a outra categoria é bloqueado", () => {
  const existentes = Array.from({ length: 6 }, (_, indice) =>
    produto(String(300 + indice), `Bebida teste ${indice} 1L`, { category: "BEBIDAS" }),
  );
  const importados = existentes.map((item) => ({
    internal_code: item.internal_code,
    promotion_code: item.promotion_code,
    ean: item.ean,
    description: item.description,
    unit: item.unit,
    unit_price: item.unit_price,
    cost: item.cost,
    stock_quantity: null,
    stock_updated_at: null,
    category: "ARQUIVO ERRADO",
    image_url: item.image_url,
  }));
  assert.match(
    erroCategoriaDaImportacao("ARQUIVO ERRADO", importados, existentes) ?? "",
    /corresponde à categoria BEBIDAS/,
  );
});
test("arquivo errado também é bloqueado quando a categoria de destino já é pequena", () => {
  const bebidas = Array.from({ length: 3 }, (_, indice) =>
    produto(String(350 + indice), `Bebida curta ${indice} 1L`, { category: "BEBIDAS" }),
  );
  const bazar = Array.from({ length: 3 }, (_, indice) =>
    produto(String(360 + indice), `Bazar curto ${indice}`, { category: "BAZAR" }),
  );
  const importados = bebidas.map((item) => ({
    internal_code: item.internal_code,
    promotion_code: item.promotion_code,
    ean: item.ean,
    description: item.description,
    unit: item.unit,
    unit_price: item.unit_price,
    cost: item.cost,
    stock_quantity: null,
    stock_updated_at: null,
    category: "BAZAR",
    image_url: null,
  }));

  assert.match(
    erroCategoriaDaImportacao("BAZAR", importados, [...bebidas, ...bazar]) ?? "",
    /corresponde à categoria BEBIDAS/,
  );
});
test("fluxo reúne Frisco em uma linha e conserva preços e limite", () => {
  const ofertas = processarLinhasOfertas([linha("Frisco sabores 25g")], catalogo);
  assert.equal(ofertas.length, 1);
  assert.equal(ofertas[0]!.codigos.length, 3);
  assert.equal(ofertas[0]!.preco, 5.99);
  assert.equal(ofertas[0]!.precoClube, 4.99);
  assert.equal(ofertas[0]!.limite, 3);
  assert.equal(ofertas[0]!.motivoRevisao, null);
});
test("oferta usa a imagem disponível em outra variedade da mesma família", () => {
  const itens = [
    produto("11", "Energético Red Horse 473ml frutas tropicais", { image_url: null }),
    produto("12", "Energético Red Horse 473ml tradicional", {
      image_url: "https://exemplo.com/red-horse.png",
    }),
  ];
  const oferta = processarLinhasOfertas([linha("Energético Red Horse 473ml")], itens)[0]!;

  assert.equal(oferta.imagem, "https://exemplo.com/red-horse.png");
});
test("oferta preserva o estoque de cada código compatível", () => {
  const itens = [
    produto("11", "Energético Red Horse 473ml frutas tropicais", { stock_quantity: 0 }),
    produto("12", "Energético Red Horse 473ml tradicional", { stock_quantity: 8 }),
  ];
  const oferta = processarLinhasOfertas([linha("Energético Red Horse 473ml")], itens)[0]!;

  assert.deepEqual(oferta.estoquePorCodigo, {
    [itens[0]!.ean!]: 0,
    [itens[1]!.ean!]: 8,
  });
});
test("oferta combinada de refrigerante vira duas linhas", () => {
  const ofertas = processarLinhasOfertas([linha("Coca Cola tradicional e zero 2L")], catalogo);
  assert.equal(ofertas.length, 2);
  assert.deepEqual(
    ofertas.map((o) => o.codigos),
    [[catalogo[5]!.ean], [catalogo[6]!.ean]],
  );
});
test("arroz branco e parboilizado separados usam EAN de pacote", () => {
  const ofertas = processarLinhasOfertas(
    [linha("Arroz Tio João branco e parboilizado 5 kg")],
    catalogo,
  );
  assert.equal(ofertas.length, 2);
  assert.deepEqual(
    ofertas.map((o) => o.codigos),
    [[catalogo[7]!.ean], [catalogo[8]!.ean]],
  );
  assert.ok(ofertas.every((o) => !o.porQuilo));
});
test("ofertas com limites diferentes não são fundidas", () => {
  const ofertas = processarLinhasOfertas(
    [linha("Frisco sabores 25g"), { ...linha("Frisco sabores 25g"), LIMITE: "2 unidades" }],
    catalogo,
  );
  assert.equal(ofertas.length, 2);
});
test("hortifruti por kg conserva código interno com zero inicial", () => {
  const ofertas = processarLinhasOfertas(
    [{ PRODUTO: "Banana prata KG", OFERTA: 3.99, LIMITE: "2 kg" }],
    catalogo,
  );
  assert.deepEqual(ofertas[0]!.codigos, ["0012"]);
  assert.equal(ofertas[0]!.unidade, "Kg");
});
test("gramatura decimal equivalente sem perda da vírgula", () => {
  const p = produto("21", "Suco Aurora uva 1500ml");
  assert.deepEqual(selecionarCodigosOferta("Suco Aurora uva 1,5 L", [p], false).codigos, [p.ean]);
});
test("sabores sem gramatura pede revisão", () => {
  const r = selecionarCodigosOferta("Frisco sabores", catalogo, false);
  assert.deepEqual(r.codigos, []);
  assert.match(r.motivo!, /gramatura/);
});
test("zero nunca entra na oferta tradicional", () => {
  assert.deepEqual(selecionarCodigosOferta("Coca Cola tradicional 2L", catalogo, false).codigos, [
    catalogo[5]!.ean,
  ]);
});
test("marca aproximada não autoriza código de outra marca", () => {
  assert.deepEqual(
    selecionarCodigosOferta("Frisco sabores 25g", [produto("30", "Refresco Frisky uva 25g")], false)
      .codigos,
    [],
  );
});
test("EAN repetido é exportado uma vez", () => {
  const p = produto("32", "Sabão em pó Brilhante 800g");
  assert.deepEqual(
    selecionarCodigosOferta("Sabão em pó Brilhante 800g", [p, { ...p, id: "outro" }], false)
      .codigos,
    [p.ean],
  );
});
test("custo alto sinaliza revisão sem alterar identidade", () => {
  const p = produto("33", "Sabão em pó Brilhante 800g", { cost: 20 });
  const r = selecionarCodigosOferta(p.description, [p], false, [], 5);
  assert.deepEqual(r.codigos, [p.ean]);
  // O aviso de custo saiu da seleção de códigos: fica na oferta, que acompanha
  // códigos e preço Clube editados (custoAcimaDoClube).
  assert.equal(r.motivo, null);
  const oferta = cruzarOferta({ PRODUTO: p.description, OFERTA: 6, CLUBE: 5, LIMITE: "" }, [p])!;
  assert.deepEqual(oferta.codigos, [p.ean]);
  assert.equal(custoAcimaDoClube(oferta), true);
});
test("exceção por EAN remove somente o código indicado", () => {
  const nome = "Frisco sabores 25g exceto " + catalogo[0]!.ean;
  assert.equal(
    selecionarCodigosOferta(nome, catalogo, false, extrairExcecoes({}, nome)).codigos.length,
    2,
  );
});
test("exclusão de zero não desaparece na extração", () => {
  const nome = "Coca Cola 2L exceto zero";
  assert.deepEqual(
    selecionarCodigosOferta(nome, catalogo, false, extrairExcecoes({}, nome)).codigos,
    [catalogo[5]!.ean],
  );
});
test("EAN da entrada ausente no catálogo não passa para exportação", () => {
  const oferta = processarLinhasOfertas(
    [{ ...linha("Frisco sabores 25g"), EAN: "7899999999999" }],
    catalogo,
  )[0]!;
  assert.deepEqual(oferta.codigos, []);
  assert.equal(oferta.ean, "");
});
test("edição manual só exporta códigos presentes no catálogo", () => {
  const oferta = processarLinhasOfertas([linha("Frisco sabores 25g")], catalogo)[0]!;
  assert.equal(validarCodigosNoCatalogo(oferta, catalogo), true);
  assert.equal(
    validarCodigosNoCatalogo({ ...oferta, codigos: ["7899999999999"] }, catalogo),
    false,
  );
});
test("embalagem de 5 kg não vira venda por quilo", () => {
  assert.equal(ehPorQuilo("Arroz Tio João 5 kg", "", "", "7890000000008"), false);
  assert.equal(ehPorQuilo("Banana prata KG", "", "", ""), true);
});
test("limite não é deduzido da gramatura no nome", () => {
  assert.equal(valorDoCampo({ PRODUTO: "Arroz Tio João 5 kg", OFERTA: 20 }, ["LIMITE"]), "");
});
test("CSV de ofertas mantém coluna A", async () => {
  const linhas = await lerPlanilha(
    new File(
      ["PRODUTO;OFERTA;CLUBE;LIMITE\nFrisco sabores 25g;5,99;4,99;3 unidades"],
      "ofertas.csv",
    ),
    { preservarColunaA: true },
  );
  assert.equal(linhas[0]!["PRODUTO"], "Frisco sabores 25g");
  assert.equal(processarLinhasOfertas(linhas, catalogo)[0]!.codigos.length, 3);
});
test("CSV do catálogo continua descartando coluna A de referência", async () => {
  const linhas = await lerPlanilha(
    new File(["Ref;Produto;EAN\nreferencia;Frisco uva 25g;7890000000001"], "catalogo.csv"),
  );
  assert.equal(linhas[0]!["Ref"], undefined);
  assert.equal(linhas[0]!["Produto"], "Frisco uva 25g");
});
test("CSV do catálogo importa Código e Código 2 como EANs da mesma família", async () => {
  const linhas = await lerPlanilha(
    new File(
      [
        "Cód. Interno;Código;Código 2;Descrição;Un.;Qtd.\n69591;7890000000101;7890000000102;PRODUTO TESTE 1L;UN;8",
      ],
      "catalogo.csv",
    ),
  );
  const produtos = linhaParaProdutos(linhas[0]!, "TESTE");
  assert.equal(produtos.length, 1);
  assert.equal(produtos[0]!.ean, "7890000000101");
  assert.deepEqual(produtos[0]!.additional_eans, ["7890000000102"]);
  assert.equal(produtos[0]!.description, "PRODUTO TESTE 1L");
});
test("EAN secundário permanece no cadastro principal com o código promocional", () => {
  const produtos = linhaParaProdutos(
    {
      Código: "7890000000101",
      "Código 2": "7890000000102",
      "Código da promoção": "205",
      Descrição: "PRODUTO TESTE 1L",
      "Un.": "UN",
    },
    "TESTE",
  );
  assert.equal(produtos.length, 1);
  assert.equal(produtos[0]!.promotion_code, "205");
  assert.deepEqual(produtos[0]!.additional_eans, ["7890000000102"]);
});
test("Código 2 funciona em qualquer categoria do catálogo", () => {
  for (const categoria of ["BEBIDAS", "LIMPEZA E HIGIENE", "MASSAS", "PERFUMARIA"]) {
    const produtos = linhaParaProdutos(
      {
        Código: "7890000000101",
        "Código 2": "7890000000102",
        Descrição: "PRODUTO TESTE 1L",
        "Un.": "UN",
      },
      categoria,
    );
    assert.equal(produtos.length, 1);
    assert.equal(produtos[0]!.ean, "7890000000101");
    assert.deepEqual(produtos[0]!.additional_eans, ["7890000000102"]);
    assert.equal(produtos[0]!.category, categoria);
  }
});
test("produto com dois EANs entrega todos os códigos da mesma família", () => {
  const principal = produto("codigo-principal", "PRODUTO TESTE 1L", {
    ean: "7890000000101",
  });
  const secundario = produto("codigo-secundario", "PRODUTO TESTE 1L", {
    ean: "7890000000102",
  });
  assert.deepEqual(
    selecionarCodigosOferta("PRODUTO TESTE 1L", [principal, secundario], false).codigos,
    ["7890000000101", "7890000000102"],
  );
});
test("um cadastro com Código 2 entrega todos os EANs ao motor de ofertas", () => {
  const cadastro = produto("cadastro-unico", "PRODUTO TESTE 1L", {
    ean: "7890000000101",
    additional_eans: ["7890000000102"],
  });
  const catalogoExpandido = expandirCodigosDoProduto(cadastro);
  assert.equal(catalogoExpandido.length, 2);
  assert.deepEqual(selecionarCodigosOferta("PRODUTO TESTE 1L", catalogoExpandido, false).codigos, [
    "7890000000101",
    "7890000000102",
  ]);
});
test("descrição exata por quilo não exige gramatura para uma família com sabores", () => {
  const pizza = produto("pizza-padaria", "PIZZA PADARIA BRASIL KG", {
    ean: null,
    internal_code: "131",
    unit: "KG",
  });
  const resultado = selecionarCodigosOferta("PIZZA PADARIA BRASIL KG", [pizza], true);
  assert.deepEqual(resultado.codigos, ["131"]);
  assert.equal(resultado.motivo, null);
});
// QA Clube do Horti, item 16 (regra global): a variedade da oferta sem
// equivalente no cadastro leva ao item genérico por Kg quando ele é o único
// candidato. Variedade conflitante (PALMER) continua fora.
test("descrição mais específica usa o cadastro-base por Kg quando ele é o único", () => {
  const base = produto("manga", "MANGA KG", {
    ean: null,
    internal_code: "1403",
    unit: "KG",
    category: "FRUTEIRA",
    stock_quantity: 168.824,
  });
  const conflitante = produto("palmer", "MANGA PALMER KG", {
    ean: null,
    internal_code: "1404",
    unit: "KG",
    category: "FRUTEIRA",
  });
  const resultado = selecionarCodigosOferta("MANGA TOMMY KG", [base, conflitante], true);
  assert.deepEqual(resultado.codigos, ["1403"]);
  assert.deepEqual(
    resultado.candidatos?.map((item) => item.internal_code),
    ["1403"],
  );
  assert.equal(resultado.motivo, null);
  assert.match(resultado.decisoesPorCodigo?.["1403"]?.motivos.join(" ") ?? "", /tommy/);
});
test("fallback não sugere variedade contraditória", () => {
  const refinado = produto("refinado", "ACUCAR MARCA 1KG REFINADO", {
    ean: "7890000000111",
  });
  const demerara = produto("demerara", "ACUCAR MARCA 1KG DEMERARA", {
    ean: "7890000000112",
  });
  const resultado = selecionarCodigosOferta(
    "ACUCAR MARCA 1KG REFINADO ESPECIAL",
    [refinado, demerara],
    false,
  );
  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(
    resultado.candidatos?.map((item) => item.ean),
    [refinado.ean],
  );
});
test("XLSX encontra cabeçalho depois de título com duas células", async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["Ofertas da semana", "01/09"],
      [],
      ["PRODUTO", "OFERTA", "CLUBE", "LIMITE"],
      ["Frisco sabores 25g", 5.99, 4.99, "3 unidades"],
    ]),
    "Ofertas",
  );
  const file = new File([XLSX.write(wb, { bookType: "xlsx", type: "buffer" })], "ofertas.xlsx");
  const linhas = await lerPlanilha(file, { preservarColunaA: true });
  assert.equal(linhas[0]!["PRODUTO"], "Frisco sabores 25g");
});
test("exportação XLSX conserva EANs, preço, unidade e campos do Clube", () => {
  const ofertas = processarLinhasOfertas([linha("Frisco sabores 25g")], catalogo);
  const bytes = gerarPlanilhaDoClube(
    ofertas.map((o) => ({
      name: o.nome,
      price: o.preco,
      promotionalPrice: o.precoClube,
      limit: o.limite,
      imageUrl: "",
      code: o.codigo,
      codeType: "EAN",
      unidade: o.unidade,
    })),
    {
      carrossel: "6431 - Promoções",
      ativarEm: "07/09/2026 08:00:00",
      inativarEm: "08/09/2026 22:00:00",
    },
  );
  const wb = XLSX.read(bytes, { type: "array" }),
    aba = wb.Sheets[wb.SheetNames[0]!]!;
  const rows = XLSX.utils.sheet_to_json(aba);
  assert.equal(rows.length, 1);
  const r = rows[0] as Record<string, unknown>;
  assert.equal(r["Códigos dos produtos"], ofertas[0]!.codigos.join(";"));
  assert.equal(r["Preço"], 5.99);
  assert.equal(r["Preço promocional"], 4.99);
  assert.equal(r["Unidade"], "Unidade");
  assert.equal(r["URL da imagem"], "");
  assert.equal(r["Tipo do código"], "EAN");
  assert.equal(aba["N2"].t, "s");
  assert.equal(r["Sobrescrever lojas"], "Sim");
  assert.equal(aba["P2"].v, "Sim");
});
test("nenhuma variante é criada para lista de sabores", () => {
  assert.deepEqual(separarVariantesOferta("Frisco sabores 25g"), ["Frisco sabores 25g"]);
});

test("resultado não depende da ordem do catálogo", () => {
  const nome = "Frisco sabores 25g";
  assert.deepEqual(
    selecionarCodigosOferta(nome, catalogo, false).codigos,
    selecionarCodigosOferta(nome, [...catalogo].reverse(), false).codigos,
  );
});
test("sabores sem variante mantém a versão comum e exclui zero", () => {
  const itens = [
    produto("50", "Refresco Frisco uva 25g"),
    produto("51", "Refresco Frisco zero uva 25g"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Frisco sabores 25g", itens, false).codigos, [
    itens[0]!.ean,
  ]);
});
test("recarregar mantém exclusão vinda de outra coluna", () => {
  const o = processarLinhasOfertas(
    [{ ...linha("Frisco sabores 25g"), OBS: "exceto uva" }],
    catalogo,
  )[0]!;
  assert.equal(o.codigos.length, 2);
  const recarregada = processarLinhasOfertas([o.linhaOrigem!], catalogo)[0]!;
  assert.deepEqual(recarregada.codigos, o.codigos);
});
test("EAN zero à esquerda sobrevive à leitura e exportação", () => {
  const p = produto("52", "Biscoito Aurora 100g", { ean: "0123456789012" });
  const o = processarLinhasOfertas([linha("Biscoito Aurora 100g")], [p])[0]!;
  assert.equal(o.codigo, "0123456789012");
});
test("EAN malformado no catálogo não é escolhido", () => {
  const p = produto("53", "Frisco uva 25g", { ean: "abc7890000000053" });
  assert.deepEqual(selecionarCodigosOferta("Frisco uva 25g", [p], false).codigos, []);
});
test("gás explícito separa as duas ofertas", () => {
  const itens = [
    produto("54", "Água Crystal com gás 500ml"),
    produto("55", "Água Crystal sem gás 500ml"),
  ];
  const r = processarLinhasOfertas([linha("Água Crystal com e sem gás 500ml")], itens);
  assert.equal(r.length, 2);
  assert.deepEqual(
    r.map((o) => o.codigos),
    itens.map((p) => [p.ean]),
  );
});
test("mesmo produto com preços distintos mantém duas linhas", () => {
  const r = processarLinhasOfertas(
    [linha("Frisco sabores 25g"), { ...linha("Frisco sabores 25g"), CLUBE: 3.99 }],
    catalogo,
  );
  assert.equal(r.length, 2);
});

test("preço clube não preenche indevidamente o preço normal ausente", () => {
  const o = processarLinhasOfertas(
    [{ PRODUTO: "Frisco sabores 25g", "Preço Clube": 1.99 }],
    catalogo,
  )[0]!;
  assert.equal(o.preco, null);
  assert.equal(o.precoClube, 1.99);
});
test("traço de preço vazio não vira zero", () => {
  const o = processarLinhasOfertas(
    [{ PRODUTO: "Frisco sabores 25g", OFERTA: "—", CLUBE: "—" }],
    catalogo,
  )[0]!;
  assert.equal(o.preco, null);
  assert.equal(o.precoClube, null);
});
test("unidade UN e Unidade representam a mesma família", () => {
  const itens = [
    produto("71", "Sabão Brilhante 800g", { unit: "UN" }),
    produto("72", "Sabão Brilhante 800g", { unit: "Unidade" }),
  ];
  assert.equal(selecionarCodigosOferta("Sabão Brilhante 800g", itens, false).codigos.length, 2);
});
test("validação final rejeita código interno em produto vendido por unidade", () => {
  const o = processarLinhasOfertas([linha("Frisco sabores 25g")], catalogo)[0]!;
  assert.equal(
    validarCodigosNoCatalogo({ ...o, porQuilo: true, codigos: ["123"] }, [
      produto("73", "Frisco uva 25g", { internal_code: "123" }),
    ]),
    false,
  );
});

test("separar variantes preserva acentos e gramatura no nome", () => {
  assert.deepEqual(separarVariantesOferta("Arroz Tio João branco e parboilizado 5 kg"), [
    "Arroz Tio João 5 kg branco",
    "Arroz Tio João 5 kg parboilizado",
  ]);
});

test("modelo de cartaz ignora o aviso de vigência na coluna EAN", () => {
  const itens = [produto("74", "Refresco em pó Frisco uva 18g")];
  const oferta = processarLinhasOfertas(
    [{ PRODUTO: "Refresco em pó Frisco 18g", EAN: "OFERTA DISPONIVEL NOS DIAS 01 E 02" }],
    itens,
  )[0]!;
  assert.deepEqual(oferta.codigos, [itens[0]!.ean]);
});

test("modelo de oferta ignora aviso OFERTA VÁLIDA na coluna EAN", () => {
  const resultado = processarLinhasOfertas(
    [
      {
        DESCRICAO: "ÓLEO DE SOJA COAMO 900ML",
        EAN: "OFERTA VÁLIDA NO DIA 12 DE SET",
        "PRECO NORMAL": "7,29",
        "PRECO PROMOCIONAL": "6,59",
      },
    ],
    [produto("coamo", "OLEO SOJA COAMO 900ML PET", { ean: "7896279600538" })],
  );
  assert.deepEqual(resultado[0]?.codigos, ["7896279600538"]);
});

test("abreviação do tipo não impede macarrão instantâneo por marca e gramatura", () => {
  const itens = [
    produto("germani1", "MACARRAO INST GERMANI 63G CARNE", { ean: "7898045270754" }),
    produto("germani2", "MACARRAO INST GERMANI 63G GALINHA", { ean: "7898045270761" }),
    produto("germani3", "MACARRAO INST GERMANI 63G GALINHA CAIPIRA", {
      ean: "7898045270778",
    }),
    produto("germani4", "MACARRAO INST GERMANI 63G PICANHA", { ean: "7898045270334" }),
  ];
  assert.deepEqual(
    selecionarCodigosOferta("MACARRÃO INSTANTANEO GERMANI 63G", itens, false).codigos,
    itens.map((item) => item.ean).sort(),
  );
});

test("leite condensado aceita unidade comercial divergente quando a identidade coincide", () => {
  const frimesa = produto("condensado", "LEITE CONDENSADO FRIMESA 395G SEMIDESNATADO", {
    ean: "7896275985622",
  });
  const outraMarca = produto("condensado2", "LEITE CONDENSADO OUTRA 395G SEMIDESNATADO", {
    ean: "7890000000001",
  });
  assert.deepEqual(
    selecionarCodigosOferta("LEITE CONDENSADO FRIMESA 395ML", [frimesa, outraMarca], false).codigos,
    [frimesa.ean],
  );
});

test("sabão em pó encontra a família cadastrada como lava roupas", () => {
  const itens = [
    produto("brilhante1", "LAVA ROUPAS PO BRILHANTE 800G CUIDADO TOTAL CX", {
      ean: "7891150091511",
    }),
    produto("brilhante2", "LAVA ROUPAS PO BRILHANTE 800G LIMPEZA TOTAL CX", {
      ean: "7891150086524",
    }),
  ];
  assert.deepEqual(
    selecionarCodigosOferta("SABAO PO BRILHANTE 800 G", itens, false).codigos,
    itens.map((item) => item.ean).sort(),
  );
});

test("abreviações equivalentes de rolos mantêm o papel higiênico", () => {
  const sirius = produto("sirius", "PAPEL HIGIEN SIRIUS PREMIER 20MT L32RL P30RL FL DP", {
    ean: "7896180132487",
  });
  assert.deepEqual(
    selecionarCodigosOferta("PAPEL HIGIEN SIRIUS PREMIER 20M L32R P30RL FL DP", [sirius], false)
      .codigos,
    [sirius.ean],
  );
});

test("equivalência de rolos não mistura embalagens com quantidades diferentes", () => {
  const pacoteCorreto = produto("300", "PAPEL HIGIEN SIRIUS PREMIER 20MT L32RL P30RL FL DP");
  const pacoteMenor = produto("301", "PAPEL HIGIEN SIRIUS PREMIER 20MT L16RL P15RL FL DP");

  assert.deepEqual(
    selecionarCodigosOferta(
      "PAPEL HIGIEN SIRIUS PREMIER 20M L32R P30RL",
      [pacoteMenor, pacoteCorreto],
      false,
    ).codigos,
    [pacoteCorreto.ean],
  );
});

test("marcas distintas ligadas por e viram ofertas separadas quando o catálogo comprova", () => {
  const rozcato = produto("roz", "ARROZ ROZCATO 5KG BRANCO TIPO 1", {
    ean: "7896049902503",
  });
  const top = produto("top", "ARROZ TOP 5KG BRANCO TIPO 1", { ean: "7896049962507" });
  const ofertas = processarLinhasOfertas([linha("ARROZ ROZCATO E TOP BRANCO 5KG")], [rozcato, top]);
  assert.deepEqual(
    ofertas.map((oferta) => [oferta.nome, oferta.codigos]),
    [
      ["ARROZ ROZCATO BRANCO 5KG", [rozcato.ean]],
      ["ARROZ TOP BRANCO 5KG", [top.ean]],
    ],
  );
});

test("marca composta ligada por e permanece em uma única oferta", () => {
  const item = produto("farofa", "FAROFA PRONTA FRITZ E FRIDA 250G", {
    ean: "7890300314784",
  });
  const ofertas = processarLinhasOfertas([linha("FAROFA PRONTA FRITZ E FRIDA 250G")], [item]);
  assert.equal(ofertas.length, 1);
  assert.equal(ofertas[0]?.nome, "FAROFA PRONTA FRITZ E FRIDA 250G");
  assert.deepEqual(ofertas[0]?.codigos, [item.ean]);
});

test("variedades hortifruti ligadas por e permanecem agrupadas", () => {
  const itens = [
    produto("uva1", "UVA ISIS BDJ 500G", { ean: "7890000000002" }),
    produto("uva2", "UVA ITALIA BDJ 500G", { ean: "7890000000003" }),
  ];
  const ofertas = processarLinhasOfertas([linha("UVA ISIS E ITALIA BDJ 500G")], itens);
  assert.equal(ofertas.length, 1);
  assert.deepEqual(
    ofertas[0]?.codigos,
    itens.map((item) => item.ean),
  );
});

test("lista de variedades depois da medida não é separada como marcas", () => {
  const rosa = produto("302", "TIRA MANCHAS VANISH GEL 200ML ROSA");
  const white = produto("303", "TIRA MANCHAS VANISH GEL 200ML WHITE");
  const ofertas = processarLinhasOfertas(
    [linha("TIRA MANCHAS VANISH GEL 200ML ROSA E WHITE")],
    [rosa, white],
  );

  assert.equal(ofertas.length, 1);
});

test("equivalência entre ml e g fica restrita a lácteos permitidos", () => {
  const produtoEmGramas = produto("304", "BEBIDA DE COCO EXEMPLO 395G");

  assert.deepEqual(
    selecionarCodigosOferta("BEBIDA DE COCO EXEMPLO 395ML", [produtoEmGramas], false).codigos,
    [],
  );
});

test("abreviação RESF não impede produto resfriado por quilo", () => {
  const resultado = selecionarCodigosOferta(
    "PALETA SUINA COM PELE RESF KG",
    [
      produto("paleta", "CARNE SUINA PALETA COM PELE", {
        ean: null,
        internal_code: "420",
        unit: "KG",
      }),
    ],
    true,
  );
  assert.deepEqual(resultado.codigos, ["420"]);
});

test("leite com integral semi e desnatado vira três ofertas separadas", () => {
  const itens = [
    produto("tirol1", "LEITE UHT TIROL 1L INTEGRAL", { ean: "7896256600223" }),
    produto("tirol2", "LEITE UHT TIROL 1L SEMI DESNATADO", { ean: "7896256600230" }),
    produto("tirol3", "LEITE UHT TIROL 1L DESNATADO", { ean: "7896256600247" }),
    produto("tirol4", "LEITE UHT TIROL 1L INTEGRAL ZERO LACTOSE", {
      ean: "7896294901993",
    }),
  ];
  const nomes = separarVariantesOferta("LEITE TIROL 1L INTE, SEMI E DESN");
  assert.equal(nomes.length, 3);
  assert.deepEqual(
    nomes.flatMap((nome) => selecionarCodigosOferta(nome, itens, false).codigos).sort(),
    itens
      .slice(0, 3)
      .map((item) => item.ean!)
      .sort(),
  );
});

test("Frisco sem sabor expande a família de sabores", () => {
  const itens = [
    produto("75", "Refresco em pó Frisco uva 18g"),
    produto("76", "Refresco em pó Frisco limão 18g"),
    produto("77", "Refresco em pó Frisco zero uva 18g"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Refresco em pó Frisco 18g", itens, false).codigos, [
    itens[0]!.ean,
    itens[1]!.ean,
  ]);
});

test("oferta comum não inclui cerveja 0,0%", () => {
  const itens = [
    produto("78", "Cerveja Heineken 330ml long neck"),
    produto("79", "Cerveja Heineken 330ml 0,0% long neck"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Cerveja Heineken 330ml", itens, false).codigos, [
    itens[0]!.ean,
  ]);
});

test("descrição genérica prefere o produto-base", () => {
  const itens = [
    produto("80", "Peça int patinho kg", { unit: "KG", ean: null, internal_code: "68" }),
    produto("81", "Bife light patinho jovem kg", { unit: "KG", ean: null, internal_code: "1930" }),
  ];
  assert.deepEqual(selecionarCodigosOferta("Carne bov patinho kg", itens, true).codigos, ["68"]);
});

test("alternativas separadas por ou ficam na mesma linha", () => {
  const itens = [produto("82", "Uva Itália 500g bandeja"), produto("83", "Uva Isis 500g bdj")];
  assert.deepEqual(
    selecionarCodigosOferta("Uva Itália ou Isis bandeja 500g", itens, false).codigos,
    [itens[0]!.ean, itens[1]!.ean],
  );
});

test("alternativa ausente mantém a linha em revisão", () => {
  const itens = [produto("84", "Uva Isis 500g bandeja")];
  const resultado = selecionarCodigosOferta("Uva Itália ou Isis bandeja 500g", itens, false);
  assert.deepEqual(resultado.codigos, []);
  assert.match(resultado.motivo!, /todos os produtos/);
});

test("Red Horse sem sabor reúne sabores comuns e exclui zero", () => {
  const itens = [
    produto("85", "Energético Red Horse 473ml tradicional lata"),
    produto("86", "Energético Red Horse 473ml melancia lata"),
    produto("87", "Energético Red Horse 473ml melancia zero lata"),
  ];
  const resultado = selecionarCodigosOferta("Energético Red Horse 473ml", itens, false);
  assert.deepEqual(resultado.codigos, [itens[0]!.ean, itens[1]!.ean]);
  assert.deepEqual(resultado.candidatos, itens);
  assert.equal(resultado.decisoesPorCodigo?.[itens[2]!.ean!]?.status, "descartado");
});

test("leite mostra outras variantes da marca e volume sem ativá-las", () => {
  const itens = [
    produto("401", "LEITE DALIA 1L INTEGRAL"),
    produto("402", "LEITE DALIA 1L SEMIDESNATADO"),
    produto("403", "LEITE DALIA 1L DESNATADO"),
    produto("404", "LEITE OUTRA MARCA 1L INTEGRAL"),
  ];
  const resultado = selecionarCodigosOferta("LEITE DALIA 1L INTEGRAL", itens, false);
  assert.deepEqual(resultado.codigos, [itens[0]!.ean]);
  assert.deepEqual(resultado.candidatos, itens.slice(0, 3));
  assert.equal(resultado.decisoesPorCodigo?.[itens[1]!.ean!]?.status, "descartado");
  assert.equal(resultado.decisoesPorCodigo?.[itens[2]!.ean!]?.status, "descartado");
});

test("abreviação QJ encontra queijo do catálogo", () => {
  const item = produto("88", "QJ Frimesa 300g mussarela fat");
  assert.deepEqual(
    selecionarCodigosOferta("Queijo Frimesa 300g mussarela fatiado", [item], false).codigos,
    [item.ean],
  );
});

test("abreviação de tipo do catálogo apresenta todas as linhas para revisão", () => {
  const itens = [
    produto("301", "SH DARLING 350ML 2EM1"),
    produto("302", "SH DARLING 350ML TILIA"),
    produto("303", "SH DARLING 350ML CERAMIDAS NOVO"),
    produto("304", "SH DARLING 350ML DETOX NOVO"),
  ];
  const resultado = selecionarCodigosOferta("Shampoo Darling 350ml", itens, false);
  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(resultado.candidatos, itens);
  assert.match(resultado.motivo!, /Mais de uma família/);
});

test("lista de medidas reúne a mesma família sem exigir todos os tamanhos em cada item", () => {
  const itens = [
    produto("305", "SACO LIXO SUPERPLASTICO 15L C/20UN ALM CITRONELA"),
    produto("306", "SACO LIXO SUPERPLASTICO 30L C/10UN ALM CITRONELA"),
    produto("307", "SACO LIXO SUPERPLASTICO 50L C/10UN ALM CITRONELA"),
    produto("308", "SACO LIXO SUPERPLASTICO 100L C/5UN ALM CITRONELA"),
    produto("309", "SACO LIXO FRILAR 30L ALMOFADA C/10UN"),
  ];
  assert.deepEqual(
    selecionarCodigosOferta("Saco lixo Superplastico 15L, 30L, 50, e 100L almofada", itens, false)
      .codigos,
    itens.slice(0, 4).map((item) => item.ean),
  );
});

test("quantidade 03UND equivale a C/3UNID do catálogo", () => {
  const item = produto("89", "Milho verde BDJ C/3UNID");
  assert.deepEqual(
    selecionarCodigosOferta("Milho verde bandeja com 03UND", [item], false).codigos,
    [item.ean],
  );
});

test("Red Horse reúne sabores reais adicionais", () => {
  const itens = [
    produto("90", "Energético Red Horse 473ml frutas tropicais"),
    produto("91", "Energético Red Horse 473ml açaí e guaraná"),
    produto("92", "Energético Red Horse 473ml maçã verde"),
    produto("93", "Energético Red Horse 473ml mangarito zero"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Energético Red Horse 473ml", itens, false).codigos, [
    itens[0]!.ean,
    itens[1]!.ean,
    itens[2]!.ean,
  ]);
});

test("Red Horse real reúne todas as latas comuns e exclui zero", () => {
  const itens = [
    produto("94", "Energético Red Horse 473ml frutas tropicais LT"),
    produto("95", "Energético Red Horse 473ml coco e açaí LT"),
    produto("96", "Energético Red Horse 473ml mangarito"),
    produto("97", "Energético Red Horse 473ml tradicional zero"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Energético Red Horse 473ml", itens, false).codigos, [
    itens[0]!.ean,
    itens[1]!.ean,
    itens[2]!.ean,
  ]);
});

test("cerveja com álcool aceita a descrição comum do catálogo", () => {
  const item = produto("98", "Cerveja Heineken 330ml long neck");
  const semAlcool = produto("103", "Cerveja Heineken 330ml 0,0% long neck");
  assert.deepEqual(
    selecionarCodigosOferta("Cerveja Heineken 330ml com álcool", [item], false).codigos,
    [item.ean],
  );
  assert.deepEqual(
    selecionarCodigosOferta("Cerveja Heineken 330ml sem álcool", [item, semAlcool], false).codigos,
    [semAlcool.ean],
  );
});

test("vinho genérico reúne variedades da mesma marca e volume", () => {
  const itens = [
    produto("99", "Vinho Exemplo 750ml tinto seco garrafa"),
    produto("100", "Vinho Exemplo 750ml tinto suave GRF"),
    produto("101", "Vinho Outra Marca 750ml tinto suave"),
    produto("102", "Vinho Exemplo 750ml sem álcool"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Vinho Exemplo 750ml", itens, false).codigos, [
    itens[0]!.ean,
    itens[1]!.ean,
  ]);
});

test("açúcar Alto Alegre sem tipo escolhe somente refinado", () => {
  const refinado = produto("104", "Açúcar Alto Alegre 1kg refinado");
  const demerara = produto("105", "Açúcar Alto Alegre 1kg demerara");
  assert.deepEqual(
    selecionarCodigosOferta("Açúcar Alto Alegre 1kg", [refinado, demerara], false).codigos,
    [refinado.ean],
  );
});

test("detergente Ypê sem variedade reúne todos de 500ml", () => {
  const itens = [
    produto("106", "Detergente Ypê 500ml coco"),
    produto("107", "Detergente Ypê 500ml capim limão líquido"),
    produto("108", "Detergente Ypê 500ml neutro"),
    produto("109", "Detergente Outra Marca 500ml neutro"),
  ];
  assert.deepEqual(selecionarCodigosOferta("Detergente Ypê 500ml", itens, false).codigos, [
    itens[0]!.ean,
    itens[1]!.ean,
    itens[2]!.ean,
  ]);
});

test("Abacaxi Pérola por unidade aceita o PLU 1663 confirmado", () => {
  const item = produto("110", "Abacaxi Pérola", {
    ean: "1663",
    internal_code: null,
    unit: "UN",
  });
  assert.deepEqual(selecionarCodigosOferta("Abacaxi Pérola UND", [item], false).codigos, ["1663"]);
});

test("famílias comerciais confirmadas reúnem todas as variedades", () => {
  const casos = [
    [
      "Lava roupas líquido Brilhante 3L",
      "Lava roupas liq Brilhante 3L delicadeza",
      "Lava roupas liq Brilhante 3L perfume",
    ],
    [
      "Amaciante conc Aquafast 1,5L",
      "Amaciante conc Aquafast 1,5L branco ternura",
      "Amaciante conc Aquafast 1,5L rosa romance",
    ],
    [
      "Massa Isabela 400g sêmola",
      "Massa Isabela 400g sêmola espaguete",
      "Massa Isabela 400g sêmola penne",
    ],
    ["Sopão Apti 180g", "Sopão Apti 180g carne com macarrão", "Sopão Apti 180g canjão com arroz"],
    [
      "Inseticida Mat Inset aero 360ml",
      "Inseticida Mat Inset aero 360ml citronela",
      "Inseticida Mat Inset aero 360ml sem odor",
    ],
  ];
  for (const [oferta, ...descricoes] of casos) {
    const itens = descricoes.map((descricao, indice) => produto(String(120 + indice), descricao!));
    assert.equal(selecionarCodigosOferta(oferta!, itens, false).codigos.length, 2, oferta);
  }
});

test("Pom Pom Clássica Jumbo reúne todos os tamanhos Jumbo", () => {
  const itens = [
    produto("130", "Fralda desc Pom Pom clássica P C/24UN Jumbo"),
    produto("131", "Fralda desc Pom Pom clássica G C/20UN Jumbo"),
    produto("132", "Fralda desc Pom Pom outra linha G C/20UN"),
  ];
  assert.deepEqual(
    selecionarCodigosOferta("Fralda desc Pom Pom clássica Jumbo", itens, false).codigos,
    [itens[0]!.ean, itens[1]!.ean],
  );
});

test("abreviações e ordem do catálogo não impedem Nescau e Biscobom", () => {
  const nescau = produto("133", "ACHOC PO NESCAU 550G SACHE");
  const biscoito = produto("134", "BISC BISCOBOM 260G MARIA TRADICIONAL");
  assert.deepEqual(
    selecionarCodigosOferta("Achocolatado em pó Nescau 550g sachê", [nescau], false).codigos,
    [nescau.ean],
  );
  assert.deepEqual(
    selecionarCodigosOferta("Biscoito Biscobom Maria tradicional 260g", [biscoito], false).codigos,
    [biscoito.ean],
  );
});

test("repolho genérico usa o PLU confirmado do verde", () => {
  const verde = produto("135", "Repolho verde", { ean: "10399", internal_code: null });
  const roxo = produto("136", "Repolho roxo", { ean: "10382", internal_code: null });
  assert.deepEqual(selecionarCodigosOferta("Repolho UND", [verde, roxo], false).codigos, ["10399"]);
});

// QA Clube do Horti, item 14 (regra global): oferta sem marca com várias
// marcas compatíveis vai para revisão; o estoque não escolhe a marca sozinho.
test("oferta sem marca com várias marcas vai para revisão, sem desempate por estoque", () => {
  const itens = [
    produto("137", "Aipim Alfa 1kg congelado", { stock_quantity: 0 }),
    produto("138", "Aipim Beta 1kg congelado", { stock_quantity: 8 }),
    produto("139", "Aipim Gama 1kg congelado", { stock_quantity: null }),
  ];
  const resultado = selecionarCodigosOferta("Aipim congelado 1kg", itens, false);
  assert.deepEqual(resultado.codigos, []);
  assert.match(resultado.motivo ?? "", /não informa a marca e 3 marcas/);
  assert.deepEqual(
    resultado.candidatos?.map((item) => item.ean).sort(),
    itens.map((item) => item.ean).sort(),
  );
});

test("família confirmada mantém todos os EANs e explica o estoque de cada um", () => {
  const itens = [
    produto("201", "Energético Red Horse 473ml tradicional", { stock_quantity: 0 }),
    produto("202", "Energético Red Horse 473ml frutas tropicais", { stock_quantity: 5 }),
  ];
  const resultado = selecionarCodigosOferta("Energético Red Horse 473ml", itens, false);

  assert.deepEqual(resultado.codigos, [itens[0]!.ean, itens[1]!.ean]);
  assert.equal(resultado.decisoesPorCodigo?.[itens[0]!.ean!]?.status, "incluido");
  assert.match(
    resultado.decisoesPorCodigo?.[itens[0]!.ean!]?.motivos.join(" ") ?? "",
    /estoque zerado/,
  );
  assert.equal(resultado.decisoesPorCodigo?.[itens[1]!.ean!]?.status, "incluido");
});

test("ambiguidade preserva os candidatos para seleção manual", () => {
  const itens = [
    produto("141", "MASSA MOSMANN 750G SEMOLA PARAFUSO"),
    produto("142", "MASSA MOSMANN 750G SEMOLA PENNE"),
    produto("143", "MASSA MOSMANN 750G SEMOLA TALHARIM N3"),
    produto("144", "MASSA MOSMANN 750G SEMOLA TUBO"),
  ];
  const resultado = selecionarCodigosOferta("MASSA MOSMANN 750G SEMOLA", itens, false);
  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(resultado.candidatos, itens);
  assert.match(resultado.motivo ?? "", /Selecione abaixo/);
});

test("catálogo continua funcionando quando estoque ainda não foi carregado", () => {
  const item = produto("140", "Produto Exemplo 500g", { stock_quantity: null });
  assert.deepEqual(selecionarCodigosOferta("Produto Exemplo 500g", [item], false).codigos, [
    item.ean,
  ]);
});

test("correspondência exata zerada vence item menos específico com estoque", () => {
  const exato = produto("210", "MASSA MOSMANN 750G SEMOLA", { stock_quantity: 0 });
  const talharim = produto("211", "MASSA MOSMANN 750G SEMOLA TALHARIM N3", {
    stock_quantity: 12,
  });
  const resultado = selecionarCodigosOferta("MASSA MOSMANN 750G SEMOLA", [exato, talharim], false);

  assert.deepEqual(resultado.codigos, [exato.ean]);
  assert.deepEqual(resultado.candidatos, [exato, talharim]);
  assert.match(
    resultado.decisoesPorCodigo?.[talharim.ean!]?.motivos.join(" ") ?? "",
    /menos específica/,
  );
});

test("estoque desconhecido não é descrito como estoque zerado", () => {
  const desconhecido = produto("212", "Aipim Alfa 1kg congelado", {
    stock_quantity: null,
  });
  const disponivel = produto("213", "Aipim Beta 1kg congelado", { stock_quantity: 7 });
  const resultado = selecionarCodigosOferta(
    "Aipim congelado 1kg",
    [desconhecido, disponivel],
    false,
  );
  const motivos = resultado.decisoesPorCodigo?.[desconhecido.ean!]?.motivos.join(" ") ?? "";

  // Sem marca na oferta, as duas marcas vão para revisão (item 14).
  assert.deepEqual(resultado.codigos, []);
  assert.match(motivos, /estoque não informado/);
  assert.doesNotMatch(motivos, /estoque zerado/);
});

test("vinho com marca respeita cor e tipo informados", () => {
  const itens = [
    produto("214", "Vinho Canção 750ml branco seco"),
    produto("215", "Vinho Canção 750ml branco suave"),
    produto("216", "Vinho Canção 750ml tinto seco"),
    produto("217", "Vinho Canção 750ml tinto suave"),
    produto("218", "Vinho Canção 750ml rosado suave"),
    produto("219", "Vinho Country Wine 750ml branco seco"),
  ];

  assert.deepEqual(selecionarCodigosOferta("Vinho Canção 750ml branco", itens, false).codigos, [
    itens[0]!.ean,
    itens[1]!.ean,
  ]);
  assert.deepEqual(selecionarCodigosOferta("Vinho Canção 750ml tinto seco", itens, false).codigos, [
    itens[2]!.ean,
  ]);
  assert.deepEqual(selecionarCodigosOferta("Vinho Canção 750ml rosé suave", itens, false).codigos, [
    itens[4]!.ean,
  ]);
});

test("vinho sem marca fica para escolha manual", () => {
  const itens = [
    produto("220", "Vinho Canção 750ml tinto seco"),
    produto("221", "Vinho Country Wine 750ml tinto seco"),
  ];
  const resultado = selecionarCodigosOferta("Vinho tinto seco 750ml", itens, false);

  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(resultado.candidatos, itens);
  assert.match(resultado.motivo ?? "", /marca ou a linha/);
});

test("erro curto no nome mantém candidatos aproximados disponíveis", () => {
  const itens = [
    produto("222", "MASSA MOSMANN 750G SEMOLA PARAFUSO", {
      image_url: "https://exemplo.com/parafuso.png",
    }),
    produto("223", "MASSA MOSMANN 750G SEMOLA PENNE"),
    produto("224", "MASSA MOSMANN 750G SEMOLA TALHARIM N3"),
  ];
  const resultado = selecionarCodigosOferta("MASSA MOSMAN 750G SEMOLA", itens, false);
  const oferta = processarLinhasOfertas([linha("MASSA MOSMAN 750G SEMOLA")], itens)[0]!;

  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(resultado.candidatos, itens);
  assert.match(resultado.motivo ?? "", /aproximados/);
  assert.equal(oferta.imagemPorCodigo?.[itens[0]!.ean!], "https://exemplo.com/parafuso.png");
  assert.equal(oferta.imagemPorCodigo?.[itens[1]!.ean!], "");
});

test("sinônimos comerciais de couve encontram o cadastro equivalente", () => {
  const item = produto("225", "COUVE MANTEIGA UND");
  const resultado = selecionarCodigosOferta("COUVE VERDE MOLHO UND", [item], false);

  assert.deepEqual(resultado.candidatos, [item]);
});

test("descritor mini ausente no catálogo ainda oferece candidato para revisão", () => {
  const item = produto("226", "HAMBURGUER SEARA 300G CHURRASCO");
  const resultado = selecionarCodigosOferta("MINI HAMBURGUER SEARA 300G CHURRASCO", [item], false);

  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(resultado.candidatos, [item]);
  assert.match(resultado.motivo ?? "", /aproximados/);
});

test("aproximação não troca uma marca de massa por outra", () => {
  const item = produto("227", "MASSA DATIA 3KG SEMOLA BENGALA");
  const resultado = selecionarCodigosOferta("MASSA MOSMANN 3KG SEMOLA", [item], false);

  assert.deepEqual(resultado.codigos, []);
  assert.deepEqual(resultado.candidatos, undefined);
});

test("abreviação de bebida encontra a mesma identidade e medida", () => {
  const item = produto("228", "BEBIDA LACTEA TIROL 480G");
  const resultado = selecionarCodigosOferta("BEB LACTEA TIROL 480G BANDEJA", [item], false);

  assert.deepEqual(resultado.codigos, [item.ean]);
});
