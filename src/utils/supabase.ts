import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type { EnvConfig } from "../config/env.js";

let supabaseInstance: SupabaseClient | null = null;

/**
 * Singleton Supabase client — Peskir'e özel veritabanı bağlantısı.
 */
export function getSupabase(config: EnvConfig): SupabaseClient {
  if (supabaseInstance) return supabaseInstance;

  if (!config.SUPABASE_URL || !config.SUPABASE_ANON_KEY) {
    throw new Error("Supabase URL veya Anon Key eksik. .env dosyasını kontrol et.");
  }

  supabaseInstance = createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
  return supabaseInstance;
}

/**
 * Supabase bağlantısını sıfırla (test için).
 */
export function resetSupabase(): void {
  supabaseInstance = null;
}
