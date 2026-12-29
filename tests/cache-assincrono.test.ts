import assert from "node:assert/strict";
import test from "node:test";
import { criarCacheAssincrono } from "../src/shared/cache-assincrono";

function carga() {
  let resolver!: (valor: string) => void;
  const promessa = new Promise<string>((resolve) => {
    resolver = resolve;
  });
  return { promessa, resolver };
}

test("carga antiga não substitui cache novo após invalidar", async () => {
  const antiga = carga();
  const nova = carga();
  let chamadas = 0;
  const cache = criarCacheAssincrono(
    () => (++chamadas === 1 ? antiga.promessa : nova.promessa),
    60000,
  );
  const primeira = cache.carregar();
  cache.invalidar();
  const segunda = cache.carregar();
  nova.resolver("novo");
  await segunda;
  antiga.resolver("antigo");
  await primeira;
  assert.equal(await cache.carregar(), "novo");
  assert.equal(chamadas, 2);
});

test("finalização antiga não cancela a deduplicação da carga atual", async () => {
  const antiga = carga();
  const nova = carga();
  let chamadas = 0;
  const cache = criarCacheAssincrono(
    () => (++chamadas === 1 ? antiga.promessa : nova.promessa),
    60000,
  );
  const primeira = cache.carregar();
  cache.invalidar();
  const segunda = cache.carregar();
  antiga.resolver("antigo");
  await primeira;
  assert.equal(cache.carregar(), segunda);
  nova.resolver("novo");
  await segunda;
  assert.equal(chamadas, 2);
});

test("falha permite tentar novamente e cache expirado recarrega", async () => {
  let chamadas = 0;
  const cache = criarCacheAssincrono(async () => {
    if (++chamadas === 1) throw new Error("falha");
    return chamadas;
  }, 0);
  await assert.rejects(cache.carregar(), /falha/);
  assert.equal(await cache.carregar(), 2);
  assert.equal(await cache.carregar(), 3);
});

test("quem busca recebe a cópia anterior; invalidar a mantém e limpar descarta", async () => {
  const anteriores: Array<string | null> = [];
  const cache = criarCacheAssincrono<string>(async (anterior) => {
    anteriores.push(anterior);
    return anterior ?? "cópia";
  }, 60000);
  await cache.carregar();
  await cache.carregar();
  cache.invalidar();
  await cache.carregar();
  cache.limpar();
  await cache.carregar();
  assert.deepEqual(anteriores, [null, "cópia", null]);
});

test("falha depois de invalidar mantém a cópia anterior só para comparar", async () => {
  const anteriores: Array<string | null> = [];
  const cache = criarCacheAssincrono<string>(async (anterior) => {
    anteriores.push(anterior);
    if (anteriores.length === 2) throw new Error("falha");
    return `carga ${anteriores.length}`;
  }, 60000);
  await cache.carregar();
  cache.invalidar();
  await assert.rejects(cache.carregar(), /falha/);
  assert.equal(await cache.carregar(), "carga 3");
  assert.deepEqual(anteriores, [null, "carga 1", "carga 1"]);
});
