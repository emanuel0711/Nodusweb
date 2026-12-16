/**
 * Webhook da WhatsApp Cloud API (Meta) para receber planilhas de oferta.
 *
 * - GET: verificação do webhook (`hub.mode=subscribe`, `hub.verify_token`,
 *   `hub.challenge`).
 * - POST: confere a assinatura `X-Hub-Signature-256` (HMAC-SHA256 do corpo com
 *   o App Secret), aceita só documentos `.xlsx`, `.xls` e `.csv` de remetentes
 *   da lista, baixa o arquivo da Cloud API, grava no bucket `offer-inbox` e
 *   cria a linha em `sheet_pipeline` com status 'recebida'.
 *
 * Este arquivo não depende de Deno nem do supabase-js: o `index.ts` injeta
 * fetch, Storage e banco. Assim os testes rodam no Node com dependências falsas.
 */

export const BUCKET = "offer-inbox";
/** Mesmo teto de `lerPlanilha` (src/shared) e do bucket. */
export const TAMANHO_MAXIMO_ARQUIVO = 15 * 1024 * 1024;
/** Eventos da Meta são pequenos; 1 MB sobra. */
export const TAMANHO_MAXIMO_EVENTO = 1024 * 1024;
export const VERSAO_GRAPH_PADRAO = "v24.0";

export const TIPOS_POR_EXTENSAO = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
} as const;
export type ExtensaoPlanilha = keyof typeof TIPOS_POR_EXTENSAO;

/** Hosts para onde o token da Cloud API pode ser enviado ao baixar a mídia. */
const HOSTS_MIDIA = [/^lookaside\.fbsbx\.com$/, /\.fbsbx\.com$/, /\.whatsapp\.net$/];

export interface Config {
  verifyToken: string;
  appSecret: string;
  cloudToken: string;
  pipelineUserId: string;
  remetentesPermitidos: ReadonlySet<string>;
  /** Se definido, só aceita eventos deste número da conta comercial. */
  phoneNumberId: string | null;
  versaoGraph: string;
}

