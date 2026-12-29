import assert from "node:assert/strict";
import test from "node:test";
import { RitmoVarejista } from "../src/modules/imagens/ritmo-varejista";

type Resultado = {
  candidatos: string[];
  falhaTransitoria: boolean;
  limite: { esperaMs: number | null } | null;
};
const ok: Resultado = { candidatos: ["a"], falhaTransitoria: false, limite: null };
const limitado = (esperaMs: number | null = null): Resultado => ({
  candidatos: [],
  falhaTransitoria: true,
  limite: { esperaMs },
});

/** Relógio que só anda quando alguém espera. */
function criarRitmo() {
  let relogio = 0;
  const pausas: number[] = [];
  const avisos: boolean[] = [];
  const ritmo = new RitmoVarejista({
    agora: () => relogio,
    esperar: async (ms) => {
      pausas.push(ms);
      relogio += ms;
    },
    aoMudarEspera: (esperando) => avisos.push(esperando),
  });
  return { ritmo, pausas, avisos };
}

/** Tarefa que devolve os resultados na ordem. */
function sequencia(...resultados: Resultado[]) {
  let chamadas = 0;
  const tarefa = async () => resultados[chamadas++]!;
  return { tarefa, chamadas: () => chamadas };
}

function adiar<T>() {
  let resolver!: (valor: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}
const proximaVolta = () => new Promise((resolver) => setImmediate(resolver));

test("sem limite não há pausa e as buscas correm juntas", async () => {
  const { ritmo, pausas } = criarRitmo();
  const travas = [1, 2, 3, 4].map(() => adiar<Resultado>());
  let iniciadas = 0;
  const buscas = travas.map((trava) =>
    ritmo.executar(() => {
      iniciadas += 1;
      return trava.promessa;
    }),
  );
  await proximaVolta();
  assert.equal(iniciadas, 4);
  for (const trava of travas) trava.resolver(ok);
  await Promise.all(buscas);
  assert.deepEqual(pausas, []);
});

test("limite pausa pelo prazo do site e repete o mesmo produto uma vez", async () => {
  const { ritmo, pausas, avisos } = criarRitmo();
  const { tarefa, chamadas } = sequencia(limitado(30_000), ok);
  assert.equal(await ritmo.executar(tarefa), ok);
  assert.equal(chamadas(), 2);
  assert.deepEqual(pausas, [30_000]);
  assert.deepEqual(avisos, [true, false]);
});

test("com candidatos achados não repete, mas o próximo produto espera", async () => {
  const { ritmo, pausas } = criarRitmo();
  const { tarefa, chamadas } = sequencia({ candidatos: ["a"], limite: { esperaMs: null } });
  await ritmo.executar(tarefa);
  assert.equal(chamadas(), 1);
  assert.deepEqual(pausas, []);
  await ritmo.executar(async () => ok);
  assert.deepEqual(pausas, [5_000]);
});

test("limites seguidos: pausas de 5, 10 e 20 s e encerra no quarto", async () => {
  const { ritmo, pausas } = criarRitmo();
  await ritmo.executar(async () => limitado());
  assert.equal(ritmo.esgotado, false);
  await ritmo.executar(async () => limitado());
  assert.deepEqual(pausas, [5_000, 10_000, 20_000]);
  assert.equal(ritmo.esgotado, true);
  const { tarefa, chamadas } = sequencia(ok);
  assert.equal(await ritmo.executar(tarefa), null);
  assert.equal(chamadas(), 0);
});

test("prazo acima de 60 s encerra o varejista sem esperar", async () => {
  const { ritmo, pausas } = criarRitmo();
  assert.deepEqual(await ritmo.executar(async () => limitado(61_000)), limitado(61_000));
  assert.equal(ritmo.esgotado, true);
  assert.deepEqual(pausas, []);
});

test("um sucesso depois da pausa zera a contagem", async () => {
  const { ritmo, pausas } = criarRitmo();
  for (let vez = 0; vez < 5; vez += 1) await ritmo.executar(sequencia(limitado(), ok).tarefa);
  assert.equal(ritmo.esgotado, false);
  assert.deepEqual(pausas, [5_000, 5_000, 5_000, 5_000, 5_000]);
});

test("quatro buscas em andamento limitadas juntas contam como um limite só", async () => {
  const { ritmo } = criarRitmo();
  const travas = [1, 2, 3, 4].map(() => adiar<Resultado>());
  const buscas = travas.map((trava) => {
    let primeira = true;
    return ritmo.executar(() => {
      if (!primeira) return Promise.resolve(ok);
      primeira = false;
      return trava.promessa;
    });
  });
  await proximaVolta();
  for (const trava of travas) trava.resolver(limitado());
  assert.deepEqual(await Promise.all(buscas), [ok, ok, ok, ok]);
  assert.equal(ritmo.esgotado, false);
});

test("depois do limite passa um por vez até três sucessos seguidos", async () => {
  const { ritmo } = criarRitmo();
  await ritmo.executar(async () => ({ candidatos: ["a"], limite: { esperaMs: null } }));
  let ativas = 0;
  const picos: number[] = [];
  const travas = Array.from({ length: 6 }, () => adiar<Resultado>());
  const buscas = travas.map((trava) =>
    ritmo.executar(async () => {
      picos.push((ativas += 1));
      const resultado = await trava.promessa;
      ativas -= 1;
      return resultado;
    }),
  );
  await proximaVolta();
  for (const trava of travas) {
    trava.resolver(ok);
    await proximaVolta();
  }
  await Promise.all(buscas);
  assert.deepEqual(picos.slice(0, 3), [1, 1, 1]);
  assert.ok(Math.max(...picos.slice(3)) > 1, picos.join(","));
});

test("cancelar durante a pausa interrompe a espera", async () => {
  const ritmo = new RitmoVarejista();
  await ritmo.executar(async () => ({ candidatos: ["a"], limite: { esperaMs: 50_000 } }));
  const controller = new AbortController();
  const { tarefa, chamadas } = sequencia(ok);
  const espera = ritmo.executar(tarefa, controller.signal);
  await proximaVolta();
  controller.abort();
  await assert.rejects(espera, { name: "AbortError" });
  assert.equal(chamadas(), 0);
});

test("erro na etapa libera a vaga para o próximo", async () => {
  const { ritmo } = criarRitmo();
  await ritmo.executar(async () => ({ candidatos: ["a"], limite: { esperaMs: null } }));
  await assert.rejects(
    ritmo.executar(async () => {
      throw new Error("falhou");
    }),
  );
  assert.equal(await ritmo.executar(async () => ok), ok);
});

test("falha temporária sem limite não conta como sinal de que o site voltou", async () => {
  const { ritmo, pausas } = criarRitmo();
  const falha: Resultado = { candidatos: [], falhaTransitoria: true, limite: null };
  await ritmo.executar(sequencia(limitado(), falha).tarefa);
  await ritmo.executar(sequencia(limitado(), falha).tarefa);
  // A segunda pausa continua crescendo: o erro no meio não zerou a contagem.
  assert.deepEqual(pausas, [5_000, 10_000]);
});
