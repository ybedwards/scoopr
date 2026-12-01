import "server-only";

import { createClient } from "@supabase/supabase-js";

import { supabaseEnv } from "./env";

/**
 * Server-only client that bypasses row rules, for Checkr's webhook (no signed-in user).
 * Needs SUPABASE_SECRET_KEY (Supabase > Project Settings > API Keys > Secret key) in Vercel.
 */
export function createServiceClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY is missing");
  return createClient(supabaseEnv().url, secret, { auth: { persistSession: false } });
}
