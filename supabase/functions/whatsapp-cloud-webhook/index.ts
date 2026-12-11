// Supabase Edge Function (Deno): webhook da WhatsApp Cloud API.
// Toda a lógica está em handler.ts; aqui só ligamos Storage e banco.
//
// Publicar SEM exigir JWT (a Meta não manda token do Supabase): o
// supabase/config.toml já marca `verify_jwt = false` para esta função. A
// autenticidade de cada POST vem da assinatura X-Hub-Signature-256.
import { createClient } from "@supabase/supabase-js";
import { BUCKET, lerConfig, tratarRequisicao, type Dependencias } from "./handler.ts";

const configuracao = lerConfig((nome) => Deno.env.get(nome));
if (!configuracao.ok) {
  console.error("whatsapp-cloud-webhook: variáveis ausentes ou inválidas:", configuracao.faltando);
}

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabase = createClient(supabaseUrl, serviceRole, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const deps: Dependencias = {
  fetch: (entrada, init) => fetch(entrada, init),
  async enviarArquivo(caminho, conteudo, tipo) {
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(caminho, conteudo, { contentType: tipo, upsert: false });
    if (!error) return { ok: true };
    const status = String((error as { statusCode?: string | number }).statusCode ?? "");
    const duplicado = status === "409" || /already exists/i.test(error.message);
    return { ok: false, duplicado, erro: error.message };
  },
  async jaRegistrada(userId, waMessageId) {
    const { data, error } = await supabase
      .from("sheet_pipeline")
      .select("id")
      .eq("user_id", userId)
      .eq("wa_message_id", waMessageId)
      .maybeSingle();
    if (error) throw new Error(`banco: ${error.message}`);
    return data !== null;
  },
  async inserirLinha(linha) {
    const { error } = await supabase.from("sheet_pipeline").insert(linha);
    if (!error) return { ok: true };
    return { ok: false, duplicado: error.code === "23505", erro: error.message };
  },
  log: (evento, dados) => console.log(JSON.stringify({ evento, ...dados })),
};

Deno.serve(async (req) => {
  if (!configuracao.ok || !supabaseUrl || !serviceRole) {
    return new Response("Webhook não configurado", { status: 503 });
  }
  return await tratarRequisicao(req, configuracao.config, deps);
});