export type ResultadoConfig = { ok: true; config: Config } | { ok: false; faltando: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lê e valida as variáveis de ambiente. Falta qualquer obrigatória = nada funciona. */
export function lerConfig(env: (nome: string) => string | undefined): ResultadoConfig {
  const valor = (nome: string) => env(nome)?.trim() ?? "";
  const faltando: string[] = [];
  const obrigatoria = (nome: string) => {
    const v = valor(nome);
    if (!v) faltando.push(nome);
    return v;
  };
  const verifyToken = obrigatoria("WHATSAPP_VERIFY_TOKEN");
  const appSecret = obrigatoria("WHATSAPP_APP_SECRET");
  const cloudToken = obrigatoria("WHATSAPP_CLOUD_TOKEN");
  const pipelineUserId = obrigatoria("PIPELINE_USER_ID");
  const remetentes = obrigatoria("WHATSAPP_ALLOWED_SENDERS");
  if (pipelineUserId && !UUID.test(pipelineUserId)) faltando.push("PIPELINE_USER_ID (uuid)");
  const remetentesPermitidos = new Set(
    remetentes
      .split(/[,;\n]+/)
      .map(normalizarWaId)
      .filter((id): id is string => id !== null),
  );
  if (remetentes && remetentesPermitidos.size === 0)
    faltando.push("WHATSAPP_ALLOWED_SENDERS (números)");
  const versaoGraph = valor("WHATSAPP_GRAPH_VERSION") || VERSAO_GRAPH_PADRAO;
  if (!/^v\d{1,3}\.\d{1,2}$/.test(versaoGraph)) faltando.push("WHATSAPP_GRAPH_VERSION (vNN.N)");
  if (faltando.length) return { ok: false, faltando };
  return {
    ok: true,
    config: {
      verifyToken,
      appSecret,
      cloudToken,
      pipelineUserId: pipelineUserId.toLowerCase(),
      remetentesPermitidos,
      phoneNumberId: valor("WHATSAPP_PHONE_NUMBER_ID") || null,
      versaoGraph,
    },
  };
}

/** wa_id da Meta: só dígitos, com DDI (ex.: 5511999998888). Aceita "+55 11 ...". */
export function normalizarWaId(bruto: string): string | null {
  const digitos = bruto.replace(/[\s()+-]/g, "");
  return /^[0-9]{6,20}$/.test(digitos) ? digitos : null;
}

export function extensaoPlanilha(nomeArquivo: string): ExtensaoPlanilha | null {
  const ext = /\.([a-z0-9]+)$/i.exec(nomeArquivo.trim())?.[1]?.toLowerCase();
  return ext && Object.hasOwn(TIPOS_POR_EXTENSAO, ext) ? (ext as ExtensaoPlanilha) : null;
}

/** Nome seguro para chave do Storage: sem acentos, barras, `..` ou espaços. */
export function nomeSeguro(nomeArquivo: string, ext: ExtensaoPlanilha): string {
  const base = nomeArquivo
    .trim()
    .replace(/\.[a-z0-9]+$/i, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 100);
  return `${base || "planilha"}.${ext}`;
}

/** `<user_id>/<AAAA-MM-DD>/<id da mensagem>-<nome>.<ext>` (pasta do dono = política do bucket). */
export function caminhoNoBucket(
  userId: string,
  waMessageId: string,
  nomeArquivo: string,
  ext: ExtensaoPlanilha,
  agora: Date,
): string {
  const dia = agora.toISOString().slice(0, 10);
  const id = waMessageId.replace(/[^A-Za-z0-9_-]+/g, "_").slice(-80) || "mensagem";
  return `${userId}/${dia}/${id}-${nomeSeguro(nomeArquivo, ext)}`;
}

function paraHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparação em tempo constante (para o tamanho dado). */
export function iguaisSeguro(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diferenca = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diferenca |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diferenca === 0;
}

/** `X-Hub-Signature-256: sha256=<hex>` = HMAC-SHA256(App Secret, corpo bruto). */
export async function assinaturaValida(
  corpo: Uint8Array<ArrayBuffer>,
  cabecalho: string | null,
  appSecret: string,
): Promise<boolean> {
  const recebida = /^sha256=([0-9a-f]{64})$/i.exec(cabecalho?.trim() ?? "")?.[1]?.toLowerCase();
  if (!recebida) return false;
  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const esperada = paraHex(await crypto.subtle.sign("HMAC", chave, corpo));
  return iguaisSeguro(esperada, recebida);
}

export interface DocumentoRecebido {
  waMessageId: string;
  remetente: string;
  nomeRemetente: string | null;
  mediaId: string;
  nomeArquivo: string;
  phoneNumberId: string | null;
}

export type MensagemIgnorada = { waMessageId: string | null; motivo: string };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Separa, no evento da Meta, os documentos candidatos do resto. */
export function extrairDocumentos(evento: unknown): {
  documentos: DocumentoRecebido[];
  ignoradas: MensagemIgnorada[];
} {
  const documentos: DocumentoRecebido[] = [];
  const ignoradas: MensagemIgnorada[] = [];
  const raiz = obj(evento);
  if (raiz?.["object"] !== "whatsapp_business_account") return { documentos, ignoradas };
  for (const entrada of lista(raiz["entry"])) {
    for (const mudanca of lista(obj(entrada)?.["changes"])) {
      const m = obj(mudanca);
      if (m?.["field"] !== "messages") continue;
      const valor = obj(m["value"]);
      if (!valor) continue;
      const phoneNumberId = texto(obj(valor["metadata"])?.["phone_number_id"]);
      const nomes = new Map<string, string>();
      for (const contato of lista(valor["contacts"])) {
        const c = obj(contato);
        const waId = texto(c?.["wa_id"]);
        const nome = texto(obj(c?.["profile"])?.["name"]);
        if (waId && nome) nomes.set(waId, nome.slice(0, 200));
      }
      // `statuses` (entregue/lido) não interessa; só `messages`.
      for (const mensagem of lista(valor["messages"])) {
        const msg = obj(mensagem);
        const waMessageId = texto(msg?.["id"]);
        const remetente = normalizarWaId(texto(msg?.["from"]) ?? "");
        if (!msg || !waMessageId || !remetente) {
          ignoradas.push({ waMessageId, motivo: "mensagem_malformada" });
          continue;
        }
        if (msg["type"] !== "document") {
          ignoradas.push({ waMessageId, motivo: "nao_e_documento" });
          continue;
        }
        const doc = obj(msg["document"]);
        const mediaId = texto(doc?.["id"]);
        const nomeArquivo = texto(doc?.["filename"]);
        if (!mediaId || !/^[A-Za-z0-9_-]{1,128}$/.test(mediaId) || !nomeArquivo) {
          ignoradas.push({ waMessageId, motivo: "documento_malformado" });
          continue;
        }
        if (!extensaoPlanilha(nomeArquivo)) {
          ignoradas.push({ waMessageId, motivo: "nao_e_planilha" });
          continue;
        }
        documentos.push({
          waMessageId,
          remetente,
          nomeRemetente: nomes.get(remetente) ?? null,
          mediaId,
          nomeArquivo: nomeArquivo.slice(0, 255),
          phoneNumberId,
        });
      }
    }
  }
  return { documentos, ignoradas };
}

export interface LinhaPipeline {
  user_id: string;
  file_name: string;
  storage_path: string;
  sender_wa_id: string;
  sender_name: string | null;
  wa_message_id: string;
  status: "recebida";
}

export type Gravacao = { ok: true } | { ok: false; duplicado: boolean; erro: string };

export interface Dependencias {
  fetch: typeof fetch;
  /** Grava no bucket sem sobrescrever; `duplicado` quando a chave já existe. */
  enviarArquivo(caminho: string, conteudo: Uint8Array, tipo: string): Promise<Gravacao>;
  /** A mensagem já virou linha para este usuário? */
  jaRegistrada(userId: string, waMessageId: string): Promise<boolean>;
  /** Insere a linha; `duplicado` em violação de unicidade. */
  inserirLinha(linha: LinhaPipeline): Promise<Gravacao>;
  agora?: () => Date;
  log?: (evento: string, dados: Record<string, unknown>) => void;
}

/** Falha que vale a pena a Meta reenviar (rede, Storage, banco). */
class FalhaTransitoria extends Error {}
/** Falha permanente: reenviar não muda nada (arquivo grande, vazio, host estranho). */
class Recusa extends Error {}

function hostDeMidiaPermitido(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && HOSTS_MIDIA.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

async function lerComLimite(
  resposta: { headers: Headers; body: ReadableStream<Uint8Array> | null },
  limite: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const declarado = Number(resposta.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declarado) && declarado > limite) throw new Recusa("arquivo_grande");
  if (!resposta.body) throw new FalhaTransitoria("midia_sem_corpo");
  const leitor = resposta.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > limite) {
      await leitor.cancel();
      throw new Recusa("arquivo_grande");
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    tudo.set(p, pos);
    pos += p.byteLength;
  }
  return tudo;
}

