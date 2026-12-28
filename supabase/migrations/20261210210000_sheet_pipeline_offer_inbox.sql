-- Pipeline de planilhas recebidas pelo WhatsApp (Passo 1, Caminho A).
--
-- A Edge Function `whatsapp-cloud-webhook` recebe o documento pela WhatsApp
-- Cloud API (Meta), grava o arquivo no bucket privado `offer-inbox` e cria uma
-- linha em `sheet_pipeline` com status 'recebida'. A função usa a service role
-- (que ignora RLS) e grava sempre com o `user_id` de PIPELINE_USER_ID.
--
-- No app, a conta autorizada só LÊ as linhas e os arquivos dela e muda
-- `status`/`notes`. Ninguém insere pelo app; anon não tem acesso nenhum.

-- 1. Bucket privado, só planilhas, até 15 MB (mesmo teto de lerPlanilha).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'offer-inbox',
  'offer-inbox',
  false,
  15728640,
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2. Fila das planilhas recebidas.
create table if not exists public.sheet_pipeline (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file_name text not null
    check (char_length(file_name) between 1 and 255 and file_name ~* '\.(xlsx|xls|csv)$'),
  storage_path text not null unique
    check (storage_path ~* '\.(xlsx|xls|csv)$' and storage_path !~ '(^/|\.\.)'),
  sender_wa_id text not null check (sender_wa_id ~ '^[0-9]{6,20}$'),
  sender_name text check (sender_name is null or char_length(sender_name) <= 200),
  wa_message_id text not null check (char_length(wa_message_id) between 1 and 200),
  status text not null default 'recebida'
    check (status in ('recebida', 'em_conferencia', 'pendencia', 'concluida')),
  notes text check (notes is null or char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A Meta reenvia o mesmo evento se não receber 200: a mesma mensagem nunca
  -- vira duas linhas.
  unique (user_id, wa_message_id)
);

create index if not exists sheet_pipeline_user_status_created_idx
  on public.sheet_pipeline (user_id, status, created_at desc);

drop trigger if exists update_sheet_pipeline_updated_at on public.sheet_pipeline;
create trigger update_sheet_pipeline_updated_at
  before update on public.sheet_pipeline
  for each row execute function public.update_updated_at_column();

alter table public.sheet_pipeline enable row level security;
-- O Supabase concede tudo a `authenticated` por padrão em tabelas novas:
-- tira tudo e devolve só leitura e troca de status/observações. INSERT e
-- DELETE ficam fora do app (o arquivo no bucket ficaria órfão); só a Edge
-- Function insere, com a service role.
revoke all on table public.sheet_pipeline from anon, authenticated;
grant select on public.sheet_pipeline to authenticated;
grant update (status, notes) on public.sheet_pipeline to authenticated;

drop policy if exists "Users manage own sheet pipeline" on public.sheet_pipeline;
create policy "Users manage own sheet pipeline" on public.sheet_pipeline
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Mesma regra da conta única (20261208190000) para a tabela nova.
drop policy if exists "Somente conta autorizada" on public.sheet_pipeline;
create policy "Somente conta autorizada" on public.sheet_pipeline
  as restrictive for all to authenticated
  using ((select public.nodus_usuario_autorizado()))
  with check ((select public.nodus_usuario_autorizado()));

-- 3. Arquivos: a conta autorizada só lê os próprios, na pasta `<user_id>/`.
-- Sem política de INSERT/UPDATE/DELETE: só a service role grava no bucket.
drop policy if exists "offer-inbox: dono le as proprias planilhas" on storage.objects;
create policy "offer-inbox: dono le as proprias planilhas" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'offer-inbox'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(storage.extension(name)) in ('xlsx', 'xls', 'csv')
    and (select public.nodus_usuario_autorizado())
  );

notify pgrst, 'reload schema';
