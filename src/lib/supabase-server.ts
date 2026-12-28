import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente Supabase para API Routes (servidor). Usa a chave pública do
 * frontend enquanto as policies de MVP forem permissivas; em produção,
 * trocar por SUPABASE_SERVICE_ROLE_KEY (só no servidor, nunca NEXT_PUBLIC_).
 */
export function getSupabaseServer(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}
