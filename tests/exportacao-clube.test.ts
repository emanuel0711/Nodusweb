/**
 * Exportação do "Configurar arquivo do Clube": coluna P ("Sobrescrever lojas")
 * sempre "SIM", e o fluxo de geração com loading, trava contra clique duplo,
 * aviso de sucesso e erro com o estado liberado para tentar de novo.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as XLSX from "xlsx";
import {
  COLUNAS_DO_CLUBE,
  gerarPlanilhaDoClube,
  type OfertaParaExportar,
} from "../src/modules/planilhas/planilha.ts";
import {
  executarExportacaoUnica,
  MENSAGEM_ERRO_EXPORTACAO,
  motivoBloqueioExportacao,
  mensagemSucessoExportacao,
  type ResultadoTarefaExportacao,
} from "../src/modules/ofertas/exportacao-clube.ts";
import type { Oferta } from "../src/modules/ofertas/processar-ofertas.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

function oferta(parcial: Partial<OfertaParaExportar> = {}): OfertaParaExportar {
  return {
    name: "Banana prata Kg",
    price: 6.99,
    promotionalPrice: 4.99,
    limit: 3,
    imageUrl: "",
    code: "123",
    codeType: "Interno",
    unidade: "Kg",
    ...parcial,
  };
}

function abaGerada(ofertas: OfertaParaExportar[]) {
  const bytes = gerarPlanilhaDoClube(ofertas, {
    carrossel: "13533 - Hortifruti",
    ativarEm: "08/12/2026 17:00:00",
    inativarEm: "09/12/2026 22:00:00",
  });
  const livro = XLSX.read(bytes, { type: "array" });
  assert.deepEqual(livro.SheetNames, ["Descontos"], "a exportação tem uma única aba");
  return livro.Sheets["Descontos"]!;
}

test('coluna P do arquivo do Clube é "Sobrescrever lojas"', () => {
  const aba = abaGerada([oferta()]);
  assert.equal(COLUNAS_DO_CLUBE[15], "Sobrescrever lojas");
  assert.equal(aba["P1"]!.v, "Sobrescrever lojas");
});

test('coluna P sai "SIM" em todas as linhas, para qualquer oferta', () => {
  const ofertas = [
    oferta(),
    oferta({ name: "Coca-Cola 2L", unidade: "Unidade", codeType: "EAN", code: "7894900011517" }),
    oferta({ name: "Sem limite", limit: null, price: null }),
    oferta({ name: "Vários códigos", code: "1;2;3" }),
  ];
  const aba = abaGerada(ofertas);
  for (let linha = 2; linha <= ofertas.length + 1; linha++) {
    const celula = aba[`P${linha}`] as XLSX.CellObject;
    assert.equal(celula.t, "s", `P${linha} é texto`);
    assert.equal(celula.v, "SIM", `P${linha}`);
  }
  const linhas = XLSX.utils.sheet_to_json<Record<string, unknown>>(aba);
  assert.ok(linhas.every((l) => l["Sobrescrever lojas"] === "SIM"));
  assert.ok(linhas.every((l) => l["Sobrescrever lojas"] !== "Não"));
  // As demais colunas fixas continuam como antes.
  assert.ok(linhas.every((l) => l["Check-In"] === "Não"));
  assert.ok(linhas.every((l) => l["Não exigir ativação no App"] === "Ativação automática"));
});

test("modal resume Sobrescrever lojas como SIM", async () => {
  const pagina = await ler("src/routes/_authenticated/ofertas.tsx");
  assert.match(pagina, /Sobrescrever lojas: <strong>SIM<\/strong>/);
});

function controle() {
  const estados: boolean[] = [];
  return {
    estados,
    emAndamento: { current: false },
    definirGerando: (v: boolean) => estados.push(v),
  };
}

test("exportação liga o loading durante a geração e desliga ao terminar", async () => {
  const c = controle();
  let durante: boolean | undefined;
  const resultado = await executarExportacaoUnica(c, async () => {
    durante = c.emAndamento.current;
    assert.deepEqual(c.estados, [true]);
    return { status: "gerada", arquivo: "modelo para o clube.xlsx" };
  });
  assert.equal(durante, true);
  assert.deepEqual(c.estados, [true, false]);
  assert.equal(c.emAndamento.current, false);
  assert.deepEqual(resultado, { status: "gerada", arquivo: "modelo para o clube.xlsx" });
  assert.match(mensagemSucessoExportacao("modelo para o clube.xlsx"), /Planilha do Clube gerada/);
});

test("clique duplo durante a geração não dispara uma segunda exportação", async () => {
  const c = controle();
  let chamadas = 0;
  let liberar!: () => void;
  const tarefa = () =>
    new Promise<ResultadoTarefaExportacao>((resolve) => {
      chamadas++;
      liberar = () => resolve({ status: "gerada", arquivo: "x.xlsx" });
    });
  const primeira = executarExportacaoUnica(c, tarefa);
  const segunda = await executarExportacaoUnica(c, tarefa);
  assert.deepEqual(segunda, { status: "ignorada" });
  assert.equal(chamadas, 1);
  liberar();
  assert.equal((await primeira).status, "gerada");
  // Depois de terminar, um novo clique volta a funcionar.
  await executarExportacaoUnica(c, async () => ({ status: "bloqueada" }));
  assert.deepEqual(c.estados, [true, false, true, false]);
});

test("erro na geração vira mensagem clara e libera o botão para tentar de novo", async () => {
  const c = controle();
  const resultado = await executarExportacaoUnica(c, async () => {
    throw new Error("Falha de rede");
  });
  assert.equal(resultado.status, "erro");
  assert.ok(resultado.status === "erro" && resultado.mensagem.startsWith(MENSAGEM_ERRO_EXPORTACAO));
  assert.ok(resultado.status === "erro" && resultado.mensagem.includes("Falha de rede"));
  assert.match(MENSAGEM_ERRO_EXPORTACAO, /tentar de novo/);
  assert.equal(c.emAndamento.current, false);
  assert.deepEqual(c.estados, [true, false]);
  const nova = await executarExportacaoUnica(c, async () => ({ status: "gerada", arquivo: "a" }));
  assert.equal(nova.status, "gerada");
});

test("validação bloqueada também desliga o loading", async () => {
  const c = controle();
  const resultado = await executarExportacaoUnica(c, async () => ({ status: "bloqueada" }));
  assert.deepEqual(resultado, { status: "bloqueada" });
  assert.deepEqual(c.estados, [true, false]);
});

test("tela desmontada no meio da geração não mexe no estado", async () => {
  const c = controle();
  await executarExportacaoUnica({ ...c, montado: () => false }, async () => ({
    status: "cancelada",
  }));
  assert.deepEqual(c.estados, [true]);
  assert.equal(c.emAndamento.current, false);
});

test("modal mostra loading, desabilita botões e campos e avisa o resultado", async () => {
  const [pagina, hook] = await Promise.all([
    ler("src/routes/_authenticated/ofertas.tsx"),
    ler("src/modules/ofertas/use-ofertas.ts"),
  ]);
  const modal = pagina.slice(pagina.indexOf("function DialogExportacao"));
  assert.match(modal, /<Button onClick=\{exportar\} disabled=\{gerandoPlanilha\}/);
  assert.match(modal, /gerandoPlanilha \? \([\s\S]*?Loader2[\s\S]*?Gerando planilha\.\.\./);
  assert.match(modal, /variant="outline"\s+disabled=\{gerandoPlanilha\}/);
  assert.match(modal, /<fieldset\s+disabled=\{gerandoPlanilha\}/);
  assert.match(modal, /role="status"\s+aria-live="polite"/);
  // O hook usa a trava única, avisa sucesso/erro e não deixa fechar o modal no meio.
  assert.match(hook, /executarExportacaoUnica\(/);
  assert.match(hook, /toast\.success\(mensagemSucessoExportacao/);
  assert.match(hook, /toast\.error\(resultado\.mensagem\)/);
  assert.match(hook, /if \(!aberto && exportacaoEmCurso\.current\) return;/);
});

// ---------------------------------------------------------------------------
// Bloqueios da exportação (antes ficavam soltos dentro do hook, sem teste)
// ---------------------------------------------------------------------------

const campos = {
  carrossel: "13533 - Hortifruti",
  ativarEm: "2026-12-10T08:00",
  inativarEm: "2026-12-11T23:59",
};
const catalogoBloqueio = [{ ean: "789", internal_code: null, description: "X" } as Produto];
function ofertaBloqueio(parcial: Partial<Oferta> = {}): Oferta {
  return {
    nome: "X",
    preco: 5,
    precoClube: 4,
    limiteBruto: "",
    limite: null,
    unidade: "Unidade",
    porQuilo: false,
    ean: "789",
    codigo: "789",
    codigoInterno: "",
    codigos: ["789"],
    excecoes: [],
    imagem: "",
    encontrado: "X",
    nota: 1,
    ...parcial,
  } as Oferta;
}

test("exportação: sem ofertas avisa para importar, não para preencher o carrossel", () => {
  assert.match(
    motivoBloqueioExportacao([], campos, catalogoBloqueio) ?? "",
    /Importe uma planilha/,
  );
});

test("exportação: campos vazios, sem preço Clube, custo acima e código fora do catálogo bloqueiam", () => {
  const ok = [ofertaBloqueio()];
  assert.equal(motivoBloqueioExportacao(ok, campos, catalogoBloqueio), null);
  assert.match(
    motivoBloqueioExportacao(ok, { ...campos, carrossel: "  " }, catalogoBloqueio) ?? "",
    /Preencha Carrossel/,
  );
  assert.match(
    motivoBloqueioExportacao([ofertaBloqueio({ precoClube: null })], campos, catalogoBloqueio) ??
      "",
    /^1 oferta\(s\) sem preço promocional/,
  );
  assert.match(
    motivoBloqueioExportacao(
      [ofertaBloqueio({ custoPorCodigo: { "789": 9 } })],
      campos,
      catalogoBloqueio,
    ) ?? "",
    /custo acima do preço Clube/,
  );
  assert.match(
    motivoBloqueioExportacao([ofertaBloqueio({ codigos: ["111"] })], campos, catalogoBloqueio) ??
      "",
    /sem código válido no catálogo/,
  );
});
