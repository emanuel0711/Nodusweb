-- Limpeza diária do histórico do pg_cron (revisão de armazenamento de
-- 14/12/2026). O job "requeue-stale-image-processing" roda a cada 5 minutos e
-- cada execução fica em cron.job_run_details para sempre: eram 28.789 linhas
-- (5 MB) e cresce cerca de 8.600 linhas por mês. Guardar 14 dias basta para
-- investigar falhas recentes.
--
-- Não mexe em tabelas do app: offer_match_memory (escolhas de códigos),
-- catálogo, importações e políticas ficam como estão.
--
-- Só age onde o pg_cron existe (produção). Rodar de novo só atualiza o job
-- com o mesmo nome.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- SQL dinâmico: sem a extensão, o schema cron nem existe para compilar.
    execute $sql$
      select cron.schedule(
        'limpar-logs-do-cron',
        '17 3 * * *',
        $job$delete from cron.job_run_details where end_time < now() - interval '14 days'$job$
      )
    $sql$;
  end if;
end;
$$;
