/**
 * Aba Reativação sem depender da aba Ofertas:
 *
 * - a planilha de sexta/sábado enviada direto na aba é lida e cruzada com o
 *   catálogo pelo mesmo caminho da importação de Ofertas;
 * - código escolhido com dúvida (ninguém passou pela revisão de Ofertas) não
 *   vai para o Clube até ser confirmado na linha;
 * - o estado salvo guarda a fonte escolhida, e o formato antigo (versão 1,
 *   sempre a aba Ofertas) é convertido sem perder o lote nem as decisões.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";
import {
  CHAVE_ESTADO_REATIVACAO,
  ESTADO_INICIAL,
  lerEstadoReativacao,
  salvarEstadoReativacao,
} from "../src/modules/reactivation/estado-reativacao.ts";
import {
  MOTIVO_LAYOUT_NAO_RECONHECIDO,
  registrosDoLote,
} from "../src/modules/reactivation/ler-campanhas.ts";
import { lerPlanilhaSexta } from "../src/modules/reactivation/ler-sexta.ts";
import {
  DECISOES_VAZIAS,
  MOTIVO_CODIGO_COM_DUVIDA,
  confirmarCodigo,
  montarLinhaReativacao,
  montarReativacao,
  usoDosRegistros,
} from "../src/modules/reactivation/montar-reativacao.ts";
import { xlsx } from "./ingestao-apoio.ts";
import { itemSexta, lerFimDeSemanaGravado, loteDeCampanhas, registro } from "./reativacao-apoio.ts";

const FIM_DE_SEMANA = lerFimDeSemanaGravado(
  "fim-de-semana-11-12-dez.json",
  "SEXTA E SÁBADO 11.12-12.12.xlsx",
);

/** Descrições no estilo do ERP; códigos fictícios. */
function produto(description: string, codigo: string): Produto {
  return {
    id: codigo,
    description,
    ean: codigo,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: 10,
  } as Produto;
}

const CATALOGO = [
  produto("CERVEJA HEINEKEN LATA 473ML", "111"),
  produto("OLEO DE SOJA COAMO 900ML", "222"),
  produto("REFRIG COCA COLA 2L", "333"),
  produto("BATATA CONG RAPNEWBRAZ 2KG TRAD", "444"),
];

function planilhaDaSexta(): File {
  return xlsx(FIM_DE_SEMANA.planilhas[FIM_DE_SEMANA.nomeSexta]!, FIM_DE_SEMANA.nomeSexta);
}

test("planilha da sexta enviada direto: lida e cruzada com o catálogo, como em Ofertas", async () => {
  const leitura = await lerPlanilhaSexta(planilhaDaSexta(), [], CATALOGO);
  assert.equal(leitura.tipo, "lida");
  if (leitura.tipo !== "lida") return;
  assert.equal(leitura.nomeArquivo, "SEXTA E SÁBADO 11.12-12.12.xlsx");
  assert.equal(leitura.itens.length, 19);
  // Ids únicos: as decisões da tela são guardadas por eles.
  assert.equal(new Set(leitura.itens.map((item) => item.id)).size, 19);
  const codigos = Object.fromEntries(
    leitura.itens.filter((item) => item.codigos.length).map((item) => [item.nome, item.codigos]),
  );
  assert.deepEqual(codigos, {
    "ÓLEO DE SOJA COAMO 900 ML": ["222"],
    "BATATA CONG NEWBRAZ 2KG": ["444"],
    "REFRIGERANTE COCA COLA 2L TRAD": ["333"],
    "CERVEJA HEINEKEN 473ML": ["111"],
  });
  // Os mapas derivados do catálogo e a linha bruta não vão para o navegador.
  for (const item of leitura.itens)
    for (const campo of ["decisoesPorCodigo", "nomesPorCodigo", "imagemPorCodigo", "linhaOrigem"])
      assert.equal(campo in item, false, `${item.nome}: ${campo}`);
});

test("itens enviados direto cruzam com as campanhas: com código e campanha = pronto", async () => {
  const leitura = await lerPlanilhaSexta(planilhaDaSexta(), [], CATALOGO);
  assert.equal(leitura.tipo, "lida");
  if (leitura.tipo !== "lida") return;
  const registros = registrosDoLote(await loteDeCampanhas(FIM_DE_SEMANA));
  const linhas = montarReativacao(leitura.itens, registros, DECISOES_VAZIAS);
  const prontos = linhas
    .filter((linha) => linha.status === "pronto")
    .map((linha) => [linha.item.nome, linha.preco?.valido ? linha.preco.precoClube : null]);
  assert.deepEqual(prontos, [
    ["ÓLEO DE SOJA COAMO 900 ML", 7.29],
    ["BATATA CONG NEWBRAZ 2KG", 17.99],
    ["REFRIGERANTE COCA COLA 2L TRAD", 9.49],
    ["CERVEJA HEINEKEN 473ML", 5.19],
  ]);
  // Achado na campanha, mas sem item no catálogo: não vai para o Clube.
  const salsicha = linhas.find((linha) => linha.item.nome === "SALSICHA NOBRE 3KG");
  assert.equal(salsicha?.status, "sem_codigo");
});

