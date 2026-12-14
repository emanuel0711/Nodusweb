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

test("cadastro e redefinição exigem ao menos 12 caracteres", () => {
  assert.equal(
    credenciaisCadastroSchema.safeParse({ email: "a@b.com", password: "12345678901" }).success,
    false,
  );
  assert.equal(
    credenciaisCadastroSchema.safeParse({ email: "a@b.com", password: "123456789012" }).success,
    true,
  );
  assert.equal(novaSenhaSchema.safeParse("12345678").success, false);
  assert.equal(novaSenhaSchema.safeParse("12345678901").success, false);
  assert.equal(novaSenhaSchema.safeParse("123456789012").success, true);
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

test("limite de 72 é medido em bytes, como no Supabase", () => {
  assert.equal(novaSenhaSchema.safeParse("a".repeat(72)).success, true);
  // 40 "é" = 40 caracteres, mas 80 bytes.
  assert.equal(novaSenhaSchema.safeParse("é".repeat(40)).success, false);
  // 18 emojis = 18 caracteres, 72 bytes: no limite.
  assert.equal(novaSenhaSchema.safeParse("🔒".repeat(18)).success, true);
  assert.equal(novaSenhaSchema.safeParse("🔒".repeat(19)).success, false);
  assert.equal(
    credenciaisLoginSchema.safeParse({ email: "a@b.com", password: "é".repeat(40) }).success,
    false,
  );
});

test("senha nova só de espaços é recusada, espaços internos são aceitos", () => {
  assert.equal(novaSenhaSchema.safeParse("        ").success, false);
  assert.equal(novaSenhaSchema.safeParse(" \t  \n   ").success, false);
  assert.equal(novaSenhaSchema.safeParse("minha senha boa").success, true);
});
