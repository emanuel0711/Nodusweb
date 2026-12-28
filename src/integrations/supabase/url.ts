/**
 * Endereço do Supabase usado pelo navegador. O Vite grava o valor no build,
 * tanto no pacote do navegador quanto no do servidor, então a política de
 * conteúdo (`src/server.ts`) libera sempre o mesmo endereço que o app acessa.
 */
export function urlSupabase(): string {
  return import.meta.env["VITE_SUPABASE_URL"] || "https://amcfgvgyaqwkoxmoncwo.supabase.co";
}
