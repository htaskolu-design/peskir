import type { MemoryManager } from "../memory/index.js";
import type { EnvConfig } from "../config/env.js";
import { isToolAllowed, sanitizeForLog } from "../mcp/guard.js";
import { getEventsForDate, formatEventsAsText } from "../mcp/calendar.js";
import { generateFluxImage } from "../mcp/image.js";
import { postToSocialMedia } from "../mcp/social.js";
import { generateVideo } from "../mcp/video.js";
import { generateCaption, generateVideoPrompt } from "../mcp/caption.js";
import { generateInfluencer } from "../mcp/influencer.js";
import {
  saveMemoryToCloud,
  searchMemoriesInCloud,
  createTask,
  listTasks as listTasksFromCloud,
  updateTaskStatus,
  saveGeneratedContent,
} from "../services/supabase_service.js";

/**
 * Tool tanımları — Claude'un kullanabileceği araçlar.
 */
export interface ToolResult {
  name: string;
  result: string;
}

export const toolDefinitions = [
  {
    name: "get_current_time" as const,
    description:
      "Şu anki tarih ve saati döner. Kullanıcı saati veya tarihi sorduğunda kullan.",
    input_schema: {
      type: "object" as const,
      properties: {},
      required: [] as string[],
    },
  },
  {
    name: "remember_fact" as const,
    description:
      "Kullanıcı hakkında önemli bir bilgiyi hafızaya kaydeder. Kullanıcının ismi, tercihleri, alışkanlıkları gibi bilgileri saklamak için kullan.",
    input_schema: {
      type: "object" as const,
      properties: {
        content: {
          type: "string" as const,
          description: "Hatırlanacak bilgi veya gerçek.",
        },
      },
      required: ["content"],
    },
  },
  {
    name: "recall_memories" as const,
    description:
      "Hafızadan ilgili anıları arar. Kullanıcının daha önce söylediği şeyleri hatırlamak için kullan.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string" as const,
          description: "Aranacak konu veya anahtar kelimeler.",
        },
        top_k: {
          type: "number" as const,
          description: "Döndürülecek maksimum sonuç sayısı (varsayılan: 3).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_calendar_events" as const,
    description:
      "Google Calendar'dan belirli bir tarihteki etkinlikleri getirir. Salt okunur — sadece okuma yapar, etkinlik oluşturmaz. Kullanıcı takvimini veya programını sorduğunda kullan.",
    input_schema: {
      type: "object" as const,
      properties: {
        date: {
          type: "string" as const,
          description:
            "Etkinliklerin sorgulanacağı tarih (YYYY-MM-DD formatında). Örn: 2026-02-23",
        },
      },
      required: ["date"],
    },
  },
  {
    name: "generate_image" as const,
    description:
      "Yapay zeka (Flux.1) kullanarak yeni bir görsel üretir. Sosyal medya paylaşımları, içerik görselleri veya sanatsal talepler için kullan. Maliyet: ~$0.003/görsel.",
    input_schema: {
      type: "object" as const,
      properties: {
        prompt: {
          type: "string" as const,
          description: "Üretilecek görselin detaylı açıklaması (İngilizce daha iyi sonuç verir).",
        },
      },
      required: ["prompt"],
    },
  },
  {
    name: "post_to_social" as const,
    description:
      "Instagram, TikTok, Twitter gibi sosyal medya platformlarında paylaşım yapar. Görsel URL'si ve metin (caption) alır. LIME Social API'sini kullanır.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: {
          type: "string" as const,
          description: "Paylaşım açıklaması (caption).",
        },
        mediaUrl: {
          type: "string" as const,
          description: "Paylaşılacak görsel veya video URL'si (opsiyonel).",
        },
        platforms: {
          type: "array" as const,
          items: {
            type: "string" as const,
            enum: ["instagram", "tiktok", "x", "linkedin", "facebook"],
          },
          description: "Paylaşım yapılacak platformlar listesi.",
        },
        usernames: {
          type: "array" as const,
          items: {
            type: "string" as const,
          },
          description: "Platform sırasıyla kullanılacak kullanıcı adları.",
        },
      },
      required: ["title", "platforms", "usernames"],
    },
  },

  // ═══════════════════════════════════════════
  // FAZ 1: Yeni Araçlar
  // ═══════════════════════════════════════════

  {
    name: "generate_video" as const,
    description:
      "Yapay zeka ile video üretir (Kling AI). Text-to-video veya image-to-video destekler. Sosyal medya reels, tanıtım videoları için kullan. Süre: ~60-120 saniye. Maliyet: ~$0.05/video.",
    input_schema: {
      type: "object" as const,
      properties: {
        prompt: {
          type: "string" as const,
          description: "Video için detaylı açıklama. Türkçe verilirse otomatik optimize edilir. İngilizce tercih edilir.",
        },
        imageUrl: {
          type: "string" as const,
          description: "Opsiyonel: Image-to-video modu için kaynak görsel URL'si. Gönderilirse görselden video üretilir.",
        },
        aspectRatio: {
          type: "string" as const,
          enum: ["16:9", "9:16", "1:1"],
          description: "Video en-boy oranı. 9:16 = Reels/TikTok dikey, 16:9 = YouTube yatay, 1:1 = kare. Varsayılan: 16:9",
        },
        duration: {
          type: "number" as const,
          description: "Video süresi saniye cinsinden (5 veya 10). Varsayılan: 5",
        },
        autoOptimizePrompt: {
          type: "boolean" as const,
          description: "true ise prompt'u önce LLM ile sinematik İngilizce prompt'a çevirir. Varsayılan: true",
        },
      },
      required: ["prompt"],
    },
  },
  {
    name: "generate_caption" as const,
    description:
      "Verilen konu/başlık için sosyal medya caption'ı (açıklama metni) üretir. Platform'a özel optimize eder (Instagram, TikTok, X vb.). Hashtag ve emoji dahil. Paylaşım yapmadan önce bu araçla caption üret.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: {
          type: "string" as const,
          description: "Caption üretilecek konu veya başlık.",
        },
        platform: {
          type: "string" as const,
          enum: ["instagram", "tiktok", "x", "linkedin", "facebook"],
          description: "Hedef platform. Varsayılan: instagram",
        },
        tone: {
          type: "string" as const,
          enum: ["professional", "casual", "funny", "inspiring"],
          description: "Caption tonu. Varsayılan: professional",
        },
        clientContext: {
          type: "string" as const,
          description: "Opsiyonel: Marka/müşteri bağlamı. Daha hedefli caption üretmek için.",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "generate_influencer" as const,
    description:
      "Yapay zeka ile AI influencer görseli üretir (Flux Pro). Gerçekçi insan yüzleri, moda, ürün tanıtımı gibi görseller için kullan. Üretilen görsel sosyal medyada paylaşılabilir. Maliyet: ~$0.05/görsel.",
    input_schema: {
      type: "object" as const,
      properties: {
        prompt: {
          type: "string" as const,
          description: "Influencer görselinin detaylı açıklaması. Kıyafet, poz, mekan, ışık gibi detaylar ekle. İngilizce tercih edilir.",
        },
        aspectRatio: {
          type: "string" as const,
          enum: ["1:1", "9:16", "16:9", "4:3"],
          description: "Görsel en-boy oranı. 9:16 = story/reels dikey, 1:1 = kare post. Varsayılan: 1:1",
        },
        model: {
          type: "string" as const,
          enum: ["flux-pro", "flux-schnell"],
          description: "AI model. flux-pro = yüksek kalite (yavaş), flux-schnell = hızlı (düşük maliyet). Varsayılan: flux-pro",
        },
      },
      required: ["prompt"],
    },
  },

  // ═══════════════════════════════════════════
  // Supabase Araçları — Görev & Bulut Hafıza
  // ═══════════════════════════════════════════

  {
    name: "manage_task" as const,
    description:
      "Kişisel görev (to-do) yönetimi. Yeni görev ekler veya mevcut görevin durumunu günceller. Supabase veritabanında saklanır.",
    input_schema: {
      type: "object" as const,
      properties: {
        action: {
          type: "string" as const,
          enum: ["create", "complete", "cancel"],
          description: "Yapılacak işlem: create = yeni görev, complete = görev tamamla, cancel = iptal et.",
        },
        title: {
          type: "string" as const,
          description: "Görev başlığı (create için gerekli).",
        },
        description: {
          type: "string" as const,
          description: "Görev açıklaması (opsiyonel).",
        },
        priority: {
          type: "string" as const,
          enum: ["low", "normal", "high", "urgent"],
          description: "Öncelik seviyesi. Varsayılan: normal",
        },
        dueDate: {
          type: "string" as const,
          description: "Son tarih (ISO 8601 formatında, opsiyonel).",
        },
        taskId: {
          type: "string" as const,
          description: "Mevcut görevin ID'si (complete/cancel için gerekli).",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "list_tasks" as const,
    description:
      "Görev listesini getirir. Bekleyen, devam eden veya tamamlanmış görevleri filtreleyerek listeler.",
    input_schema: {
      type: "object" as const,
      properties: {
        status: {
          type: "string" as const,
          enum: ["pending", "in_progress", "done", "cancelled"],
          description: "Filtrelenecek görev durumu. Varsayılan: pending",
        },
      },
      required: [] as string[],
    },
  },
  {
    name: "search_cloud_memories" as const,
    description:
      "Bulut hafızasında (Supabase) arama yapar. Lokal SQLite hafızasının yanı sıra buluttaki kalıcı hatıraları da arar.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string" as const,
          description: "Aranacak konu veya anahtar kelimeler.",
        },
        limit: {
          type: "number" as const,
          description: "Maksimum sonuç sayısı (varsayılan: 5).",
        },
      },
      required: ["query"],
    },
  },
];

