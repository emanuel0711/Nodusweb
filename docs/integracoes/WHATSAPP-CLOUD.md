# Planilhas pelo WhatsApp (Cloud API da Meta), Passo 1

Fluxo: alguém da lista manda uma planilha (`.xlsx`, `.xls` ou `.csv`) para o
número comercial no WhatsApp. A Meta chama a Edge Function
`whatsapp-cloud-webhook`, que confere a assinatura, baixa o arquivo pela Cloud
API, grava em `offer-inbox/<user_id>/<AAAA-MM-DD>/<id-da-mensagem>-<nome>` e
cria uma linha em `public.sheet_pipeline` com status `recebida`.

Tudo o que não é planilha (texto, imagem, PDF, áudio, status de entrega) e tudo
que vem de número fora da lista é ignorado com `200`, sem baixar nada.

## 1. Banco e Storage (SQL Editor)

Cole e rode `supabase/migrations/20261210210000_sheet_pipeline_offer_inbox.sql`.
Ela cria:

- bucket privado `offer-inbox` (15 MB, só os tipos MIME de xlsx/xls/csv);
- tabela `sheet_pipeline` com RLS por dono + a política restritiva
  "Somente conta autorizada", índice `(user_id, status, created_at desc)` e
  unicidade `(user_id, wa_message_id)` (reenvio da Meta não duplica);
- `authenticated` só lê e só altera `status`/`notes`; INSERT e DELETE só pela
  Edge Function (service role). `anon` não acessa nada;
- leitura no bucket só da pasta `<auth.uid()>/`, só extensões de planilha, só
  conta autorizada. Ninguém grava no bucket pelo app.

## 2. Segredos da Edge Function

Painel do Supabase > Edge Functions > Secrets (ou `supabase secrets set`):

| Variável                   | Obrigatória       | O que é                                                                                                                                                     |
| -------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WHATSAPP_VERIFY_TOKEN`    | sim               | Texto aleatório seu; o mesmo vai no campo "Verify token" do webhook na Meta.                                                                                |
| `WHATSAPP_APP_SECRET`      | sim               | App Secret do app na Meta (App settings > Basic). Valida `X-Hub-Signature-256` em cada POST; sem ele qualquer um que descubra a URL poderia forjar eventos. |
| `WHATSAPP_CLOUD_TOKEN`     | sim               | Token de acesso da Cloud API (de preferência de usuário do sistema, permanente, com `whatsapp_business_messaging`).                                         |
| `PIPELINE_USER_ID`         | sim               | UUID da sua conta em `auth.users` (o mesmo de `private.usuarios_autorizados`). Dono das linhas e da pasta no bucket.                                        |
| `WHATSAPP_ALLOWED_SENDERS` | sim               | Números que podem enviar, com DDI, separados por vírgula: `5511999998888,5521911112222`. Lista vazia = nada é aceito.                                       |
| `WHATSAPP_PHONE_NUMBER_ID` | não (recomendado) | Phone number ID do número comercial; eventos de outro número são ignorados.                                                                                 |
| `WHATSAPP_GRAPH_VERSION`   | não               | Versão da Graph API. Padrão `v24.0`.                                                                                                                        |

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já são injetadas pelo Supabase.
Faltando qualquer obrigatória, a função responde `503` a tudo e registra no log
quais faltam.

## 3. Publicar a função

```
supabase functions deploy whatsapp-cloud-webhook --no-verify-jwt
```

`supabase/config.toml` já marca `verify_jwt = false` para ela: a Meta não envia
JWT do Supabase. A autenticação de cada POST é a assinatura HMAC-SHA256.

URL: `https://amcfgvgyaqwkoxmoncwo.supabase.co/functions/v1/whatsapp-cloud-webhook`

## 4. Webhook na Meta

1. developers.facebook.com > seu app > WhatsApp > Configuration > Webhook.
2. Callback URL = URL acima; Verify token = `WHATSAPP_VERIFY_TOKEN`. Salvar
   (a Meta faz o GET de verificação; a função devolve o `hub.challenge`).
3. Em "Webhook fields", assinar `messages`.

## Respostas e reenvios

- `200`: evento tratado (inclui mensagens ignoradas e recusas permanentes:
  arquivo acima de 15 MB, vazio, mídia expirada, URL de mídia fora de
  `*.fbsbx.com`/`*.whatsapp.net`).
- `500`: falha transitória (Graph API 5xx/429, Storage, banco). A Meta reenvia;
  o que já foi gravado vira "duplicada" e não se repete.
- `401` assinatura inválida, `403` verificação errada, `413` evento acima de
  1 MB, `405` outro método.

Logs (Edge Functions > Logs) trazem só o id da mensagem e o motivo, sem número
de telefone.

## Limites conhecidos

- O tipo do arquivo é decidido pela extensão do nome enviado no WhatsApp; o
  conteúdo não é inspecionado (muitos `.xls` de ERP são HTML/CSV por dentro e
  `lerPlanilha` lida com isso no passo seguinte).
- O processamento é síncrono dentro da requisição da Meta. Com arquivos até
  15 MB isso cabe no prazo do webhook; se crescer, mover o download para
  `EdgeRuntime.waitUntil`.
