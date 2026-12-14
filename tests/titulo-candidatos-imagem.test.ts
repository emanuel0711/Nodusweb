import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  linhaCandidato,
  TAMANHO_MAXIMO_TITULO,
  tituloCandidato,
} from "../src/modules/imagens/candidato-persistido";

test("título do candidato: compacta espaços, vazio vira null e corta em 300", () => {
  assert.equal(
    tituloCandidato("  Molho  de Tomate\nOderich 300g "),
    "Molho de Tomate Oderich 300g",
  );
  assert.equal(tituloCandidato(""), null);
  assert.equal(tituloCandidato("   "), null);
  assert.equal(tituloCandidato(undefined), null);
  assert.equal(TAMANHO_MAXIMO_TITULO, 300);
  assert.equal(tituloCandidato("a".repeat(500))?.length, 300);
  // Não corta um caractere acentuado/emoji no meio.
  const longo = "é".repeat(299) + "😀😀";
  assert.equal(Array.from(tituloCandidato(longo) ?? "").length, 300);
});

test("linha persistida leva o título e mantém os demais campos", () => {
  const linha = linhaCandidato(
    { id: "p1", user_id: "u1" },
    {
      url: "https://zaffari.vteximg.com.br/a.jpg",
      titulo: "Torrada Multigrãos Bauducco 142g",
      source: "zaffari",
      score: 72,
      scoreDetails: [{ rotulo: "Fonte · zaffari", pontos: 13 }],
      width: 1000,
      height: 1000,
      backgroundScore: 0.9,
    },
  );
  assert.deepEqual(linha, {
    user_id: "u1",
    product_id: "p1",
    url: "https://zaffari.vteximg.com.br/a.jpg",
    title: "Torrada Multigrãos Bauducco 142g",
    source: "zaffari",
    score: 72,
    score_details: [{ rotulo: "Fonte · zaffari", pontos: 13 }],
    width: 1000,
    height: 1000,
    background_score: 0.9,
    status: "pending",
  });
});

test("migração: coluna opcional com limite de 300, sem mexer em RLS ou permissões", async () => {
  const sql = await readFile(
    new URL("../supabase/migrations/20261215120000_titulo_candidatos_imagem.sql", import.meta.url),
    "utf8",
  );
  const codigo = sql.replace(/--.*$/gm, "");
  assert.match(codigo, /add column if not exists title text;/);
  assert.match(codigo, /char_length\(title\) <= 300/);
  assert.doesNotMatch(codigo, /\bnot null\b/i);
  assert.doesNotMatch(codigo, /policy|row level security|grant|revoke/i);
});
