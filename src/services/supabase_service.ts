import { getSupabase } from "../utils/supabase.js";
import type { EnvConfig } from "../config/env.js";

// ═══════════════════════════════════════════
// Peskir Supabase Servisi
// Hafıza, görev ve içerik yönetimi
// ═══════════════════════════════════════════

/**
 * Hafızayı Supabase'e kaydet.
 */
export async function saveMemoryToCloud(
  content: string,
  source: string,
  config: EnvConfig,
  category: string = "general",
  importance: number = 5
): Promise<string | null> {
  if (!config.SUPABASE_URL) return null;

  try {
    const supabase = getSupabase(config);
    const { data, error } = await supabase
      .from("memories")
      .insert({ content, source, category, importance })
      .select("id")
      .single();

    if (error) {
      console.error("[SupabaseService] Memory save error:", error.message);
      return null;
    }

    return data?.id || null;
  } catch (err) {
    console.error("[SupabaseService] Memory save exception:", err);
    return null;
  }
}

/**
 * Hafızadan arama yap (full-text search).
 */
export async function searchMemoriesInCloud(
  query: string,
  config: EnvConfig,
  limit: number = 5
): Promise<Array<{ id: string; content: string; source: string; created_at: string }>> {
  if (!config.SUPABASE_URL) return [];

  try {
    const supabase = getSupabase(config);
    const { data, error } = await supabase
      .from("memories")
      .select("id, content, source, created_at")
      .textSearch("content", query, { type: "websearch" })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      // Fallback: basit ILIKE arama
      const { data: fallbackData } = await supabase
        .from("memories")
        .select("id, content, source, created_at")
        .ilike("content", `%${query}%`)
        .order("created_at", { ascending: false })
        .limit(limit);

      return fallbackData || [];
    }

    return data || [];
  } catch (err) {
    console.error("[SupabaseService] Memory search exception:", err);
    return [];
  }
}

/**
 * Konuşma mesajını kaydet.
 */
export async function saveConversation(
  chatId: number,
  role: string,
  content: string,
  config: EnvConfig,
  options?: { toolName?: string; toolCallId?: string; model?: string }
): Promise<void> {
  if (!config.SUPABASE_URL) return;

  try {
    const supabase = getSupabase(config);
    await supabase.from("conversations").insert({
      chat_id: chatId,
      role,
      content: content.substring(0, 10000), // Max 10K karakter
      tool_name: options?.toolName || null,
      tool_call_id: options?.toolCallId || null,
      model: options?.model || null,
    });
  } catch (err) {
    // Sessiz hata — konuşma kaydı kritik değil
    console.error("[SupabaseService] Conversation save error:", err);
  }
}

/**
 * Görev ekle.
 */
export async function createTask(
  title: string,
  config: EnvConfig,
  options?: { description?: string; priority?: string; dueDate?: string; tags?: string[] }
): Promise<string | null> {
  if (!config.SUPABASE_URL) return null;

  try {
    const supabase = getSupabase(config);
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        title,
        description: options?.description || null,
        priority: options?.priority || "normal",
        due_date: options?.dueDate || null,
        tags: options?.tags || [],
      })
      .select("id")
      .single();

    if (error) throw error;
    return data?.id || null;
  } catch (err) {
    console.error("[SupabaseService] Task create error:", err);
    return null;
  }
}

/**
 * Görevleri listele.
 */
export async function listTasks(
  config: EnvConfig,
  status: string = "pending"
): Promise<Array<{ id: string; title: string; priority: string; due_date: string | null; created_at: string }>> {
  if (!config.SUPABASE_URL) return [];

  try {
    const supabase = getSupabase(config);
    const { data, error } = await supabase
      .from("tasks")
      .select("id, title, priority, due_date, created_at")
      .eq("status", status)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return data || [];
  } catch (err) {
    console.error("[SupabaseService] Task list error:", err);
    return [];
  }
}

/**
 * Görev durumunu güncelle.
 */
export async function updateTaskStatus(
  taskId: string,
  status: string,
  config: EnvConfig
): Promise<boolean> {
  if (!config.SUPABASE_URL) return false;

  try {
    const supabase = getSupabase(config);
    const updateData: Record<string, unknown> = { status };
    if (status === "done") {
      updateData.completed_at = new Date().toISOString();
    }

    const { error } = await supabase
      .from("tasks")
      .update(updateData)
      .eq("id", taskId);

    if (error) throw error;
    return true;
  } catch (err) {
    console.error("[SupabaseService] Task update error:", err);
    return false;
  }
}

/**
 * Üretilen içeriği kaydet.
 */
export async function saveGeneratedContent(
  type: string,
  prompt: string,
  config: EnvConfig,
  options?: { resultUrl?: string; resultText?: string; platform?: string; metadata?: Record<string, unknown> }
): Promise<string | null> {
  if (!config.SUPABASE_URL) return null;

  try {
    const supabase = getSupabase(config);
    const { data, error } = await supabase
      .from("generated_content")
      .insert({
        type,
        prompt,
        result_url: options?.resultUrl || null,
        result_text: options?.resultText || null,
        platform: options?.platform || null,
        metadata: options?.metadata || {},
      })
      .select("id")
      .single();

    if (error) throw error;
    return data?.id || null;
  } catch (err) {
    console.error("[SupabaseService] Content save error:", err);
    return null;
  }
}

/**
 * İçerik paylaşıldı olarak işaretle.
 */
export async function markContentAsPosted(
  contentId: string,
  platform: string,
  config: EnvConfig
): Promise<boolean> {
  if (!config.SUPABASE_URL) return false;

  try {
    const supabase = getSupabase(config);
    const { error } = await supabase
      .from("generated_content")
      .update({ posted: true, platform })
      .eq("id", contentId);

    if (error) throw error;
    return true;
  } catch (err) {
    console.error("[SupabaseService] Content mark posted error:", err);
    return false;
  }
}
