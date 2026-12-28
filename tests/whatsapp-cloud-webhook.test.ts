/**
 * Webhook da WhatsApp Cloud API (supabase/functions/whatsapp-cloud-webhook).
 *
 * O handler recebe fetch, Storage e banco por injeção; aqui tudo é falso e em
 * memória. A migração do pipeline é conferida por leitura do SQL, como em
 * seguranca-rls.test.ts (não há Postgres no CI).
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  TAMANHO_MAXIMO_ARQUIVO,
  assinaturaValida,
  caminhoNoBucket,
  extensaoPlanilha,
  extrairDocumentos,
  lerConfig,
  nomeSeguro,
  tratarRequisicao,
  type Config,
  type Dependencias,
  type LinhaPipeline,
} from "../supabase/functions/whatsapp-cloud-webhook/handler.ts";

const USUARIO = "11111111-2222-4333-8444-555555555555";
const SEGREDO = "segredo-do-app";
const REMETENTE = "5511999998888";

const config: Config = {
  verifyToken: "token-de-verificacao",
  appSecret: SEGREDO,
  cloudToken: "token-cloud",
  pipelineUserId: USUARIO,
  remetentesPermitidos: new Set([REMETENTE]),
  phoneNumberId: "123456789",
  versaoGraph: "v24.0",
};

function evento(mensagens: unknown[], extra: Record<string, unknown> = {}) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "551130000000", phone_number_id: "123456789" },
              contacts: [{ wa_id: REMETENTE, profile: { name: "Comprador" } }],
              messages: mensagens,
              ...extra,
            },
          },
        ],
      },
    ],
  };
}

function documento(id: string, filename: string, from = REMETENTE) {
  return {
    from,
    id,
    timestamp: "1765400000",
    type: "document",
    document: { id: `media${id.replace(/\W/g, "")}`, filename, mime_type: "x" },
  };
}

function requisicaoAssinada(corpo: unknown, segredo = SEGREDO) {
  const texto = JSON.stringify(corpo);
  const assinatura = createHmac("sha256", segredo).update(texto).digest("hex");
  return new Request("https://exemplo.supabase.co/functions/v1/whatsapp-cloud-webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${assinatura}` },
    body: texto,
  });
}

interface Falso {
  deps: Dependencias;
  arquivos: Map<string, { conteudo: Uint8Array; tipo: string }>;
  linhas: LinhaPipeline[];
  chamadas: { url: string; auth: string | null }[];
}

function falso(
  opcoes: {
    tamanho?: number;
    urlMidia?: string;
    statusGraph?: number;
    falharInsercao?: boolean;
  } = {},
): Falso {
  const arquivos = new Map<string, { conteudo: Uint8Array; tipo: string }>();
  const linhas: LinhaPipeline[] = [];
  const chamadas: { url: string; auth: string | null }[] = [];
  let falharInsercao = opcoes.falharInsercao ?? false;
  const deps: Dependencias = {
    fetch: (async (entrada: string | URL | Request, init?: RequestInit) => {
      const url = String(entrada);
      chamadas.push({ url, auth: new Headers(init?.headers).get("authorization") });
      if (url.startsWith("https://graph.facebook.com/")) {
        if (opcoes.statusGraph) return new Response("{}", { status: opcoes.statusGraph });
        const id = new URL(url).pathname.split("/").pop();
        return Response.json({
          url:
            opcoes.urlMidia ??
            `https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=${id}`,
          mime_type: "application/octet-stream",
          file_size: opcoes.tamanho ?? 4,
          id,
        });
      }
      return new Response(new Uint8Array(opcoes.tamanho ?? 4).fill(65));
    }) as typeof fetch,
    async enviarArquivo(caminho, conteudo, tipo) {
      if (arquivos.has(caminho)) return { ok: false, duplicado: true, erro: "already exists" };
      arquivos.set(caminho, { conteudo, tipo });
      return { ok: true };
    },
    async jaRegistrada(userId, waMessageId) {
      return linhas.some((l) => l.user_id === userId && l.wa_message_id === waMessageId);
    },
    async inserirLinha(linha) {
      if (falharInsercao) {
        falharInsercao = false;
        return { ok: false, duplicado: false, erro: "timeout" };
      }
      if (linhas.some((l) => l.wa_message_id === linha.wa_message_id))
        return { ok: false, duplicado: true, erro: "23505" };
      linhas.push(linha);
      return { ok: true };
    },
    agora: () => new Date("2026-12-10T12:00:00Z"),
  };
  return { deps, arquivos, linhas, chamadas };
}

test("GET: responde o hub.challenge só com o verify token certo", async () => {
  const { deps } = falso();
  const base = "https://x.supabase.co/functions/v1/whatsapp-cloud-webhook";
  const ok = await tratarRequisicao(
    new Request(
      `${base}?hub.mode=subscribe&hub.verify_token=token-de-verificacao&hub.challenge=42`,
    ),
    config,
    deps,
  );
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "42");
  for (const consulta of [
    "hub.mode=subscribe&hub.verify_token=errado&hub.challenge=42",
    "hub.mode=unsubscribe&hub.verify_token=token-de-verificacao&hub.challenge=42",
    "hub.mode=subscribe&hub.challenge=42",
  ]) {
    const r = await tratarRequisicao(new Request(`${base}?${consulta}`), config, deps);
    assert.equal(r.status, 403, consulta);
  }
});

test("POST: recusa assinatura ausente, errada ou de outro segredo", async () => {
  const { deps, linhas } = falso();
  const corpo = evento([documento("wamid.A", "ofertas.xlsx")]);
  const semAssinatura = new Request("https://x/", { method: "POST", body: JSON.stringify(corpo) });
  assert.equal((await tratarRequisicao(semAssinatura, config, deps)).status, 401);
  assert.equal(
    (await tratarRequisicao(requisicaoAssinada(corpo, "outro"), config, deps)).status,
    401,
  );
  // Corpo alterado depois de assinado.
  const r = requisicaoAssinada(corpo);
  const adulterada = new Request(r.url, {
    method: "POST",
    headers: r.headers,
    body: JSON.stringify(evento([documento("wamid.B", "ofertas.xlsx")])),
  });
  assert.equal((await tratarRequisicao(adulterada, config, deps)).status, 401);
  assert.equal(linhas.length, 0);
});

test("POST: recusa corpo acima de 1 MB e métodos que não são GET/POST", async () => {
  const { deps } = falso();
  const grande = new Request("https://x/", { method: "POST", body: "a".repeat(1024 * 1024 + 1) });
  assert.equal((await tratarRequisicao(grande, config, deps)).status, 413);
  assert.equal(
    (await tratarRequisicao(new Request("https://x/", { method: "PUT" }), config, deps)).status,
    405,
  );
});

test("POST: planilha de remetente permitido vira arquivo no bucket e linha 'recebida'", async () => {
  const { deps, arquivos, linhas, chamadas } = falso();
  const resposta = await tratarRequisicao(
    requisicaoAssinada(evento([documento("wamid.HBg=1", "OFERTAS SEXTA E SÁBADO 12.12.xlsx")])),
    config,
    deps,
  );
  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { ok: true, recebidas: 1, falhas: 0 });

  const caminho = `${USUARIO}/2026-12-10/wamid_HBg_1-OFERTAS_SEXTA_E_SABADO_12_12.xlsx`;
  assert.deepEqual([...arquivos.keys()], [caminho]);
  assert.equal(
    arquivos.get(caminho)?.tipo,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  assert.deepEqual(linhas, [
    {
      user_id: USUARIO,
      file_name: "OFERTAS SEXTA E SÁBADO 12.12.xlsx",
      storage_path: caminho,
      sender_wa_id: REMETENTE,
      sender_name: "Comprador",
      wa_message_id: "wamid.HBg=1",
      status: "recebida",
    },
  ]);
  // Token só vai para a Graph API e para o host de mídia da Meta.
  assert.equal(chamadas.length, 2);
  assert.match(chamadas[0]!.url, /^https:\/\/graph\.facebook\.com\/v24\.0\/mediawamidHBg1\?/);
  assert.match(chamadas[0]!.url, /phone_number_id=123456789/);
  assert.match(chamadas[1]!.url, /^https:\/\/lookaside\.fbsbx\.com\//);
  for (const c of chamadas) assert.equal(c.auth, "Bearer token-cloud");
});

test("POST: ignora o que não é planilha, sem baixar nada", async () => {
  const { deps, linhas, chamadas } = falso();
  const mensagens = [
    { from: REMETENTE, id: "wamid.T", type: "text", text: { body: "oi" } },
    { from: REMETENTE, id: "wamid.I", type: "image", image: { id: "img1" } },
    documento("wamid.P", "tabela.pdf"),
    documento("wamid.X", "ofertas.xlsx.exe"),
    documento("wamid.S", "sem-extensao"),
  ];
  const resposta = await tratarRequisicao(requisicaoAssinada(evento(mensagens)), config, deps);
  assert.equal(resposta.status, 200);
  assert.equal(linhas.length, 0);
  assert.equal(chamadas.length, 0);
});

test("POST: aceita .xls e .csv com o tipo certo no bucket", async () => {
  const { deps, arquivos } = falso();
  await tratarRequisicao(
    requisicaoAssinada(evento([documento("wamid.1", "a.XLS"), documento("wamid.2", "b.csv")])),
    config,
    deps,
  );
  assert.deepEqual(
    [...arquivos.values()].map((a) => a.tipo),
    ["application/vnd.ms-excel", "text/csv"],
  );
});

test("POST: remetente fora da lista e outro número da conta são ignorados", async () => {
  const { deps, linhas, chamadas } = falso();
  await tratarRequisicao(
    requisicaoAssinada(evento([documento("wamid.Z", "ofertas.xlsx", "5521911112222")])),
    config,
    deps,
  );
  const outroNumero = evento([documento("wamid.Y", "ofertas.xlsx")], {
    metadata: { phone_number_id: "999" },
  });
  await tratarRequisicao(requisicaoAssinada(outroNumero), config, deps);
  assert.equal(linhas.length, 0);
  assert.equal(chamadas.length, 0);
});

test("POST: status de entrega e eventos de outro produto não fazem nada", async () => {
  const { deps, linhas } = falso();
  const status = evento([], { statuses: [{ id: "wamid.A", status: "read" }] });
  assert.equal((await tratarRequisicao(requisicaoAssinada(status), config, deps)).status, 200);
  const outro = { object: "page", entry: [] };
  assert.equal((await tratarRequisicao(requisicaoAssinada(outro), config, deps)).status, 200);
  assert.equal(linhas.length, 0);
});

test("POST: reenvio da Meta não duplica linha nem arquivo", async () => {
  const { deps, linhas, arquivos, chamadas } = falso();
  const corpo = evento([documento("wamid.R", "ofertas.xlsx")]);
  await tratarRequisicao(requisicaoAssinada(corpo), config, deps);
  const segunda = await tratarRequisicao(requisicaoAssinada(corpo), config, deps);
  assert.equal(segunda.status, 200);
  assert.equal(linhas.length, 1);
  assert.equal(arquivos.size, 1);
  assert.equal(chamadas.length, 2, "não baixa de novo o que já foi registrado");
});

test("POST: falha no banco devolve 500 e o reenvio conclui com o arquivo já gravado", async () => {
  const { deps, linhas, arquivos } = falso({ falharInsercao: true });
  const corpo = evento([documento("wamid.F", "ofertas.csv")]);
  const primeira = await tratarRequisicao(requisicaoAssinada(corpo), config, deps);
  assert.equal(primeira.status, 500);
  assert.equal(linhas.length, 0);
  assert.equal(arquivos.size, 1);
  const segunda = await tratarRequisicao(requisicaoAssinada(corpo), config, deps);
  assert.equal(segunda.status, 200);
  assert.equal(linhas.length, 1);
  assert.equal(arquivos.size, 1);
});

test("POST: arquivo grande ou URL de mídia fora da Meta é recusado sem reenvio", async () => {
  for (const opcoes of [
    { tamanho: TAMANHO_MAXIMO_ARQUIVO + 1 },
    { urlMidia: "https://atacante.example/arquivo" },
    { urlMidia: "http://lookaside.fbsbx.com/x" },
    { statusGraph: 404 },
  ]) {
    const { deps, linhas, chamadas } = falso(opcoes);
    const r = await tratarRequisicao(
      requisicaoAssinada(evento([documento("wamid.G", "ofertas.xlsx")])),
      config,
      deps,
    );
    assert.equal(r.status, 200, JSON.stringify(opcoes));
    assert.equal(linhas.length, 0);
    assert.ok(chamadas.every((c) => !c.url.includes("atacante")));
  }
});

test("POST: Graph API fora do ar devolve 500 para a Meta reenviar", async () => {
  const { deps, linhas } = falso({ statusGraph: 503 });
  const r = await tratarRequisicao(
    requisicaoAssinada(evento([documento("wamid.H", "ofertas.xlsx")])),
    config,
    deps,
  );
  assert.equal(r.status, 500);
  assert.equal(linhas.length, 0);
});

test("lerConfig: exige as variáveis obrigatórias e normaliza a lista de remetentes", () => {
  const env: Record<string, string> = {
    WHATSAPP_VERIFY_TOKEN: "v",
    WHATSAPP_APP_SECRET: "s",
    WHATSAPP_CLOUD_TOKEN: "t",
    PIPELINE_USER_ID: USUARIO.toUpperCase(),
    WHATSAPP_ALLOWED_SENDERS: "+55 11 99999-8888, 5521911112222",
  };
  const ok = lerConfig((n) => env[n]);
  assert.ok(ok.ok);
  assert.deepEqual([...ok.config.remetentesPermitidos], [REMETENTE, "5521911112222"]);
  assert.equal(ok.config.pipelineUserId, USUARIO);
  assert.equal(ok.config.phoneNumberId, null);
  assert.equal(ok.config.versaoGraph, "v24.0");

  const vazio = lerConfig(() => undefined);
  assert.ok(!vazio.ok);
  assert.deepEqual(vazio.faltando, [
    "WHATSAPP_VERIFY_TOKEN",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_CLOUD_TOKEN",
    "PIPELINE_USER_ID",
    "WHATSAPP_ALLOWED_SENDERS",
  ]);
  const ruim = lerConfig(
    (n) => ({ ...env, PIPELINE_USER_ID: "abc", WHATSAPP_ALLOWED_SENDERS: "x" })[n],
  );
  assert.ok(!ruim.ok);
  assert.equal(ruim.faltando.length, 2);
});

test("auxiliares: extensão, nome seguro, caminho e assinatura", async () => {
  assert.equal(extensaoPlanilha("A.XLSX"), "xlsx");
  assert.equal(extensaoPlanilha("a.xlsm"), null);
  assert.equal(extensaoPlanilha("a.csv.pdf"), null);
  assert.equal(nomeSeguro("../../etc/passwd.csv", "csv"), "etc_passwd.csv");
  assert.equal(nomeSeguro("   .xlsx", "xlsx"), "planilha.xlsx");
  const caminho = caminhoNoBucket(USUARIO, "wamid/../x", "a b.csv", "csv", new Date(0));
  assert.equal(caminho, `${USUARIO}/1970-01-01/wamid_x-a_b.csv`);
  assert.doesNotMatch(caminho, /\.\./);

  const corpo = new TextEncoder().encode('{"a":1}');
  const hex = createHmac("sha256", "k").update(corpo).digest("hex");
  assert.equal(await assinaturaValida(corpo, `sha256=${hex}`, "k"), true);
  assert.equal(await assinaturaValida(corpo, `sha256=${hex.toUpperCase()}`, "k"), true);
  assert.equal(await assinaturaValida(corpo, `sha1=${hex}`, "k"), false);
  assert.equal(await assinaturaValida(corpo, null, "k"), false);
});

test("extrairDocumentos: pega o nome do contato e descarta mensagens malformadas", () => {
  const { documentos, ignoradas } = extrairDocumentos(
    evento([
      documento("wamid.1", "a.xlsx"),
      { id: "wamid.2" },
      documento("wamid.3", "b.xlsx", "abc"),
    ]),
  );
  assert.equal(documentos.length, 1);
  assert.equal(documentos[0]?.nomeRemetente, "Comprador");
  assert.deepEqual(
    ignoradas.map((i) => i.motivo),
    ["mensagem_malformada", "mensagem_malformada"],
  );
});

test("migração: bucket privado só de planilhas e tabela com RLS da conta única", async () => {
  const sql = (
    await readFile(
      new URL(
        "../supabase/migrations/20261210210000_sheet_pipeline_offer_inbox.sql",
        import.meta.url,
      ),
      "utf8",
    )
  )
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();

  assert.match(sql, /'offer-inbox', 'offer-inbox', false, 15728640/);
  assert.doesNotMatch(sql, /'offer-inbox', 'offer-inbox', true/);
  assert.match(
    sql,
    /'application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet', 'application\/vnd\.ms-excel', 'text\/csv' \]/,
  );
  assert.match(sql, /file_name ~\* '\\\.\(xlsx\|xls\|csv\)\$'/);
  assert.match(sql, /lower\(storage\.extension\(name\)\) in \('xlsx', 'xls', 'csv'\)/);
  assert.match(
    sql,
    /check \(status in \('recebida', 'em_conferencia', 'pendencia', 'concluida'\)\)/,
  );
  assert.match(sql, /unique \(user_id, wa_message_id\)/);
  assert.match(sql, /on public\.sheet_pipeline \(user_id, status, created_at desc\)/);
  assert.match(sql, /alter table public\.sheet_pipeline enable row level security/);
  assert.match(sql, /revoke all on table public\.sheet_pipeline from anon, authenticated/);
  assert.match(sql, /grant select on public\.sheet_pipeline to authenticated/);
  assert.match(sql, /grant update \(status, notes\) on public\.sheet_pipeline to authenticated/);
  assert.doesNotMatch(sql, /grant (all|insert|delete)[^;]*sheet_pipeline/);
  assert.match(
    sql,
    /create policy "somente conta autorizada" on public\.sheet_pipeline as restrictive/,
  );
  // Storage: só leitura, só a pasta do dono, só conta autorizada; nada para anon.
  const politicaStorage = /create policy "[^"]+" on storage\.objects([^;]*);/.exec(sql)?.[1] ?? "";
  assert.match(politicaStorage, /for select to authenticated/);
  assert.match(
    politicaStorage,
    /\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/,
  );
  assert.match(politicaStorage, /nodus_usuario_autorizado/);
  assert.equal(sql.match(/on storage\.objects/g)?.length, 2, "só um drop + um create");
  assert.doesNotMatch(sql, /\bto (anon|public)\b/);
});
