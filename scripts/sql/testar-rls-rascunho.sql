-- Testa o acesso às tabelas offer_drafts e offer_memories (CI, banco limpo
-- já migrado). Cada falha interrompe com erro. Roda numa transação desfeita
-- no fim: não deixa dados.
begin;

insert into private.cadastros_permitidos(email) values ('a@teste.invalid'), ('b@teste.invalid');
insert into auth.users(id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@teste.invalid'),
  ('22222222-2222-4222-8222-222222222222', 'b@teste.invalid');
insert into private.usuarios_autorizados(user_id, email)
  values ('11111111-1111-4111-8111-111111111111', 'a@teste.invalid');

set local role authenticated;

-- Conta autorizada: grava, atualiza só com a revisão certa, poda e marca uso.
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.offer_drafts(payload) values ('{"ofertas":[]}');
do $$
declare
  linhas integer;
begin
  update public.offer_drafts set payload = '{"ofertas":[1]}', revision = revision + 1
    where revision = 1;
  get diagnostics linhas = row_count;
  if linhas <> 1 then raise exception 'revisão certa deveria atualizar'; end if;
  update public.offer_drafts set payload = '{}', revision = revision + 1 where revision = 1;
  get diagnostics linhas = row_count;
  if linhas <> 0 then raise exception 'revisão antiga não pode sobrescrever'; end if;
end;
$$;

insert into public.offer_memories(kind, offer_key, value, last_used_on) values
  ('imagem', 'ARROZ', '"https://exemplo.invalid/a.jpg"', current_date - 200),
  ('revisao', 'FEIJAO', 'true', current_date - 10),
  ('custo', 'OLEO', '["assinatura"]', current_date - 400);
do $$
begin
  if public.marcar_uso_memorias_ofertas(array['OLEO']) <> 1 then
    raise exception 'marcar uso deveria atualizar 1 memória';
  end if;
  if public.podar_memorias_ofertas(150, 5000) <> 1 then
    raise exception 'poda deveria remover só a memória sem uso há 200 dias';
  end if;
  if (select count(*) from public.offer_memories) <> 2 then
    raise exception 'deveriam restar 2 memórias';
  end if;
end;
$$;

-- Outra conta (não autorizada): não vê nem grava nada.
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
begin
  if (select count(*) from public.offer_drafts) <> 0
     or (select count(*) from public.offer_memories) <> 0 then
    raise exception 'outra conta não pode ver rascunho nem memórias';
  end if;
  begin
    insert into public.offer_drafts(payload) values ('{}');
    raise exception 'outra conta não pode gravar rascunho';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.offer_memories(kind, offer_key, value) values ('revisao', 'X', 'true');
    raise exception 'outra conta não pode gravar memórias';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Sem login (anon): sem acesso às tabelas.
reset role;
set local role anon;
do $$
begin
  perform 1 from public.offer_drafts;
  raise exception 'anon não pode ler offer_drafts';
exception when insufficient_privilege then null;
end;
$$;

rollback;
\echo 'RLS de offer_drafts e offer_memories ok.'
