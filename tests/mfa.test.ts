/** Regras da verificação em duas etapas (src/shared/mfa.ts). */
import assert from "node:assert/strict";
import test from "node:test";
import {
  iniciarAutenticador,
  mensagemErroMfa,
  nomeNovoAutenticador,
  normalizarCodigo,
  querConfigurarMfa,
  ROTA_CONFIGURAR_MFA,
  situacaoMfa,
} from "../src/shared/mfa";

type Usuario = Parameters<typeof situacaoMfa>[0];
type MfaNivel = Parameters<typeof situacaoMfa>[1];
type MfaCadastro = Parameters<typeof iniciarAutenticador>[0];

const fator = (nome: string, status: string, tipo = "totp") => ({
  id: `id-${nome}`,
  friendly_name: nome,
  factor_type: tipo,
  status,
});
const usuario = (...factors: unknown[]) => ({ factors }) as Usuario;
const nivel = (currentLevel: string | null, error: unknown = null) =>
  ({
    getAuthenticatorAssuranceLevel: async () => ({ data: error ? null : { currentLevel }, error }),
  }) as unknown as MfaNivel;

test("situação: sem autenticador confirmado, nem consulta o nível da sessão", async () => {
  const proibido = {
    getAuthenticatorAssuranceLevel: () => assert.fail("não devia consultar"),
  } as unknown as MfaNivel;
  assert.equal(await situacaoMfa({}, proibido), "dispensado");
  assert.equal(await situacaoMfa(usuario(fator("a", "unverified")), proibido), "dispensado");
});

test("situação: com autenticador, só aal2 dispensa o código e falha nunca libera", async () => {
  const conta = usuario(fator("a", "verified"));
  assert.equal(await situacaoMfa(conta, nivel("aal1")), "exigido");
  assert.equal(await situacaoMfa(conta, nivel("aal2")), "dispensado");
  assert.equal(await situacaoMfa(conta, nivel(null)), "indisponivel");
  assert.equal(await situacaoMfa(conta, nivel(null, { message: "x" })), "indisponivel");
  const tokenInvalido = {
    getAuthenticatorAssuranceLevel: async () => {
      throw new Error("Invalid JWT structure");
    },
  } as unknown as MfaNivel;
  assert.equal(await situacaoMfa(conta, tokenInvalido), "indisponivel");
});

test("código: aceita o formato com espaço dos aplicativos e só dígitos", () => {
  assert.equal(normalizarCodigo("123 456"), "123456");
  assert.equal(normalizarCodigo("12a3-4567890"), "123456");
  assert.equal(normalizarCodigo(""), "");
});

test("nome: usa o primeiro número livre", () => {
  assert.equal(nomeNovoAutenticador([]), "Autenticador 1");
  assert.equal(
    nomeNovoAutenticador([
      { friendly_name: "Autenticador 1" },
      { friendly_name: "Autenticador 3" },
    ]),
    "Autenticador 2",
  );
});

test("endereço da configuração é reconhecido pela tela de login", () => {
  assert.equal(querConfigurarMfa(new URL(ROTA_CONFIGURAR_MFA, "https://nodus.test").search), true);
  assert.equal(querConfigurarMfa("?configurar=outra"), false);
  assert.equal(querConfigurarMfa(""), false);
});

function mfaFalso(fatores: unknown[], erroAoRemover: unknown = null) {
  const removidos: string[] = [];
  const cadastros: { friendlyName?: string }[] = [];
  const mfa = {
    listFactors: async () => ({ data: { all: fatores }, error: null }),
    unenroll: async ({ factorId }: { factorId: string }) => {
      removidos.push(factorId);
      return { data: null, error: erroAoRemover };
    },
    enroll: async (pedido: { friendlyName?: string }) => {
      cadastros.push(pedido);
      return {
        data: { id: "novo", type: "totp", totp: { qr_code: "qr", secret: "s", uri: "u" } },
        error: null,
      };
    },
  } as unknown as MfaCadastro;
  return { mfa, removidos, cadastros };
}

test("cadastro: limpa tentativas abandonadas e preserva os confirmados", async () => {
  const { mfa, removidos, cadastros } = mfaFalso([
    fator("Autenticador 1", "verified"),
    fator("Autenticador 2", "unverified"),
  ]);
  assert.deepEqual(await iniciarAutenticador(mfa), { id: "novo", qrCode: "qr", segredo: "s" });
  assert.deepEqual(removidos, ["id-Autenticador 2"]);
  assert.equal(cadastros[0]?.friendlyName, "Autenticador 2");
});

test("cadastro: tentativa já removida não atrapalha; outra falha interrompe", async () => {
  const abandonado = [fator("Autenticador 1", "unverified")];
  const sumiu = mfaFalso(abandonado, { code: "mfa_factor_not_found" });
  await iniciarAutenticador(sumiu.mfa);
  assert.equal(sumiu.cadastros.length, 1);
  const falhou = mfaFalso(abandonado, { status: 500 });
  await assert.rejects(iniciarAutenticador(falhou.mfa));
  assert.equal(falhou.cadastros.length, 0);
});

test("erros: mensagens em português, sem repetir o texto do Supabase", () => {
  for (const [erro, esperado] of [
    [{ code: "mfa_verification_failed", status: 422 }, /Código incorreto ou vencido/],
    [{ code: "mfa_challenge_expired", status: 422 }, /venceu/],
    [{ code: "over_request_rate_limit", status: 429 }, /Muitas tentativas/],
    [{ status: 429 }, /Muitas tentativas/],
    [{ name: "AuthRetryableFetchError", status: 0 }, /conectar/],
    [{ status: 503 }, /conectar/],
    [new TypeError("Failed to fetch"), /conectar/],
    [{ name: "AuthSessionMissingError", status: 400 }, /sessão expirou/],
    [{ message: "internal detail" }, /^Não foi possível concluir a verificação/],
    [null, /^Não foi possível concluir a verificação/],
  ] as const)
    assert.match(mensagemErroMfa(erro), esperado);
});
