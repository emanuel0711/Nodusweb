import assert from "node:assert/strict";
import test from "node:test";
import {
  credenciaisCadastroSchema,
  credenciaisLoginSchema,
  mensagemErroSenha,
  novaSenhaSchema,
} from "../src/shared/senha";

test("login aceita senhas antigas de 6 caracteres", () => {
  assert.equal(
    credenciaisLoginSchema.safeParse({ email: "a@b.com", password: "123456" }).success,
    true,
  );
  assert.equal(credenciaisLoginSchema.safeParse({ email: "a@b.com", password: "" }).success, false);
});

test("cadastro e redefinição exigem ao menos 8 caracteres", () => {
  assert.equal(
    credenciaisCadastroSchema.safeParse({ email: "a@b.com", password: "1234567" }).success,
    false,
  );
  assert.equal(
    credenciaisCadastroSchema.safeParse({ email: "a@b.com", password: "12345678" }).success,
    true,
  );
  assert.equal(novaSenhaSchema.safeParse("1234567").success, false);
  assert.equal(novaSenhaSchema.safeParse("x".repeat(73)).success, false);
});

test("traduz recusas de senha vazada ou fraca do Supabase", () => {
  assert.match(
    mensagemErroSenha(
      "Password is known to be weak and easy to guess, please choose a different one.",
    )!,
    /mais forte/,
  );
  assert.match(
    mensagemErroSenha("Password has been found in a data breach (pwned)")!,
    /vazamentos/,
  );
  assert.equal(mensagemErroSenha("Invalid login credentials"), null);
});