/**
 * Tool çağrısını çalıştırır.
 */
export async function executeTool(
  name: string,
  input: unknown,
  memory: MemoryManager,
  config: EnvConfig
): Promise<string> {
  // Allowlist kontrolü
  if (!isToolAllowed(name)) {
    console.warn(sanitizeForLog("BLOCKED_TOOL", { name }));
    return `⛔ Bu araç kullanılamaz: ${name}`;
  }

  const params = input as Record<string, unknown>;

  switch (name) {
    case "get_current_time":
      return new Date().toLocaleString("tr-TR", {
        timeZone: "Europe/Istanbul",
        dateStyle: "full",
        timeStyle: "long",
      });

    case "remember_fact": {
      const content = params.content as string;
      if (!content) return "Hata: content parametresi gerekli.";
      const id = memory.remember(content, "agent");
      // Buluta da senkronize et
      saveMemoryToCloud(content, "agent", config).catch(() => {});
      return `Hafızaya kaydedildi (ID: ${id}): "${content}"`;
    }

    case "recall_memories": {
      const query = params.query as string;
      if (!query) return "Hata: query parametresi gerekli.";
      const topK = (params.top_k as number) || 3;
      const results = memory.recall(query, topK);
      if (results.length === 0) {
        return "Hafızada bu konuyla ilgili kayıt bulunamadı.";
      }
      return results
        .map((r, i) => `${i + 1}. [${r.created_at}] ${r.content}`)
        .join("\n");
    }

    case "get_calendar_events": {
      const date = params.date as string;
      if (!date) return "Hata: date parametresi gerekli (YYYY-MM-DD).";

      if (!config.GOOGLE_SERVICE_ACCOUNT_KEY_PATH) {
        return "⚠️ Google Calendar yapılandırılmamış. GOOGLE_SERVICE_ACCOUNT_KEY_PATH ayarla.";
      }

      try {
        const events = await getEventsForDate(date, {
          serviceAccountKeyPath: config.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
          calendarId: config.GOOGLE_CALENDAR_ID,
        });
        return formatEventsAsText(events);
      } catch (error) {
        console.error(sanitizeForLog("CALENDAR_ERROR", { date, error: String(error) }));
        return "❌ Takvim etkinlikleri alınırken bir hata oluştu.";
      }
    }

    case "generate_image": {
      const prompt = params.prompt as string;
      if (!prompt) return "Hata: prompt parametresi gerekli.";

      if (!config.REPLICATE_API_TOKEN) {
        return "⚠️ Görsel üretme yapılandırılmamış. REPLICATE_API_TOKEN ayarla.";
      }

      try {
        const imageUrl = await generateFluxImage(prompt, config.REPLICATE_API_TOKEN);
        // KRİTİK: Üretilen her şeyi kalıcı hafızaya çak!
        memory.remember(`[ÜRETİLDİ] Görsel İstemi: ${prompt} | URL: ${imageUrl}`, "agent-action");
        // Supabase'e de kaydet
        saveGeneratedContent("image", prompt, config, { resultUrl: imageUrl }).catch(() => {});
        return `✅ Görsel başarıyla üretildi!\n🔗 URL: ${imageUrl}\n\nNot: Bu görseli hafızama kaydettim, istediğin zaman "paylaş" diyebilirsin.`;
      } catch (error) {
        console.error(sanitizeForLog("IMAGE_GENERATION_ERROR", { prompt, error: String(error) }));
        return "❌ Görsel üretilirken bir hata oluştu. Replicate bakiyenizi veya API anahtarınızı kontrol edin.";
      }
    }

    case "post_to_social": {
      const { title, mediaUrl, platforms, usernames } = params as any;

      if (!config.LIME_SOCIAL_API_KEY) {
        return "⚠️ Sosyal medya paylaşımı yapılandırılmamış. LIME_SOCIAL_API_KEY ayarla.";
      }

      const accounts = platforms.map((p: string, i: number) => ({
        platform: p,
        username: usernames[i]
      }));

      try {
        const result = await postToSocialMedia({ title, mediaUrl, accounts }, config.LIME_SOCIAL_API_KEY);
        memory.remember(`Sosyal medyada paylaşıldı: "${title}" (${platforms.join(", ")})`, "agent-action");
        return `✅ Paylaşım başarıyla gönderildi!\nSonuç: ${JSON.stringify(result)}`;
      } catch (error) {
        console.error(sanitizeForLog("SOCIAL_POST_ERROR", { title, error: String(error) }));
        return `❌ Paylaşım sırasında hata oluştu: ${String(error)}`;
      }
    }

    // ═══════════════════════════════════════════
    // FAZ 1: Yeni Tool'lar
    // ═══════════════════════════════════════════

    case "generate_video": {
      let prompt = params.prompt as string;
      if (!prompt) return "Hata: prompt parametresi gerekli.";

      if (!config.FAL_API_KEY) {
        return "⚠️ Video üretme yapılandırılmamış. FAL_API_KEY ayarla.";
      }

      try {
        // Auto-optimize: Türkçe veya kısa prompt'u sinematik İngilizce'ye çevir
        const autoOptimize = params.autoOptimizePrompt !== false;
        if (autoOptimize && config.MODEL_API_KEY) {
          console.log("🎬 Video prompt optimize ediliyor...");
          const optimizedPrompt = await generateVideoPrompt(prompt, config.MODEL_API_KEY, config.MODEL_NAME);
          console.log(`📝 Orijinal: "${prompt.substring(0, 50)}..." → Optimize: "${optimizedPrompt.substring(0, 50)}..."`);
          prompt = optimizedPrompt;
        }

        console.log("🎬 Video üretimi başlıyor...");
        const result = await generateVideo(
          {
            prompt,
            imageUrl: params.imageUrl as string | undefined,
            aspectRatio: (params.aspectRatio as string) || "16:9",
            duration: (params.duration as number) || 5,
          },
          config.FAL_API_KEY
        );

        if (!result.videoUrl) {
          return `❌ Video üretilemedi: ${result.error || "Bilinmeyen hata"}`;
        }

        memory.remember(`[ÜRETİLDİ] Video İstemi: ${params.prompt} | URL: ${result.videoUrl}`, "agent-action");
        saveGeneratedContent("video", String(params.prompt), config, { resultUrl: result.videoUrl }).catch(() => {});
        return `✅ Video başarıyla üretildi! 🎬\n🔗 URL: ${result.videoUrl}\n\nBu videoyu hafızama kaydettim. Paylaşmamı ister misin?`;
      } catch (error) {
        console.error(sanitizeForLog("VIDEO_GENERATION_ERROR", { prompt, error: String(error) }));
        return `❌ Video üretilirken hata oluştu: ${String(error)}`;
      }
    }

    case "generate_caption": {
      const title = params.title as string;
      if (!title) return "Hata: title parametresi gerekli.";

      try {
        console.log("✍️ Caption üretiliyor...");
        const caption = await generateCaption(
          {
            title,
            platform: (params.platform as string) || "instagram",
            clientContext: params.clientContext as string | undefined,
            tone: (params.tone as "professional" | "casual" | "funny" | "inspiring") || "professional",
          },
          config.MODEL_API_KEY,
          config.MODEL_NAME
        );

        memory.remember(`Caption üretildi (${(params.platform as string) || "instagram"}): "${title}"`, "agent-action");
        return `✅ Caption üretildi! ✍️\n\n${caption}`;
      } catch (error) {
        console.error(sanitizeForLog("CAPTION_GENERATION_ERROR", { title, error: String(error) }));
        return `❌ Caption üretilirken hata oluştu: ${String(error)}`;
      }
    }

    case "generate_influencer": {
      const prompt = params.prompt as string;
      if (!prompt) return "Hata: prompt parametresi gerekli.";

      if (!config.FAL_API_KEY) {
        return "⚠️ Influencer üretme yapılandırılmamış. FAL_API_KEY ayarla.";
      }

      try {
        console.log("🤖 AI Influencer üretiliyor...");
        const result = await generateInfluencer(
          {
            prompt,
            aspectRatio: (params.aspectRatio as "1:1" | "9:16" | "16:9" | "4:3") || "1:1",
            model: (params.model as "flux-pro" | "flux-schnell") || "flux-pro",
          },
          config.FAL_API_KEY
        );

        if (!result.success || !result.imageUrl) {
          return `❌ Influencer görseli üretilemedi: ${result.error || "Bilinmeyen hata"}`;
        }

        memory.remember(`AI Influencer görseli üretildi: "${prompt.substring(0, 50)}..." - URL: ${result.imageUrl}`, "agent-action");
        return `✅ AI Influencer görseli üretildi! 🤖\n🔗 URL: ${result.imageUrl}\n🎲 Seed: ${result.seed}\n📐 Format: ${(params.aspectRatio as string) || "1:1"}\n\nBu görseli sosyal medyada paylaşmak ister misin?`;
      } catch (error) {
        console.error(sanitizeForLog("INFLUENCER_GENERATION_ERROR", { prompt, error: String(error) }));
        return `❌ Influencer görseli üretilirken hata oluştu: ${String(error)}`;
      }
    }

    // ═══════════════════════════════════════════
    // Supabase Tool'ları
    // ═══════════════════════════════════════════

    case "manage_task": {
      const action = params.action as string;
      if (!config.SUPABASE_URL) return "⚠️ Supabase yapılandırılmamış. Görev yönetimi için SUPABASE_URL gerekli.";

      if (action === "create") {
        const title = params.title as string;
        if (!title) return "Hata: Görev başlığı (title) gerekli.";
        const taskId = await createTask(title, config, {
          description: params.description as string | undefined,
          priority: (params.priority as string) || "normal",
          dueDate: params.dueDate as string | undefined,
        });
        if (!taskId) return "❌ Görev oluşturulamadı.";
        memory.remember(`Görev oluşturuldu: "${title}" (ID: ${taskId})`, "agent-action");
        return `✅ Görev oluşturuldu!\n📋 Başlık: ${title}\n🆔 ID: ${taskId}\n⚡ Öncelik: ${(params.priority as string) || "normal"}`;
      }

      if (action === "complete" || action === "cancel") {
        const taskId = params.taskId as string;
        if (!taskId) return "Hata: Görev ID'si (taskId) gerekli.";
        const status = action === "complete" ? "done" : "cancelled";
        const success = await updateTaskStatus(taskId, status, config);
        if (!success) return "❌ Görev güncellenemedi.";
        return `✅ Görev ${action === "complete" ? "tamamlandı ✔️" : "iptal edildi 🚫"} (ID: ${taskId})`;
      }

      return "Hata: Geçersiz action. create, complete veya cancel kullan.";
    }

    case "list_tasks": {
      if (!config.SUPABASE_URL) return "⚠️ Supabase yapılandırılmamış.";
      const status = (params.status as string) || "pending";
      const tasks = await listTasksFromCloud(config, status);
      if (tasks.length === 0) return `📋 ${status} durumunda görev bulunamadı.`;
      const taskList = tasks.map((t, i) => {
        const due = t.due_date ? ` | 📅 ${new Date(t.due_date).toLocaleDateString("tr-TR")}` : "";
        return `${i + 1}. [${t.priority}] ${t.title}${due}\n   🆔 ${t.id}`;
      }).join("\n");
      return `📋 Görevler (${status}):\n\n${taskList}`;
    }

    case "search_cloud_memories": {
      if (!config.SUPABASE_URL) return "⚠️ Supabase yapılandırılmamış.";
      const query = params.query as string;
      if (!query) return "Hata: query parametresi gerekli.";
      const limit = (params.limit as number) || 5;
      const results = await searchMemoriesInCloud(query, config, limit);
      if (results.length === 0) return "☁️ Bulut hafızasında bu konuyla ilgili kayıt bulunamadı.";
      return results
        .map((r, i) => `${i + 1}. [${new Date(r.created_at).toLocaleDateString("tr-TR")}] ${r.content}`)
        .join("\n");
    }

    default:
      return `Bilinmeyen tool: ${name}`;
  }
}
