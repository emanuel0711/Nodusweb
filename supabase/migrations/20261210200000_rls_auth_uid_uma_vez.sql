-- Políticas de linha mais rápidas (auditoria de 10/12/2026, PR 6).
--
-- Em products, offer_runs e image_candidates, `auth.uid()` aparecia direto na
-- política e o Postgres o recalculava para cada linha lida: numa carga do
-- catálogo, 23 mil vezes. Dentro de `(select ...)` ele é calculado uma vez por
-- consulta (initPlan), como as outras tabelas já fazem. É a recomendação do
-- Supabase (Database Advisor, regra "auth_rls_initplan").
--
-- As regras não mudam: mesma tabela, mesmo nome, mesmos papéis, mesmos
-- comandos e a mesma condição. A política restritiva "Somente conta
-- autorizada" continua valendo por cima de todas. Pode rodar mais de uma vez.

alter policy "Users manage own products" on public.products
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy "Users manage own offer runs" on public.offer_runs
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy "Users manage own image candidates" on public.image_candidates
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.products p
      where p.id = image_candidates.product_id
        and p.user_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
