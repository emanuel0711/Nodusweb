-- Executar em transação: fixtures são desfeitas pelo bloco interno.

select set_config('request.jwt.claim.sub', (select id::text from auth.users limit 1), true);
set local role authenticated;
do $audit$
declare c text := '__AUDIT_' || gen_random_uuid()::text; uid uuid := auth.uid(); id0 uuid; result jsonb; p jsonb; carga uuid; antes integer;
begin
  if uid is null then raise exception 'É necessário um usuário de teste'; end if;
  begin
    insert into public.products(user_id,internal_code,description,category,unit,unit_price,image_url,additional_eans)
    values(uid,c,'AUDITORIA CODIGO SECUNDARIO',c,'UN',1,'https://example.test/image.png',array['0001234567890']) returning id into id0;
    p := jsonb_build_object('internal_code',c,'description','AUDITORIA CODIGO SECUNDARIO','category',c,'unit','UN','unit_price',1);
    result := public.import_catalog('teste.csv',c,jsonb_build_array(p || '{"additional_eans":["7891234567895","7891234567896"]}'::jsonb));
    carga := (result->>'id')::uuid;
    if not exists(select 1 from public.products where id=id0 and additional_eans=array['7891234567895','7891234567896'] and image_url='https://example.test/image.png') then raise exception 'Falha: gravar códigos/preservar imagem'; end if;
    perform public.undo_catalog_import(carga);
    if not exists(select 1 from public.products where id=id0 and additional_eans=array['0001234567890']) then raise exception 'Falha: restauração códigos'; end if;
    result := public.import_catalog('teste.csv',c,jsonb_build_array(p));
    if not exists(select 1 from public.products where id=id0 and additional_eans=array['0001234567890']) then raise exception 'Falha: campo omitido'; end if;
    perform public.undo_catalog_import((result->>'id')::uuid);
    result := public.import_catalog('teste.csv',c,jsonb_build_array(p || '{"additional_eans":[]}'::jsonb));
    if not exists(select 1 from public.products where id=id0 and cardinality(additional_eans)=0) then raise exception 'Falha: limpar códigos'; end if;
    perform public.undo_catalog_import((result->>'id')::uuid);
    select count(*) into antes from public.catalog_imports where category=c;
    begin
      perform public.import_catalog('erro.csv',c,jsonb_build_array(p, p || jsonb_build_object('internal_code',c||'new','description','OUTRO PRODUTO','additional_eans',jsonb_build_array('7891234567895'))),2147483647);
      raise exception 'Falha: overflow esperado';
    exception when numeric_value_out_of_range then null;
    end;
    if (select count(*) from public.products where category=c) <> 1 or
       (select count(*) from public.catalog_imports where category=c) <> antes then raise exception 'Falha: rollback parcial'; end if;
    begin
      perform public.import_catalog('erro.csv',c,jsonb_build_array(p || '{"additional_eans":null}'::jsonb));
      raise exception 'Falha: array inválido aceito';
    exception when others then
      if sqlerrm <> 'Códigos secundários devem ser uma lista.' then raise; end if;
    end;
    raise sqlstate 'ZA001' using message = 'descartar fixtures';
  exception when sqlstate 'ZA001' then null;
  end;
end;
$audit$;
reset role;