test("layout que pede mapeamento não é adivinhado: a sexta fica não lida, com o motivo", async () => {
  const semCabecalho = xlsx([
    ["A", "B", "C"],
    ["CERVEJA HEINEKEN 473ML", "5,79", "4,99"],
  ]);
  const leitura = await lerPlanilhaSexta(semCabecalho, [], CATALOGO);
  assert.deepEqual(leitura, {
    tipo: "nao_lida",
    nomeArquivo: "planilha.xlsx",
    motivo: MOTIVO_LAYOUT_NAO_RECONHECIDO,
  });
});

test("código com dúvida: Sem código até confirmar; confirmação vale só para aqueles códigos", () => {
  const campanha = [registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19)];
  const duvidoso = itemSexta("CERVEJA HEINEKEN 473ML", { nota: 0.3 });
  const antes = montarLinhaReativacao(duvidoso, campanha, DECISOES_VAZIAS);
  assert.equal(antes.status, "sem_codigo");
  assert.equal(antes.codigoComDuvida, true);
  assert.deepEqual(antes.motivos, [MOTIVO_CODIGO_COM_DUVIDA]);

  const decisoes = confirmarCodigo(DECISOES_VAZIAS, duvidoso);
  const depois = montarLinhaReativacao(duvidoso, campanha, decisoes);
  assert.equal(depois.status, "pronto");
  assert.equal(depois.codigoComDuvida, false);

  // Outro código no mesmo item: a confirmação antiga não vale mais.
  const outroCodigo = { ...duvidoso, codigos: ["7890000099999"] };
  assert.equal(montarLinhaReativacao(outroCodigo, campanha, decisoes).status, "sem_codigo");
});

test("código revisado na aba Ofertas não pede nova confirmação", () => {
  const campanha = [registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19)];
  const revisado = itemSexta("CERVEJA HEINEKEN 473ML", {
    nota: 0.3,
    codigoRevisadoManualmente: true,
  });
  assert.equal(montarLinhaReativacao(revisado, campanha, DECISOES_VAZIAS).status, "pronto");
});

test("uso do lote: cada registro conta os itens da sexta que voltam com ele", () => {
  const heineken = registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19);
  const sobra = registro("CERVEJA AMSTEL 350ML", 3.99, 3.49);
  const linhas = montarReativacao(
    [itemSexta("CERVEJA HEINEKEN 473ML"), itemSexta("PEPSI 2L")],
    [heineken, sobra],
    DECISOES_VAZIAS,
  );
  assert.deepEqual([...usoDosRegistros(linhas)], [[heineken.id, 1]]);
});

/** `localStorage` em memória, só para o estado salvo. */
function armazenamento(inicial: Record<string, string> = {}) {
  const dados = new Map(Object.entries(inicial));
  return {
    local: {
      getItem: (chave: string) => dados.get(chave) ?? null,
      setItem: (chave: string, valor: string) => void dados.set(chave, valor),
    } as unknown as Storage,
  };
}

test("estado salvo guarda a planilha enviada aqui e volta igual", () => {
  const escopo = armazenamento();
  const item = itemSexta("CERVEJA HEINEKEN 473ML");
  const estado = {
    ...ESTADO_INICIAL,
    fonteSexta: { tipo: "arquivo" as const, nomeArquivo: "SEXTA.xlsx", itens: [item] },
    decisoes: { ...DECISOES_VAZIAS, codigosConfirmados: { [item.id]: item.codigo } },
  };
  salvarEstadoReativacao(escopo, estado);
  assert.deepEqual(lerEstadoReativacao(escopo), { tipo: "lido", estado });
});

test("estado da versão 1 (sempre a aba Ofertas) é convertido, mantendo lote e decisões", () => {
  const v1 = {
    versao: 1,
    arquivos: [],
    decisoes: { escolhas: { a: "CLUBE.xlsx#1" }, tratados: ["b"], custosConferidos: {} },
    carrossel: "Ofertas",
    ativarEm: "",
    inativarEm: "",
  };
  const escopo = armazenamento({ [CHAVE_ESTADO_REATIVACAO]: JSON.stringify(v1) });
  assert.deepEqual(lerEstadoReativacao(escopo), {
    tipo: "lido",
    estado: {
      fonteSexta: { tipo: "ofertas" },
      arquivos: [],
      decisoes: {
        escolhas: { a: "CLUBE.xlsx#1" },
        tratados: ["b"],
        custosConferidos: {},
        codigosConfirmados: {},
      },
      carrossel: "Ofertas",
      ativarEm: "",
      inativarEm: "",
    },
  });
});

test("item salvo sem os campos que a tela usa é recusado, não completado", () => {
  const quebrado = {
    ...ESTADO_INICIAL,
    versao: 2,
    fonteSexta: { tipo: "arquivo", nomeArquivo: "SEXTA.xlsx", itens: [{ nome: "SEM ID" }] },
  };
  const escopo = armazenamento({ [CHAVE_ESTADO_REATIVACAO]: JSON.stringify(quebrado) });
  assert.deepEqual(lerEstadoReativacao(escopo), { tipo: "invalido" });
});
