-- Diagnóstico do contrato ATUAL, não teste de aceitação da correção futura.
-- Executar com conexão administrativa apenas em fluxo de teste autorizado.
-- A identidade é restrita ao papel authenticated durante as operações.
-- Todos os produtos e históricos criados são descartados pelo rollback.
begin;
select set_config('request.jwt.claim.sub', (select id::text from auth.users limit 1), true);
set local role authenticated;
do $$
declare
  categoria_teste text := '__AUDITORIA_' || gen_random_uuid()::text;
  carga jsonb;
  payload jsonb;
  quantidade integer;
begin
  payload := jsonb_build_array(jsonb_build_object(
    'description', 'PRODUTO TESTE AUDITORIA',
    'category', categoria_teste,
    'internal_code', categoria_teste,
    'additional_eans', jsonb_build_array('7891234567895')
  ));
  carga := public.import_catalog('teste.csv', categoria_teste, payload);
  select cardinality(additional_eans) into quantidade
  from public.products where category = categoria_teste;
  if quantidade <> 0 then
    raise exception 'Premissa mudou: RPC já grava códigos';
  end if;
  perform public.undo_catalog_import((carga->>'id')::uuid);
  if exists(select 1 from public.products where category = categoria_teste) then
    raise exception 'Undo não removeu inserção';
  end if;
  carga := public.import_catalog('teste.csv', categoria_teste, payload);
  update public.products set additional_eans = array['7891234567895']
  where category = categoria_teste;
  begin
    perform public.undo_catalog_import((carga->>'id')::uuid);
    raise exception 'Undo inesperadamente aceitou mutação externa';
  exception when others then
    if sqlerrm not like 'A categoria foi alterada%' then raise; end if;
  end;
end $$;
rollback;
