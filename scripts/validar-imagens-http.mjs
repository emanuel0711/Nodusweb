import assert from "node:assert/strict";
// Requer Vite em execução. Testa o transporte REAL, sem substituir TanStack.
// Sem token válido: comprova rejeições, não a busca autenticada nem o provedor JWT.
const base = process.argv[2] || "http://127.0.0.1:3001";
for (const name of ["busca-imagens", "busca-fabricantes", "busca-web-imagens"]) {
  const module = await (await fetch(`${base}/src/modules/imagens/${name}.functions.ts`)).text();
  const id = module.match(/createClientRpc\("([^"]+)"\)/)?.[1];
  assert.ok(id, `RPC não encontrado: ${name}`);
  // O último tem formato de JWT, mas não contém JSON.
  for (const authorization of ["", "Bearer invalid", "Bearer a.b.c"]) {
    const response = await fetch(`${base}/_serverFn/${id}`, {
      method: "POST",
      headers: {
        "x-tsr-serverFn": "true",
        "sec-fetch-site": "same-origin",
        origin: base,
        ...(authorization ? { authorization } : {}),
      },
    });
    const body = await response.text();
    assert.equal(response.status, 401);
    assert.equal(body, "Unauthorized");
    assert.equal(response.headers.get("cache-control"), "no-store");
    console.log(
      `${name}: ${authorization ? "token malformado" : "anônimo"} rejeitado; HTTP ${response.status}`,
    );
  }
}
