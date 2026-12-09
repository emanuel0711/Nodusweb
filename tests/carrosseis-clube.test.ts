/**
 * Carrosséis personalizados do Clube: validação do formulário do modal,
 * lista mesclada com os carrosséis fixos, gravação no Supabase (tabela
 * club_carousels, sob o RLS da conta única) e cópia no navegador enquanto a
 * migração não estiver aplicada.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  CARROSSEIS_PADRAO,
  carregarCarrosseis,
  mesclarCarrosseis,
  rotuloCarrossel,
  salvarCarrossel,
  tabelaCarrosseisAusente,
  validarNovoCarrossel,
  type Carrossel,
  type FonteCarrosseis,
} from "../src/modules/ofertas/carrosseis.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

class Memoria {
  dados = new Map<string, string>();
  getItem(chave: string) {
    return this.dados.get(chave) ?? null;
  }
  setItem(chave: string, valor: string) {
    this.dados.set(chave, valor);
  }
  removeItem(chave: string) {
    this.dados.delete(chave);
  }
}

function fonteFalsa(inicial: Carrossel[] = [], erro: { code?: string } | null = null) {
  const linhas = inicial.map((c) => ({ code: c.codigo, name: c.nome }));
  const inseridos: { code: string; name: string }[] = [];
  const fonte: FonteCarrosseis = {
    async listar() {
      return erro ? { dados: null, erro } : { dados: [...linhas], erro: null };
    },
    async inserir(itens) {
      if (erro) return { erro };
      for (const item of itens) {
        if (linhas.some((l) => l.code === item.code)) return { erro: { code: "23505" } };
        linhas.push(item);
        inseridos.push(item);
      }
      return { erro: null };
    },
  };
  return { fonte, linhas, inseridos };
}

test("carrosséis: os fixos continuam com os mesmos rótulos", () => {
  assert.deepEqual(CARROSSEIS_PADRAO.map(rotuloCarrossel), [
    "6431 - Promoções",
    "6432 - Pra Você",
    "13533 - Hortifruti",
    "14036 - TERÇA DAS BEBIDAS",
    "13715 - SUPER SABADO",
    "6433 - Especial",
    "6434 - Cashback",
  ]);
});

test("carrosséis: valida, apara espaços e normaliza o código", () => {
  const ok = validarNovoCarrossel({ codigo: " 0015001 ", nome: "  Natal   2026 " }, []);
  assert.deepEqual(ok, { ok: true, carrossel: { codigo: "15001", nome: "Natal 2026" } });
  const vazio = validarNovoCarrossel({ codigo: " ", nome: "" }, []);
  assert.equal(vazio.ok, false);
  if (!vazio.ok) {
    assert.match(vazio.erros.codigo ?? "", /Informe o código/);
    assert.match(vazio.erros.nome ?? "", /Informe o nome/);
  }
  for (const codigo of ["12a", "-5", "1.5", "0", "1234567890"]) {
    const r = validarNovoCarrossel({ codigo, nome: "Teste" }, []);
    assert.equal(r.ok, false, codigo);
    if (!r.ok) assert.match(r.erros.codigo ?? "", /só números/, codigo);
  }
  const longo = validarNovoCarrossel({ codigo: "1", nome: "x".repeat(61) }, []);
  assert.equal(longo.ok, false);
  const curto = validarNovoCarrossel({ codigo: "1", nome: "x" }, []);
  assert.equal(curto.ok, false);
});

test("carrosséis: recusa código ou nome repetido (sem acento e sem caixa)", () => {
  const existentes = [...CARROSSEIS_PADRAO];
  const codigo = validarNovoCarrossel({ codigo: "06431", nome: "Outro" }, existentes);
  assert.equal(codigo.ok, false);
  if (!codigo.ok) assert.match(codigo.erros.codigo ?? "", /6431 - Promoções/);
  const nome = validarNovoCarrossel({ codigo: "999", nome: "terca das bebidas" }, existentes);
  assert.equal(nome.ok, false);
  if (!nome.ok) assert.match(nome.erros.nome ?? "", /14036 - TERÇA DAS BEBIDAS/);
});

test("carrosséis: mescla fixos e personalizados sem duplicar códigos", () => {
  const lista = mesclarCarrosseis(
    [
      { codigo: "6431", nome: "Duplicado" },
      { codigo: "20000", nome: "Natal" },
    ],
    [{ codigo: "15000", nome: "Ano Novo" }],
  );
  assert.deepEqual(lista.map(rotuloCarrossel), [
    ...CARROSSEIS_PADRAO.map(rotuloCarrossel),
    "15000 - Ano Novo",
    "20000 - Natal",
  ]);
  assert.equal(lista.find((c) => c.codigo === "20000")?.personalizado, true);
});

test("carrosséis: salva no servidor e aparece ao recarregar", async () => {
  const { fonte, linhas } = fonteFalsa();
  const local = new Memoria();
  const r = await salvarCarrossel(fonte, local, { codigo: "20000", nome: "Natal" });
  assert.deepEqual(r, { status: "servidor" });
  assert.deepEqual(linhas, [{ code: "20000", name: "Natal" }]);
  const recarregado = await carregarCarrosseis(fonte, local);
  assert.equal(recarregado.origem, "servidor");
  assert.ok(recarregado.carrosseis.some((c) => rotuloCarrossel(c) === "20000 - Natal"));
});

test("carrosséis: código já gravado em outro computador vira erro claro", async () => {
  const { fonte } = fonteFalsa([{ codigo: "20000", nome: "Natal" }]);
  const r = await salvarCarrossel(fonte, new Memoria(), { codigo: "20000", nome: "Outro" });
  assert.equal(r.status, "duplicado");
});

test("carrosséis: sem a tabela no banco, guarda no navegador e envia depois", async () => {
  assert.equal(tabelaCarrosseisAusente({ code: "PGRST205" }), true);
  assert.equal(tabelaCarrosseisAusente({ code: "42P01" }), true);
  assert.equal(tabelaCarrosseisAusente({ code: "42501" }), false);
  const local = new Memoria();
  const semTabela = fonteFalsa([], { code: "PGRST205" });
  const r = await salvarCarrossel(semTabela.fonte, local, { codigo: "20000", nome: "Natal" });
  assert.deepEqual(r, { status: "local" });
  const offline = await carregarCarrosseis(semTabela.fonte, local);
  assert.equal(offline.origem, "local");
  assert.ok(offline.carrosseis.some((c) => c.codigo === "20000"));
  // Migração aplicada: a próxima carga envia o carrossel pendente e limpa a cópia.
  const comTabela = fonteFalsa();
  const online = await carregarCarrosseis(comTabela.fonte, local);
  assert.equal(online.origem, "servidor");
  assert.deepEqual(comTabela.inseridos, [{ code: "20000", name: "Natal" }]);
  assert.ok(online.carrosseis.some((c) => c.codigo === "20000"));
  assert.equal(local.dados.size, 0);
});

test("carrosséis: erro de permissão não é escondido como cópia local", async () => {
  const proibido = fonteFalsa([], { code: "42501" });
  const r = await salvarCarrossel(proibido.fonte, new Memoria(), { codigo: "1", nome: "Xy" });
  assert.equal(r.status, "erro");
});

test("banco: club_carousels tem RLS do próprio usuário e a política da conta única", async () => {
  const sql = (await ler("supabase/migrations/20261209200000_club_carousels.sql"))
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  assert.match(sql, /create table if not exists public\.club_carousels/);
  assert.match(sql, /unique \(user_id, code\)/);
  assert.match(sql, /check \(code ~ '\^\[1-9\]\[0-9\]\{0,8\}\$'\)/);
  assert.match(sql, /alter table public\.club_carousels enable row level security/);
  assert.match(sql, /using \(\(select auth\.uid\(\)\) = user_id\)/);
  assert.match(sql, /with check \(\(select auth\.uid\(\)\) = user_id\)/);
  // A migração da conta única só cobriu as tabelas que existiam: esta precisa
  // da própria política restritiva.
  assert.match(
    sql,
    /create policy "somente conta autorizada" on public\.club_carousels as restrictive for all to authenticated using \(\(select public\.nodus_usuario_autorizado\(\)\)\) with check \(\(select public\.nodus_usuario_autorizado\(\)\)\)/,
  );
  assert.doesNotMatch(sql, /to anon|to public/);
});

test("modal do Clube: botão Adicionar carrossel com formulário inline", async () => {
  const tela = await ler("src/routes/_authenticated/ofertas.tsx");
  assert.match(tela, /Adicionar carrossel/);
  assert.match(tela, /validarNovoCarrossel|adicionarCarrossel/);
  assert.doesNotMatch(tela, /CARROSSEIS\.map/);
});