/** Cloud API: GET /{media-id} devolve a URL temporária; GET na URL devolve o binário. */
export async function baixarMidia(
  mediaId: string,
  config: Config,
  deps: Pick<Dependencias, "fetch">,
): Promise<Uint8Array<ArrayBuffer>> {
  const auth = { Authorization: `Bearer ${config.cloudToken}` };
  const consulta = new URL(
    `https://graph.facebook.com/${config.versaoGraph}/${encodeURIComponent(mediaId)}`,
  );
  if (config.phoneNumberId) consulta.searchParams.set("phone_number_id", config.phoneNumberId);
  let meta: Response;
  try {
    meta = await deps.fetch(consulta, { headers: auth });
  } catch {
    throw new FalhaTransitoria("graph_indisponivel");
  }
  if (!meta.ok) {
    // 4xx = mídia expirada/inexistente ou token sem permissão: reenviar não ajuda,
    // exceto 429 (limite de taxa).
    if (meta.status >= 500 || meta.status === 429)
      throw new FalhaTransitoria(`graph_${meta.status}`);
    throw new Recusa(`graph_${meta.status}`);
  }
  const dados = obj(await meta.json().catch(() => null));
  const url = texto(dados?.["url"]);
  const tamanho = Number(dados?.["file_size"]);
  if (!url || !hostDeMidiaPermitido(url)) throw new Recusa("url_de_midia_invalida");
  if (Number.isFinite(tamanho) && tamanho > TAMANHO_MAXIMO_ARQUIVO)
    throw new Recusa("arquivo_grande");
  let arquivo: Response;
  try {
    arquivo = await deps.fetch(url, { headers: auth });
  } catch {
    throw new FalhaTransitoria("download_indisponivel");
  }
  if (!arquivo.ok) {
    if (arquivo.status >= 500 || arquivo.status === 429)
      throw new FalhaTransitoria(`download_${arquivo.status}`);
    throw new Recusa(`download_${arquivo.status}`);
  }
  const bytes = await lerComLimite(arquivo, TAMANHO_MAXIMO_ARQUIVO);
  if (bytes.byteLength === 0) throw new Recusa("arquivo_vazio");
  return bytes;
}

