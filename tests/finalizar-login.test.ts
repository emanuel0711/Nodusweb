import test from "node:test";
import assert from "node:assert/strict";
import { criarFinalizadorLogin } from "../src/shared/finalizar-login";

test("consulta inicial e eventos repetidos finalizam a mesma sessão uma vez", async () => {
  let aceites = 0;
  let navegacoes = 0;
  const login = criarFinalizadorLogin(async () => {
    aceites++;
    await Promise.resolve();
    navegacoes++;
  });
  await Promise.all([login.finalizar("a"), login.finalizar("a")]);
  await login.finalizar("a");
  assert.equal(aceites, 1);
  assert.equal(navegacoes, 1);
});

test("falha de aceite não navega e permite tentar novamente", async () => {
  let tentativas = 0;
  let navegacoes = 0;
  const login = criarFinalizadorLogin(async () => {
    if (++tentativas === 1) throw new Error("offline");
    navegacoes++;
  });
  await assert.rejects(login.finalizar("a"), /offline/);
  await login.finalizar("a");
  assert.equal(tentativas, 2);
  assert.equal(navegacoes, 1);
});

test("desmontagem durante aceite impede redirecionamento posterior", async () => {
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  let navegacoes = 0;
  const login = criarFinalizadorLogin(async (_, vigente) => {
    await espera;
    if (vigente()) navegacoes++;
  });
  const tarefa = login.finalizar("a");
  await Promise.resolve();
  login.cancelar();
  liberar();
  await tarefa;
  await login.finalizar("a");
  assert.equal(navegacoes, 0);
});

test("troca A-B-A não reativa conclusão antiga de A", async () => {
  const verificacoes: Array<() => boolean> = [];
  const login = criarFinalizadorLogin(async (_, vigente) => {
    verificacoes.push(vigente);
  });
  await login.finalizar("a");
  await login.finalizar("b");
  await login.finalizar("a");
  assert.deepEqual(
    verificacoes.map((vigente) => vigente()),
    [false, false, true],
  );
});

test("logout invalida conclusão pendente e permite um novo login", async () => {
  const verificacoes: Array<() => boolean> = [];
  const login = criarFinalizadorLogin(async (_, vigente) => {
    verificacoes.push(vigente);
  });
  await login.finalizar("a");
  login.invalidar();
  assert.equal(verificacoes[0]!(), false);
  await login.finalizar("a");
  assert.equal(verificacoes[1]!(), true);
});
