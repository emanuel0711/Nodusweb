/** A tela de acesso só permite entrar com e-mail e senha: sem criar conta e sem Google. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("tela de acesso não oferece criar conta nem login com Google", async () => {
  const pagina = await readFile(new URL("../src/routes/auth.tsx", import.meta.url), "utf8");
  assert.equal(pagina.includes("Criar conta"), false);
  assert.equal(pagina.includes("Continuar com Google"), false);
  assert.equal(pagina.includes("supabase.auth.signUp"), false);
  assert.equal(pagina.includes("signInWithOAuth"), false);
  assert.match(pagina, /supabase\.auth\.signInWithPassword/);
  assert.match(pagina, /Esqueci minha senha/);
});