export type ResultadoDocumento =
  | { waMessageId: string; resultado: "recebida"; caminho: string }
  | { waMessageId: string; resultado: "duplicada" }
  | { waMessageId: string; resultado: "ignorada"; motivo: string }
  | { waMessageId: string; resultado: "falhou"; motivo: string };

export async function processarDocumento(
  doc: DocumentoRecebido,
  config: Config,
  deps: Dependencias,
): Promise<ResultadoDocumento> {
  const { waMessageId } = doc;
  if (config.phoneNumberId && doc.phoneNumberId !== config.phoneNumberId)
    return { waMessageId, resultado: "ignorada", motivo: "outro_numero" };
  if (!config.remetentesPermitidos.has(doc.remetente))
    return { waMessageId, resultado: "ignorada", motivo: "remetente_nao_permitido" };
  const ext = extensaoPlanilha(doc.nomeArquivo);
  if (!ext) return { waMessageId, resultado: "ignorada", motivo: "nao_e_planilha" };
  try {
    if (await deps.jaRegistrada(config.pipelineUserId, waMessageId))
      return { waMessageId, resultado: "duplicada" };
    const bytes = await baixarMidia(doc.mediaId, config, deps);
    const caminho = caminhoNoBucket(
      config.pipelineUserId,
      waMessageId,
      doc.nomeArquivo,
      ext,
      (deps.agora ?? (() => new Date()))(),
    );
    // Reenvio da Meta depois de uma falha no insert: o arquivo já está lá.
    const envio = await deps.enviarArquivo(caminho, bytes, TIPOS_POR_EXTENSAO[ext]);
    if (!envio.ok && !envio.duplicado) throw new FalhaTransitoria(`storage: ${envio.erro}`);
    const insercao = await deps.inserirLinha({
      user_id: config.pipelineUserId,
      file_name: doc.nomeArquivo,
      storage_path: caminho,
      sender_wa_id: doc.remetente,
      sender_name: doc.nomeRemetente,
      wa_message_id: waMessageId,
      status: "recebida",
    });
    if (!insercao.ok) {
      if (insercao.duplicado) return { waMessageId, resultado: "duplicada" };
      throw new FalhaTransitoria(`banco: ${insercao.erro}`);
    }
    return { waMessageId, resultado: "recebida", caminho };
  } catch (erro) {
    if (erro instanceof Recusa) return { waMessageId, resultado: "ignorada", motivo: erro.message };
    const motivo = erro instanceof Error ? erro.message : "erro_desconhecido";
    return { waMessageId, resultado: "falhou", motivo };
  }
}

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

async function lerCorpo(req: Request, limite: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!req.body) return new Uint8Array();
  try {
    return await lerComLimite(req, limite);
  } catch {
    return null;
  }
}

export async function tratarRequisicao(
  req: Request,
  config: Config,
  deps: Dependencias,
): Promise<Response> {
  const log = deps.log ?? (() => {});
  const url = new URL(req.url);

  if (req.method === "GET") {
    const modo = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const desafio = url.searchParams.get("hub.challenge") ?? "";
    if (modo === "subscribe" && desafio && iguaisSeguro(token, config.verifyToken)) {
      return new Response(desafio, { status: 200, headers: { "content-type": "text/plain" } });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  const corpo = await lerCorpo(req, TAMANHO_MAXIMO_EVENTO);
  if (!corpo) return new Response("Payload Too Large", { status: 413 });
  if (!(await assinaturaValida(corpo, req.headers.get("x-hub-signature-256"), config.appSecret))) {
    log("assinatura_invalida", {});
    return new Response("Unauthorized", { status: 401 });
  }

  let evento: unknown;
  try {
    evento = JSON.parse(new TextDecoder().decode(corpo));
  } catch {
    // Assinado pela Meta mas ilegível: reenviar não resolve.
    return json(200, { ok: true, recebidas: 0 });
  }

  const { documentos, ignoradas } = extrairDocumentos(evento);
  const resultados: ResultadoDocumento[] = [];
  for (const doc of documentos) resultados.push(await processarDocumento(doc, config, deps));

  for (const r of ignoradas) log("mensagem_ignorada", r);
  for (const r of resultados) log(`documento_${r.resultado}`, r);

  const falhas = resultados.filter((r) => r.resultado === "falhou").length;
  const recebidas = resultados.filter((r) => r.resultado === "recebida").length;
  // 500 faz a Meta reenviar o evento; mensagens já gravadas viram "duplicada".
  return json(falhas ? 500 : 200, { ok: falhas === 0, recebidas, falhas });
}
