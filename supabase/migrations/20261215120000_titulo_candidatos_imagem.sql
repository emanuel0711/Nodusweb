-- Nome com que cada candidato de imagem foi encontrado (título do varejista,
-- texto alternativo do fabricante ou o EAN na Cosmos). A revisão mostra por
-- que o candidato apareceu e as linhas podem ser pontuadas de novo depois.
-- Uma coluna opcional, até 300 caracteres. Sem tabela, índice, função ou
-- permissão nova. RLS igual: as duas políticas de image_candidates
-- ("Users manage own image candidates" e a restritiva "Somente conta
-- autorizada") valem para a linha inteira, inclusive esta coluna.
alter table public.image_candidates
  add column if not exists title text;

alter table public.image_candidates
  drop constraint if exists image_candidates_title_tamanho;
alter table public.image_candidates
  add constraint image_candidates_title_tamanho
  check (title is null or char_length(title) <= 300);
