/**
 * Testes de segurança: regras de senha (`src/shared/senha.ts`, PR #5).
 *
 * Tentativas de contornar a política de senha pelo formulário: tamanho no
 * limite, tipos inesperados, payloads no e-mail, strings enormes (DoS) e
 * mensagens do Supabase Auth sobre senha vazada/fraca.
 *
 * A validação do navegador é só a primeira barreira: quem chama a API do
 * Supabase Auth direto não passa por ela. O mínimo de 8 caracteres e a
 * proteção contra senhas vazadas precisam estar ligados também no painel do
 * Supabase (Authentication → Policies). Ver docs/seguranca/AUDITORIA-SEGURANCA.md.
 *
 * Enquanto o PR #5 não estiver na main, o módulo não existe e os testes são
 * pulados com aviso, sem falhar a suíte.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

const existe = existsSync(join(import.meta.dirname, "../src/shared/senha.ts"));
const pular = existe ? false : "src/shared/senha.ts ainda não está na main (PR #5)";

type ModuloSenha = {
  TAMANHO_MINIMO_SENHA: number;
  TAMANHO_MAXIMO_SENHA: number;
  novaSenhaSchema: { safeParse: (v: unknown) => { success: boolean } };
  credenciaisLoginSchema: { safeParse: (v: unknown) => { success: boolean } };
  credenciaisCadastroSchema: { safeParse: (v: unknown) => { success: boolean } };
  mensagemErroSenha: (mensagem: string) => string | null;
};
// Caminho montado em tempo de execução para o typecheck não exigir o módulo.
const caminho = "../src/shared/" + "senha";
const senha = existe ? ((await import(caminho)) as ModuloSenha) : null;

test("senha: cadastro recusa senha curta, vazia ou de tipo inesperado", { skip: pular }, () => {
  const { credenciaisCadastroSchema: cadastro, TAMANHO_MINIMO_SENHA: minimo } = senha!;
  assert.ok(minimo >= 8);
  for (const password of [
    "",
    "1234567",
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

test("senha: redefinição usa o mesmo mínimo do cadastro", { skip: pular }, () => {
  const { novaSenhaSchema, TAMANHO_MINIMO_SENHA: minimo } = senha!;
  assert.equal(novaSenhaSchema.safeParse("x".repeat(minimo - 1)).success, false);
  assert.equal(novaSenhaSchema.safeParse("x".repeat(minimo)).success, true);
});

test("senha: login aceita senha antiga curta, mas não vazia nem gigante", { skip: pular }, () => {
  const { credenciaisLoginSchema: login, TAMANHO_MAXIMO_SENHA: maximo } = senha!;
  assert.equal(login.safeParse({ email: "a@b.com", password: "123456" }).success, true);
  assert.equal(login.safeParse({ email: "a@b.com", password: "" }).success, false);
  assert.equal(
    login.safeParse({ email: "a@b.com", password: "x".repeat(maximo + 1) }).success,
    false,
  );
  assert.equal(login.safeParse({ email: "a@b.com", password: "x".repeat(100_000) }).success, false);
});

test(
  "senha: e-mail com payload de injeção é recusado antes de chegar ao Auth",
  { skip: pular },
  () => {
    const { credenciaisLoginSchema: login, credenciaisCadastroSchema: cadastro } = senha!;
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
        assert.equal(
          schema.safeParse({ email, password: "senhaForte#2026" }).success,
          false,
          email,
        );
      }
    }
  },
);

test(
  "senha: mensagens de senha vazada/fraca são fixas, sem refletir texto externo",
  { skip: pular },
  () => {
    const { mensagemErroSenha } = senha!;
    const vazada = mensagemErroSenha(
      "Password has been found in a data breach <img src=x onerror=alert(1)>",
    );
    assert.ok(vazada);
    assert.doesNotMatch(vazada, /<|onerror/);
    const fraca = mensagemErroSenha("Password is known to be weak and easy to guess");
    assert.ok(fraca);
    assert.notEqual(fraca, vazada);
    assert.equal(mensagemErroSenha("<script>alert(1)</script>"), null);
  },
);

test(
  "senha: tradução de mensagens é rápida no tamanho real das respostas do Auth",
  { skip: pular },
  () => {
    // As mensagens vêm do Supabase Auth (não do usuário) e têm menos de 200
    // caracteres. O regex atual é quadrático (`.*` com alternativas): ~0,3 s com
    // 50 mil caracteres. Aceitável hoje; ver todo abaixo.
    const { mensagemErroSenha } = senha!;
    const inicio = performance.now();
    mensagemErroSenha("password " + "a".repeat(5_000) + " x");
    mensagemErroSenha("weak ".repeat(1_000));
    assert.ok(performance.now() - inicio < 200);
  },
);

test.todo("senha: mensagemErroSenha deveria usar o código `weak_password` do Auth em vez de regex");

test.todo(
  "senha: limite de 72 deveria contar bytes UTF-8 (bcrypt), não caracteres — achado do PR #5",
);
