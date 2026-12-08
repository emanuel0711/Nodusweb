-- Defesa em profundidade: as RPCs do app só fazem sentido para usuários logados.
--
-- No Supabase, os privilégios padrão do schema public concedem EXECUTE
-- explicitamente ao papel `anon` em toda função nova. O `revoke ... from public`
-- das migrações anteriores não remove essa concessão explícita, então a chave
-- publicável sem login ainda conseguia chamar estas funções. Elas já recusam
-- `auth.uid() is null` e rodam como SECURITY INVOKER (RLS se aplica), por isso
-- não havia vazamento de dados; esta migração apenas fecha a porta antes.
--
-- Idempotente: pode ser aplicada mais de uma vez.
revoke execute on function public.import_catalog(text, text, jsonb, integer, integer) from anon;
revoke execute on function public.undo_catalog_import(uuid) from anon;
revoke execute on function public.save_offer_match_memory(text, text[], text[], timestamptz) from anon;
revoke execute on function public.catalog_product_match_key(text, text, text, text) from anon;

notify pgrst, 'reload schema';
