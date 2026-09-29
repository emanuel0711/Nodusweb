import assert from "node:assert/strict";
import test from "node:test";
import { ehRecuperacaoDeSenha, erroCallbackAuth } from "../src/shared/callback-auth";
test("reconhece os dois formatos reais de recuperação", () => {
  assert.equal(ehRecuperacaoDeSenha("?reset=1", ""), true);
  assert.equal(ehRecuperacaoDeSenha("", "#access_token=x&type=recovery"), true);
});
test("callback OAuth e parâmetros parecidos não ativam recuperação", () => {
  for (const [search, hash] of [
    ["", "#access_token=x&type=signup"],
    ["?reset=10", ""],
    ["?other_reset=1", ""],
    ["", "#type=recovery_other"],
  ]) {
    assert.equal(ehRecuperacaoDeSenha(search!, hash!), false);
  }
});

test("callback distingue link expirado e cancelamento sem refletir texto externo", () => {
  assert.match(erroCallbackAuth("", "#error=access_denied&error_code=otp_expired")!, /expirou/);
  assert.match(erroCallbackAuth("?error=access_denied", "")!, /cancelada/);
  assert.equal(erroCallbackAuth("", "#type=recovery"), null);
  assert.ok(!erroCallbackAuth("?error=invalid&error_description=SEGREDO", "")!.includes("SEGREDO"));
});
