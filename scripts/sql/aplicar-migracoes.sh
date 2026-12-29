#!/usr/bin/env bash
# Aplica supabase/migrations num Postgres limpo e confere o schema final.
# Usado pela CI (job "Migrações num Postgres limpo"); roda local também:
#   PGHOST=localhost PGUSER=postgres PGPASSWORD=... PGDATABASE=nodus scripts/sql/aplicar-migracoes.sh
set -euo pipefail
raiz="$(cd "$(dirname "$0")/../.." && pwd)"

psql -q -v ON_ERROR_STOP=1 -f "$raiz/scripts/sql/ci-stub-supabase.sql"

# Uma transação por arquivo, como o Supabase aplica as migrações.
for arquivo in "$raiz"/supabase/migrations/*.sql; do
  echo "Aplicando $(basename "$arquivo")"
  tr -d '\r' < "$arquivo" | psql -q -1 -v ON_ERROR_STOP=1 -f -
done

# A migração de alinhamento é idempotente: aplicar de novo não pode falhar.
alinhamento="$raiz/supabase/migrations/20261214180000_alinhar_producao_e_repositorio.sql"
tr -d '\r' < "$alinhamento" | psql -q -1 -v ON_ERROR_STOP=1 -f -

resultado="$(tr -d '\r' < "$raiz/scripts/sql/conferir-schema.sql" | psql -At -F ' ' -v ON_ERROR_STOP=1 -f -)"
echo "$resultado"
if [ -z "$resultado" ] || echo "$resultado" | grep -qv ' ok '; then
  echo "O schema gerado pelas migrações não bate com scripts/sql/conferir-schema.sql." >&2
  exit 1
fi
echo "Schema igual ao esperado."

# Acesso às tabelas do rascunho e das memórias na conta (RLS).
tr -d '\r' < "$raiz/scripts/sql/testar-rls-rascunho.sql" | psql -q -v ON_ERROR_STOP=1 -f -

# Resumo por categoria e conflitos do catálogo.
tr -d '\r' < "$raiz/scripts/sql/testar-funcoes-catalogo.sql" | psql -q -v ON_ERROR_STOP=1 -f -
