-- ══════════════════════════════════════════════════
-- Peskir — Supabase Veritabanı Tabloları
-- Bu SQL'i Supabase Dashboard > SQL Editor'de çalıştır.
-- ══════════════════════════════════════════════════

-- ─── 1. Hafıza (Memories) ───────────────────────
-- Bot'un uzun süreli hafızası — hatırladığı bilgiler
CREATE TABLE IF NOT EXISTS memories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  content TEXT NOT NULL,
  source TEXT DEFAULT 'user',         -- 'user', 'agent', 'agent-action', 'system'
  category TEXT DEFAULT 'general',     -- 'general', 'preference', 'fact', 'task', 'contact'
  importance INTEGER DEFAULT 5,        -- 1-10 arası önem derecesi
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Full-text search için index
CREATE INDEX IF NOT EXISTS idx_memories_content ON memories USING gin(to_tsvector('turkish', content));
CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);

-- ─── 2. Konuşma Geçmişi (Conversations) ────────
-- Telegram sohbet geçmişi — kalıcı olarak saklanır
CREATE TABLE IF NOT EXISTS conversations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  chat_id BIGINT NOT NULL,
  role TEXT NOT NULL,                  -- 'user', 'assistant', 'tool', 'system'
  content TEXT NOT NULL,
  tool_name TEXT,                      -- tool çağrısıysa araç adı
  tool_call_id TEXT,                   -- tool_call ID
  tokens_used INTEGER DEFAULT 0,
  model TEXT,                          -- kullanılan model
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_chat ON conversations(chat_id, created_at DESC);

-- ─── 3. Görevler (Tasks) ────────────────────────
-- Kişisel görev yönetimi — to-do listesi
CREATE TABLE IF NOT EXISTS tasks (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'pending',       -- 'pending', 'in_progress', 'done', 'cancelled'
  priority TEXT DEFAULT 'normal',      -- 'low', 'normal', 'high', 'urgent'
  due_date TIMESTAMPTZ,
  tags TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);

-- ─── 4. Üretilen İçerikler (Generated Content) ──
-- Üretilen görseller, videolar, caption'lar
CREATE TABLE IF NOT EXISTS generated_content (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  type TEXT NOT NULL,                  -- 'image', 'video', 'caption', 'influencer'
  prompt TEXT NOT NULL,
  result_url TEXT,                     -- üretilen içeriğin URL'si
  result_text TEXT,                    -- caption gibi metin içerikleri
  platform TEXT,                       -- paylaşıldıysa hangi platform
  posted BOOLEAN DEFAULT FALSE,
  metadata JSONB DEFAULT '{}',         -- ek bilgiler (aspect_ratio, duration vs.)
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_generated_type ON generated_content(type);
CREATE INDEX IF NOT EXISTS idx_generated_posted ON generated_content(posted);
CREATE INDEX IF NOT EXISTS idx_generated_created ON generated_content(created_at DESC);

-- ─── 5. Row Level Security (RLS) ────────────────
-- Anon key ile güvenli erişim

ALTER TABLE memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE generated_content ENABLE ROW LEVEL SECURITY;

-- Peskir bot service_role veya anon key ile tam erişim
CREATE POLICY "Peskir full access memories" ON memories FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Peskir full access conversations" ON conversations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Peskir full access tasks" ON tasks FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Peskir full access generated_content" ON generated_content FOR ALL USING (true) WITH CHECK (true);

-- ─── 6. Updated_at trigger ──────────────────────
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_memories_updated_at BEFORE UPDATE ON memories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_tasks_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ══════════════════════════════════════════════════
-- ✅ Tüm tablolar hazır! Peskir bağlanmaya hazır.
-- ══════════════════════════════════════════════════
