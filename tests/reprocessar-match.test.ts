/**
 * "Reprocessar match": depois de editar o nome, a oferta é cruzada de novo sem
 * reenviar a planilha, sem perder a origem nem os dados da planilha.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";
import { temMudancaDaPessoa } from "../src/modules/ofertas/conta-ofertas.ts";
import { motivosPendencia, NOTA_MINIMA } from "../src/modules/ofertas/pendencias.ts";
import {
  aplicarFardoManual,
  cruzarOferta,
  manterRevisoesManuais,
  MOTIVO_CODIGOS_ALTERADOS,
  nomeExibido,
  processarLinhasOfertas,
  renomearOferta,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
import {
  chaveMemoriaOferta,
  matchDesatualizado,
  nomeDoCruzamento,
  reagruparOfertas,
  recalcularPeloNomeCruzado,
  reprocessarMatch,
  temSelecaoManual,
} from "../src/modules/ofertas/reprocessar-match.ts";
import {
  DECISOES_VAZIAS,
  montarLinhaReativacao,
} from "../src/modules/reactivation/montar-reativacao.ts";
import { registro } from "./reativacao-apoio.ts";

function produto(description: string, ean: string, extra: Partial<Produto> = {}): Produto {
  return {
    id: ean,
    description,
    ean,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: 5.99,
    cost: 3.6,
    category: null,
    image_url: `https://exemplo/${ean}.png`,
    stock_quantity: 100,
    ...extra,
  };
}

const TALHARIM = "7898013651592";
const ESPAGUETE = "7898013651585";
const catalogo = [
  produto("MASSA FRESCA NONANELLA 400G ESPAGUETE", ESPAGUETE),
  produto("MASSA FRESCA NONANELLA 400G TALHARIM", TALHARIM),
  produto("REFRIG COCA COLA 2L PET", "7894900011517"),
  produto("REFRIG COCA COLA 2L ZERO PET", "7894900701517"),
  produto("REFRIG PEPSI 2L PET", "7892840800000"),
  produto("LEITE DALIA 1L INTEGRAL", "7891000000011"),
  produto("LEITE DALIA 1L DESNATADO", "7891000000028"),
];
const NOME_PLANILHA = "MASSA FRESCA NONANELLA 400G TALHARIM";
const NOME_EDITADO = "MASSA FRESCA NONANELLA 400G ESPAGUETE";

function importar(nome: string, limite = ""): Oferta[] {
  return processarLinhasOfertas(
    [{ DESCRICAO: nome, OFERTA: 5.99, CLUBE: 4.99, LIMITE: limite }],
    catalogo,
  ).map((oferta, i) => ({ ...oferta, id: `id-${i}` }));
}
const importada = (nome = NOME_PLANILHA) => importar(nome)[0]!;
const renomear = (oferta: Oferta, nome = NOME_EDITADO) => renomearOferta(oferta, nome)!;
function reprocessada(oferta: Oferta, lembradas?: (nova: Oferta) => Oferta) {
  const resultado = reprocessarMatch(oferta, catalogo, lembradas);
  assert.equal(resultado.erro, undefined);
  if (resultado.erro !== undefined) throw new Error(resultado.erro);
  return resultado;
}
const estaDesatualizada = (oferta: Oferta) =>
  motivosPendencia(oferta, NOTA_MINIMA).match_desatualizado;

test("editar o nome deixa o match desatualizado; caixa, acento e espaço não contam", () => {
  const original = importada();
  assert.equal(matchDesatualizado(original), false);
  assert.equal(
    matchDesatualizado(renomear(original, "massa fresca Nonanella 400g Talharím")),
    false,
  );
  const editada = renomear(original);
  assert.deepEqual(editada.codigos, [TALHARIM]);
  assert.equal(estaDesatualizada(editada), true);
  assert.equal(estaDesatualizada(renomear(editada, NOME_PLANILHA)), false);
});

test("reprocessar troca códigos e imagem e mantém os dados da planilha e a origem", () => {
  const original = importada();
  const { oferta, codigosMudaram } = reprocessada(renomear(original));
  assert.equal(codigosMudaram, true);
  assert.deepEqual(oferta.codigos, [ESPAGUETE]);
  assert.equal(oferta.ean, ESPAGUETE);
  assert.equal(oferta.imagem, `https://exemplo/${ESPAGUETE}.png`);
  assert.equal(nomeExibido(oferta), NOME_EDITADO);
  assert.equal(estaDesatualizada(oferta), false);
  for (const campo of [
    "id",
    "nome",
    "nomeOriginal",
    "origemId",
    "linhaOrigem",
    "modoAgrupamento",
    "preco",
    "precoClube",
    "limiteBruto",
  ] as const)
    assert.deepEqual(oferta[campo], original[campo], campo);
  assert.ok(oferta.origemId);
});

test("o resultado é o mesmo de importar a planilha com o nome editado", () => {
  const { oferta } = reprocessada(renomear(importada()));
  const direta = importada(NOME_EDITADO);
  for (const campo of ["codigos", "nota", "motivoRevisao", "limite", "unidade", "fardo"] as const)
    assert.deepEqual(oferta[campo], direta[campo], campo);
});

test("voltar ao nome da planilha pede novo match e ele traz os códigos originais", () => {
  const { oferta } = reprocessada(renomear(importada()));
  const restaurada = renomear(oferta, NOME_PLANILHA);
  assert.equal(estaDesatualizada(restaurada), true);
  const deVolta = reprocessada(restaurada).oferta;
  assert.deepEqual(deVolta.codigos, [TALHARIM]);
  assert.equal(deVolta.nomeCruzado, undefined);
  assert.equal(estaDesatualizada(deVolta), false);
});

test("seleção manual é detectada, e códigos confirmados que mudam voltam para revisão", () => {
  assert.equal(temSelecaoManual(importada()), false);
  const confirmada: Oferta = {
    ...importada(),
    codigosEditados: true,
    codigoRevisadoManualmente: true,
    revisadoManualmente: true,
  };
  assert.equal(temSelecaoManual(confirmada), true);
  assert.equal(temSelecaoManual({ ...confirmada, codigos: [] }), false);
  const { oferta } = reprocessada(renomear(confirmada));
  assert.equal(oferta.revisadoManualmente, false);
  assert.equal(oferta.codigoRevisadoManualmente, false);
  assert.equal(oferta.motivoRevisao, MOTIVO_CODIGOS_ALTERADOS);
  assert.equal(motivosPendencia(oferta, NOTA_MINIMA).com_duvida, true);
});

test("se o match dá os mesmos códigos, revisões e imagem escolhida ficam", () => {
  const revisada: Oferta = {
    ...importada(),
    imagem: "https://exemplo/manual.png",
    revisadoManualmente: true,
    codigoRevisadoManualmente: true,
    imagemRevisadaManualmente: true,
  };
  const { oferta, codigosMudaram } = reprocessada(
    renomear(revisada, "MASSA NONANELLA FRESCA TALHARIM 400G"),
  );
  assert.equal(codigosMudaram, false);
  assert.equal(oferta.revisadoManualmente, true);
  assert.equal(oferta.codigoRevisadoManualmente, true);
  assert.equal(oferta.imagemRevisadaManualmente, true);
  assert.equal(oferta.imagem, "https://exemplo/manual.png");
  assert.equal(estaDesatualizada(oferta), false);
});

test("sem produto para o nome novo, a oferta fica sem código e sem a imagem antiga", () => {
  const { oferta } = reprocessada(renomear(importada(), "SABAO EM PO INEXISTENTE 5KG"));
  assert.deepEqual(oferta.codigos, []);
  assert.equal(oferta.imagem, "");
  const motivos = motivosPendencia(oferta, NOTA_MINIMA);
  assert.equal(motivos.sem_codigo, true);
  assert.equal(motivos.sem_imagem, true);
});

test("nome com vários produtos é recusado; agrupada à mão reúne os códigos", () => {
  const editada = renomear(importada(), "COCA COLA 2L TRAD / ZERO");
  const recusada = reprocessarMatch(editada, catalogo);
  assert.match(recusada.erro ?? "", /cita 2 produtos/);
  const { oferta } = reprocessada({ ...editada, modoAgrupamento: "grouped" });
  assert.deepEqual([...oferta.codigos].sort(), ["7894900011517", "7894900701517"]);
  assert.equal(oferta.nome, NOME_PLANILHA);
});

test("linha separada mantém a origem comum com as irmãs", () => {
  const [tradicional, zero] = importar("COCA COLA 2L TRAD / ZERO");
  const { oferta } = reprocessada(renomear(tradicional!, "PEPSI 2L"));
  assert.deepEqual(oferta.codigos, ["7892840800000"]);
  assert.equal(oferta.origemId, zero!.origemId);
  assert.equal(oferta.nomeOriginal, zero!.nomeOriginal);
  assert.equal(oferta.agrupamentoDetectado, "split");
});

test("EXCETO tirado do nome não volta pela célula da planilha", () => {
  const comExcecao = importada("MASSA FRESCA NONANELLA 400G ESPAGUETE EXCETO ESPAGUETE");
  assert.deepEqual(comExcecao.codigos, []);
  const { oferta } = reprocessada(renomear(comExcecao));
  assert.deepEqual(oferta.codigos, [ESPAGUETE]);
  assert.deepEqual(oferta.excecoes, []);
  // E o recálculo do rascunho também não a traz de volta.
  const reaberta = recalcularPeloNomeCruzado(oferta, (alvo) =>
    cruzarOferta({ ...alvo.linhaOrigem }, catalogo, alvo.nome, alvo.excecoes)!,
  );
  assert.deepEqual(reaberta.codigos, [ESPAGUETE]);
  assert.deepEqual(reaberta.linhaOrigem, comExcecao.linhaOrigem);
});

test("códigos lembrados para o nome novo são aplicados, como na importação", () => {
  const chamadas: string[] = [];
  const lembrar = (nova: Oferta): Oferta => {
    chamadas.push(nova.nome);
    return { ...nova, codigos: ["7894900011517"], codigosEditados: true };
  };
  const { oferta } = reprocessada(renomear(importada()), lembrar);
  assert.deepEqual(chamadas, [NOME_EDITADO]);
  assert.deepEqual(oferta.codigos, ["7894900011517"]);
  // Mesma chave do nome anterior: a escolha antiga não volta por cima do pedido.
  reprocessada(renomear(importada(), "NONANELLA MASSA FRESCA 400G TALHARIM"), lembrar);
  assert.equal(chamadas.length, 1);
});

test("recalcular (rascunho reaberto) e trocar o fardo mantêm os códigos do nome novo", () => {
  const editada = renomear(importar("REFRIG COCA COLA 2L", "2 FARDOS")[0]!, "REFRIG PEPSI 2L");
  const { oferta } = reprocessada(editada);
  assert.deepEqual(oferta.codigos, ["7892840800000"]);
  const comFardo = recalcularPeloNomeCruzado(JSON.parse(JSON.stringify(oferta)) as Oferta, (alvo) =>
    aplicarFardoManual(alvo, { modo: "avulso", unidades: 6 }, catalogo),
  );
  assert.deepEqual(comFardo.codigos, ["7892840800000"]);
  assert.equal(comFardo.limite, 12);
  assert.equal(comFardo.nome, "REFRIG COCA COLA 2L");
  assert.equal(comFardo.nomeOriginal, oferta.nomeOriginal);
  assert.deepEqual(comFardo.linhaOrigem, oferta.linhaOrigem);
  assert.equal(nomeDoCruzamento(comFardo), "REFRIG PEPSI 2L");
  assert.equal(estaDesatualizada(comFardo), false);
});

test("a confirmação pendente depois do match continua pendente ao reabrir", () => {
  const { oferta } = reprocessada(
    renomear({ ...importada(), codigosEditados: true, codigoRevisadoManualmente: true }),
  );
  const reabrir = (salva: Oferta) =>
    recalcularPeloNomeCruzado(salva, (alvo) =>
      manterRevisoesManuais(alvo, cruzarOferta({ ...alvo.linhaOrigem }, catalogo, alvo.nome)!),
    );
  assert.equal(reabrir(oferta).motivoRevisao, MOTIVO_CODIGOS_ALTERADOS);
  const confirmada = { ...oferta, codigoRevisadoManualmente: true, motivoRevisao: null };
  assert.equal(reabrir(confirmada).motivoRevisao, null);
});

test("separar pelos códigos marcados dá a cada linha a própria chave de memória", () => {
  const { oferta } = reprocessada(renomear(importada("LEITE DALLIA 1L"), "LEITE DALIA 1L"));
  const marcada: Oferta = {
    ...oferta,
    codigos: ["7891000000011", "7891000000028"],
    codigosEditados: true,
  };
  const { novas, ofertas } = reagruparOfertas([marcada], marcada, "split", catalogo);
  assert.equal(novas.length, 2);
  assert.deepEqual(ofertas, novas);
  assert.equal(new Set(novas.map(chaveMemoriaOferta)).size, 2);
  assert.ok(novas.every((nova) => !matchDesatualizado(nova)));
  assert.ok(novas.every((nova) => nova.origemId === oferta.origemId));
});

test("reprocessar e manter os códigos contam como mudança do rascunho; confirmar, não", () => {
  const texto = (oferta: Oferta) => JSON.stringify({ ofertas: [oferta] });
  const editada = renomear(importada());
  assert.equal(temMudancaDaPessoa(texto(editada), texto(reprocessada(editada).oferta)), true);
  assert.equal(
    temMudancaDaPessoa(texto(editada), texto({ ...editada, nomeDosCodigos: NOME_EDITADO })),
    true,
  );
  const original = importada();
  assert.equal(
    temMudancaDaPessoa(texto(original), texto({ ...original, nomeDosCodigos: NOME_PLANILHA })),
    false,
  );
});

test("Reativação procura o preço da campanha pelo nome dos códigos, não pelo da planilha", () => {
  const { oferta } = reprocessada(renomear(importada()));
  const registros = [registro(NOME_PLANILHA, 9.9, 1.99), registro(NOME_EDITADO, 9.9, 7.99)];
  const linha = montarLinhaReativacao({ ...oferta, id: "id-0" }, registros, DECISOES_VAZIAS);
  assert.equal(linha.registro?.descricao, NOME_EDITADO);
});
