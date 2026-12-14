/**
 * Testes de segurança: regras de senha (`src/shared/senha.ts`, PR #5).
 *
 * Tentativas de contornar a política de senha pelo formulário: tamanho no
 * limite, tipos inesperados, payloads no e-mail, strings enormes (DoS) e
 * mensagens do Supabase Auth sobre senha vazada/fraca.
 *
 * A validação do navegador é só a primeira barreira: quem chama a API do
 * Supabase Auth direto não passa por ela. O mínimo de 12 caracteres precisa
 * estar ligado também no painel do Supabase (Authentication → Email). Ver
 * docs/seguranca/ACESSO-RESTRITO.md.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  TAMANHO_MAXIMO_SENHA,
  TAMANHO_MINIMO_SENHA,
  bytesSenha,
  credenciaisCadastroSchema,
  credenciaisLoginSchema,
  mensagemErroSenha,
  novaSenhaSchema,
} from "../src/shared/senha";

test("senha: cadastro recusa senha curta, vazia ou de tipo inesperado", () => {
  const cadastro = credenciaisCadastroSchema;
  const minimo = TAMANHO_MINIMO_SENHA;
  // Igual ao mínimo do painel do Supabase (14/12/2026).
  assert.equal(minimo, 12);
  for (const password of [
    "",
    "1234567",
    "12345678901",
    "x".repeat(minimo - 1),
    null,
    undefined,
    12345678,
    ["12345678"],
    { toString: () => "12345678" },
  ]) {
    assert.equal(
      cadastro.safeParse({ email: "a@b.com", password }).success,
      false,
      String(password),
    );
  }
  assert.equal(
    cadastro.safeParse({ email: "a@b.com", password: "x".repeat(minimo) }).success,
    true,
  );
});

test("senha: redefinição usa o mesmo mínimo do cadastro", () => {
  const minimo = TAMANHO_MINIMO_SENHA;
  assert.equal(novaSenhaSchema.safeParse("x".repeat(minimo - 1)).success, false);
  assert.equal(novaSenhaSchema.safeParse("x".repeat(minimo)).success, true);
});

test("senha: login aceita senha antiga curta, mas não vazia nem gigante", () => {
  const login = credenciaisLoginSchema;
  const maximo = TAMANHO_MAXIMO_SENHA;
  assert.equal(login.safeParse({ email: "a@b.com", password: "123456" }).success, true);
  assert.equal(login.safeParse({ email: "a@b.com", password: "" }).success, false);
  assert.equal(
    login.safeParse({ email: "a@b.com", password: "x".repeat(maximo + 1) }).success,
    false,
  );
  assert.equal(login.safeParse({ email: "a@b.com", password: "x".repeat(100_000) }).success, false);
});

test("senha: e-mail com payload de injeção é recusado antes de chegar ao Auth", () => {
  const login = credenciaisLoginSchema;
  const cadastro = credenciaisCadastroSchema;
  for (const email of [
    "a@b.com\r\nBcc: vitima@exemplo.com",
    "a@b.com\nX-Header: x",
    "' OR '1'='1",
    "<script>alert(1)</script>@exemplo.com",
    "a@b",
    "@exemplo.com",
    `${"a".repeat(250)}@exemplo.com`,
  ]) {
    for (const schema of [login, cadastro]) {
      assert.equal(schema.safeParse({ email, password: "senhaForte#2026" }).success, false, email);
    }
  }
});

test("senha: mensagens de senha vazada/fraca são fixas, sem refletir texto externo", () => {
  const vazada = mensagemErroSenha(
    "Password has been found in a data breach <img src=x onerror=alert(1)>",
  );
  assert.ok(vazada);
  assert.doesNotMatch(vazada, /<|onerror/);
  const fraca = mensagemErroSenha("Password is known to be weak and easy to guess");
  assert.ok(fraca);
  assert.notEqual(fraca, vazada);
  assert.equal(mensagemErroSenha("<script>alert(1)</script>"), null);
});

test("senha: tradução de mensagens é rápida no tamanho real das respostas do Auth", () => {
  // As mensagens vêm do Supabase Auth (não do usuário) e têm menos de 200
  // caracteres. O regex atual é quadrático (`.*` com alternativas): ~0,3 s com
  // 50 mil caracteres. Aceitável hoje; ver todo abaixo.
  const inicio = performance.now();
  mensagemErroSenha("password " + "a".repeat(5_000) + " x");
  mensagemErroSenha("weak ".repeat(1_000));
  assert.ok(performance.now() - inicio < 200);
});

test.todo("senha: mensagemErroSenha deveria usar o código `weak_password` do Auth em vez de regex");

test("senha: limite de 72 conta bytes UTF-8, como o bcrypt do Supabase", () => {
  // 36 "á" = 36 caracteres, mas 72 bytes: no limite exato.
  assert.equal(bytesSenha("á".repeat(36)), 72);
  assert.equal(novaSenhaSchema.safeParse("á".repeat(36)).success, true);
  // 37 "á" = 74 bytes: o Auth recusaria, então a tela recusa antes.
  assert.equal(novaSenhaSchema.safeParse("á".repeat(37)).success, false);
  // 20 emojis = 20 "caracteres" visíveis, 80 bytes.
  assert.equal(novaSenhaSchema.safeParse("🔒".repeat(20)).success, false);
  assert.equal(
    credenciaisLoginSchema.safeParse({ email: "a@b.com", password: "🔒".repeat(20) }).success,
    false,
  );
});

test("senha: senha nova feita só de espaços ou quebras de linha é recusada", () => {
  for (const senha of [" ".repeat(8), "\t".repeat(10), "\n".repeat(12), " \u00a0".repeat(6)]) {
    assert.equal(novaSenhaSchema.safeParse(senha).success, false, JSON.stringify(senha));
  }
  // Espaços dentro de uma senha real continuam permitidos e não são removidos.
  assert.equal(novaSenhaSchema.safeParse("frase com espaços").success, true);
});
