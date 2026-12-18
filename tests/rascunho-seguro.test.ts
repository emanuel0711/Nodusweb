/**
 * Passo 3: gravação segura no navegador, limpeza das memórias locais, edição
 * pelo id da oferta e confirmações/"Desfazer" no lugar do confirm() nativo.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  DIAS_RETENCAO_MEMORIA,
  diaDe,
  erroDeCota,
  gravarLocal,
  podarMemorias,
} from "../src/modules/ofertas/memoria-local.ts";
import { acharOferta, garantirIds, type Oferta } from "../src/modules/ofertas/processar-ofertas.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

function oferta(nome: string): Oferta {
  return { nome, codigos: [], imagem: "", nota: 1 } as unknown as Oferta;
}

test("gravarLocal não lança: avisa e devolve false quando o navegador recusa", () => {
  const cheio = {
    setItem: () => {
      throw new DOMException("cheio", "QuotaExceededError");
    },
  };
  const avisos: unknown[] = [];
  assert.equal(
    gravarLocal(cheio, "k", "v", (erro) => avisos.push(erro)),
    false,
  );
  assert.equal(avisos.length, 1);
  assert.equal(erroDeCota(avisos[0]), true);

  const gravados = new Map<string, string>();
  const ok = { setItem: (chave: string, valor: string) => void gravados.set(chave, valor) };
  assert.equal(
    gravarLocal(ok, "k", "v", () => assert.fail("não deveria avisar")),
    true,
  );
  assert.equal(gravados.get("k"), "v");
  assert.equal(erroDeCota(new Error("outro")), false);
});

test("podarMemorias: nada some na primeira vez, o que não aparece há 150 dias sai", () => {
  const agora = Date.UTC(2026, 11, 14);
  const hoje = diaDe(agora);
  const memorias = {
    imagens: { "ARROZ 5KG": "https://a", "FEIJAO 1KG": "https://f", VELHO: "https://v" },
    revisoes: ["ARROZ 5KG", "VELHO", "SEM USO REGISTRADO"],
    custos: { "FEIJAO 1KG": ["sig"], VELHO: ["sig"] },
    uso: {
      "ARROZ 5KG": hoje - 10,
      "FEIJAO 1KG": hoje - 400,
      VELHO: hoje - DIAS_RETENCAO_MEMORIA - 1,
    },
  };
  // FEIJAO está na planilha de hoje: volta a contar como usado.
  const podadas = podarMemorias(memorias, ["FEIJAO 1KG"], agora);
  assert.deepEqual(podadas.imagens, { "ARROZ 5KG": "https://a", "FEIJAO 1KG": "https://f" });
  assert.deepEqual(podadas.revisoes, ["ARROZ 5KG", "SEM USO REGISTRADO"]);
  assert.deepEqual(podadas.custos, { "FEIJAO 1KG": ["sig"] });
  assert.equal(podadas.uso["FEIJAO 1KG"], hoje);
  assert.equal(podadas.uso["SEM USO REGISTRADO"], hoje); // chave antiga: conta como hoje
  assert.equal(podadas.uso["ARROZ 5KG"], hoje - 10);
  assert.equal("VELHO" in podadas.uso, false);
});

test("podarMemorias: acima do teto saem as menos usadas", () => {
  const agora = Date.UTC(2026, 11, 14);
  const hoje = diaDe(agora);
  const podadas = podarMemorias(
    {
      imagens: { A: "https://a", B: "https://b", C: "https://c" },
      revisoes: [],
      custos: {},
      uso: { A: hoje - 3, B: hoje - 1, C: hoje - 2 },
    },
    [],
    agora,
    { limite: 2 },
  );
  assert.deepEqual(Object.keys(podadas.imagens).sort(), ["B", "C"]);
});

test("acharOferta não cai em outra linha com o mesmo nome quando o id sumiu", () => {
  const [a, b] = garantirIds([oferta("LEITE 1L"), oferta("LEITE 1L")]);
  // Linha `a` removida ou separada pelo agrupamento: a edição não vai para `b`.
  assert.equal(acharOferta([b!], { ...a! }), undefined);
  assert.equal(acharOferta([b!, a!], { ...a! }), a);
  // Oferta antiga, sem id: continua achada pelo nome e pela linha da planilha.
  const legada = oferta("ARROZ 5KG");
  assert.equal(acharOferta([{ ...legada }], legada)?.nome, "ARROZ 5KG");
});

test("hook: gravações protegidas, edição pelo id e remoção com Desfazer", async () => {
  const hook = await ler("src/modules/ofertas/use-ofertas.ts");
  assert.doesNotMatch(hook, /escopo\.(local|sessao)\.setItem/);
  assert.match(hook, /function alterar\(alvo: Oferta, mudancaPedida: Partial<Oferta>\)/);
  assert.match(hook, /function remover\(alvo: Oferta\)/);
  assert.match(hook, /function conferirCustoDaOferta\(alvo: Oferta\)/);
  assert.match(hook, /label: "Desfazer"/);
  assert.doesNotMatch(hook, /i !== indice/);
  // A memória de códigos (sincronizada com o servidor) não entra na limpeza.
  assert.doesNotMatch(hook, /podarMemorias\([^)]*MEMORY_KEY/);
});

test("tela de ofertas edita e remove pela oferta, não pela posição", async () => {
  const tela = await ler("src/routes/_authenticated/ofertas.tsx");
  assert.doesNotMatch(tela, /ofertas\.indexOf\(item\)/);
  assert.match(tela, /alterar\(item, \{/);
  assert.match(tela, /remover\(item\)/);
  assert.doesNotMatch(tela, /alterar\(indice/);
  // O modal de revisão saiu da página para ser usado também pela Reativação.
  const modal = await ler("src/components/ofertas/DialogRevisaoOferta.tsx");
  assert.match(modal, /alterar\(ofertaDoModal, mudanca\)/);
  assert.doesNotMatch(modal, /alterar\(indice/);
});

test("nenhum confirm() nativo; o diálogo de confirmação fica na raiz", async () => {
  for (const arquivo of [
    "src/routes/_authenticated/ofertas.tsx",
    "src/routes/_authenticated/catalogo.tsx",
    "src/modules/catalogo/use-catalogo.ts",
    "src/components/HistoricoImportacoes.tsx",
  ]) {
    const fonte = await ler(arquivo);
    assert.doesNotMatch(fonte, /(?<![\w.])confirm\(/, arquivo);
    assert.match(fonte, /await confirmar\(\{/, arquivo);
  }
  assert.match(await ler("src/routes/__root.tsx"), /<DialogoConfirmacao \/>/);
});
