import crypto from 'node:crypto';
import { env } from '../config/env.js';
import type { CefrLevel, IVocabWord } from '../models/VocabSet.js';

interface AiProviderConfig {
  id: string;
  label: string;
  endpoint: string;
  apiKey: string;
  model: string;
  supportsJsonMode: boolean;
}

let preferredVocabProviderId: string | null = null;
const vocabCooldownUntil = new Map<string, number>();

function buildUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

function getProviders(preferFast = false): AiProviderConfig[] {
  const list: AiProviderConfig[] = [];

  const xkiroProvider: AiProviderConfig | null = env.XKIRO_API_KEY.trim()
    ? {
        id: `xkiro:${(env.XKIRO_MODEL || 'cohere/command-a').trim()}`,
        label: `Xkiro (${(env.XKIRO_MODEL || 'cohere/command-a').trim()})`,
        endpoint: buildUrl(env.XKIRO_API_BASE || 'https://api.xkiro.com/v1'),
        apiKey: env.XKIRO_API_KEY.trim(),
        model: (env.XKIRO_MODEL || 'cohere/command-a').trim(),
        supportsJsonMode: false,
      }
    : null;

  const siliconProvider: AiProviderConfig | null = env.SILICONFLOW_API_KEY.trim()
    ? {
        id: `siliconflow:${(env.SILICONFLOW_MODEL || 'deepseek-ai/DeepSeek-V3').trim()}`,
        label: `SiliconFlow (${(env.SILICONFLOW_MODEL || 'deepseek-ai/DeepSeek-V3').trim().split('/').pop()})`,
        endpoint: buildUrl(env.SILICONFLOW_API_BASE || 'https://api.siliconflow.com/v1'),
        apiKey: env.SILICONFLOW_API_KEY.trim(),
        model: (env.SILICONFLOW_MODEL || 'deepseek-ai/DeepSeek-V3').trim(),
        supportsJsonMode: true,
      }
    : null;

  if (preferFast) {
    if (xkiroProvider) list.push(xkiroProvider);
    if (siliconProvider) list.push(siliconProvider);
  } else {
    if (siliconProvider) list.push(siliconProvider);
    if (xkiroProvider) list.push(xkiroProvider);
  }

  if (env.DEEPSEEK_API_KEY.trim()) {
    const endpoint = buildUrl(env.DEEPSEEK_API_BASE || 'https://api.deepseek.com');
    const configured = (env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
    list.push({
      id: `deepseek:${configured}`,
      label: `DeepSeek (${configured})`,
      endpoint,
      apiKey: env.DEEPSEEK_API_KEY.trim(),
      model: configured,
      supportsJsonMode: true,
    });
    if (configured !== 'deepseek-chat') {
      list.push({
        id: 'deepseek:deepseek-chat',
        label: 'DeepSeek (deepseek-chat)',
        endpoint,
        apiKey: env.DEEPSEEK_API_KEY.trim(),
        model: 'deepseek-chat',
        supportsJsonMode: true,
      });
    }
  }

  const now = Date.now();
  const active = list.filter((p) => (vocabCooldownUntil.get(p.id) ?? 0) <= now);
  const candidates = active.length > 0 ? active : list;

  if (!preferFast && preferredVocabProviderId) {
    const idx = candidates.findIndex((p) => p.id === preferredVocabProviderId);
    if (idx > 0) {
      const [fav] = candidates.splice(idx, 1);
      candidates.unshift(fav);
    }
  }

  return candidates;
}

function parseJsonLoose(raw: string): unknown {
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first >= 0 && last > first) {
    cleaned = cleaned.slice(first, last + 1);
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    return JSON.parse(cleaned.replace(/,\s*([}\]])/g, '$1'));
  }
}

async function callAiJson(
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 5500,
  preferFast = false
): Promise<{ data: unknown; providerLabel: string }> {
  const providers = getProviders(preferFast);
  if (providers.length === 0) {
    throw new Error('Chưa cấu hình API key AI trên máy chủ.');
  }

  const errs: string[] = [];
  for (const p of providers) {
    try {
      const body: Record<string, unknown> = {
        model: p.model,
        temperature: 0.2,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (p.supportsJsonMode) {
        body.response_format = { type: 'json_object' };
      }

      const res = await fetch(p.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${p.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(70000),
      });

      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        if (res.status === 401 || res.status === 402) {
          vocabCooldownUntil.set(p.id, Date.now() + 5 * 60 * 1000);
        }
        throw new Error(`HTTP ${res.status}: ${errTxt.slice(0, 140)}`);
      }

      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content;
      if (!content?.trim()) throw new Error('Empty AI content');

      preferredVocabProviderId = p.id;
      return { data: parseJsonLoose(content), providerLabel: p.label };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errs.push(`${p.label}: ${msg}`);
      console.warn(`[AI Vocab] ${p.label} failed: ${msg}`);
    }
  }

  throw new Error(`Không thể gọi AI tạo từ vựng: ${errs.join(' | ')}`);
}

const VALID_CEFR = new Set<CefrLevel>(['A1', 'A2', 'B1', 'B2', 'C1']);

interface RawVocabWord {
  term?: string;
  partOfSpeech?: string;
  ipa?: string;
  meaningVi?: string;
  definitionEn?: string;
  example?: string;
  exampleVi?: string;
  collocations?: string[];
  wordFamily?: string[];
  synonyms?: string[];
  level?: string;
}

function normalizeWords(rawList: RawVocabWord[]): IVocabWord[] {
  const seen = new Set<string>();
  const out: IVocabWord[] = [];

  for (const r of rawList) {
    const term = typeof r.term === 'string' ? r.term.trim().replace(/\s+/g, ' ') : '';
    const meaningVi = typeof r.meaningVi === 'string' ? r.meaningVi.trim() : '';
    if (!term || !meaningVi) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const lvlRaw = typeof r.level === 'string' ? r.level.trim().toUpperCase() : 'B1';
    const level: CefrLevel = VALID_CEFR.has(lvlRaw as CefrLevel) ? (lvlRaw as CefrLevel) : 'B1';

    const cleanArr = (arr: unknown, max: number) =>
      Array.isArray(arr)
        ? arr
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter(Boolean)
            .slice(0, max)
        : [];

    out.push({
      id: `w_${crypto.randomBytes(4).toString('hex')}`,
      term: term.slice(0, 120),
      partOfSpeech: (typeof r.partOfSpeech === 'string' && r.partOfSpeech.trim() ? r.partOfSpeech.trim() : 'n').slice(0, 30),
      ipa: (typeof r.ipa === 'string' ? r.ipa.trim() : '').slice(0, 100),
      meaningVi: meaningVi.slice(0, 220),
      definitionEn: (typeof r.definitionEn === 'string' ? r.definitionEn.trim() : '').slice(0, 280),
      example: (typeof r.example === 'string' ? r.example.trim() : '').slice(0, 360),
      exampleVi: (typeof r.exampleVi === 'string' ? r.exampleVi.trim() : '').slice(0, 360),
      collocations: cleanArr(r.collocations, 4),
      wordFamily: cleanArr(r.wordFamily, 4),
      synonyms: cleanArr(r.synonyms, 4),
      level,
    });
  }

  return out;
}

const VOCAB_SYSTEM_PROMPT = `Bạn là biên tập viên từ điển Tiếng Anh (chuẩn Oxford/Cambridge) cho học sinh Việt Nam từ Tiểu học, THCS, THPT Global Success đến IELTS 7.0+.
Hãy trả về DUY NHẤT một JSON object hợp lệ (không giải thích ngoài JSON):
{
  "title": "Tên bộ từ vựng ngắn gọn, thu hút",
  "description": "Mô tả 1 dòng",
  "words": [
    {
      "term": "từ hoặc cụm từ tiếng Anh chính xác",
      "partOfSpeech": "n | v | adj | adv | phr | idiom",
      "ipa": "/phiên âm IPA chuẩn Anh-Anh hoặc Anh-Mỹ/",
      "meaningVi": "Nghĩa tiếng Việt rõ ràng, chính xác",
      "definitionEn": "Short, learner-friendly English definition",
      "example": "Natural English example sentence containing the exact term",
      "exampleVi": "Bản dịch tiếng Việt tự nhiên của câu ví dụ",
      "collocations": ["cụm từ đi kèm 1", "cụm từ đi kèm 2"],
      "wordFamily": ["danh từ (n)", "tính từ (adj)", "trạng từ (adv)"],
      "synonyms": ["từ đồng nghĩa 1", "từ đồng nghĩa 2"],
      "level": "A1 | A2 | B1 | B2 | C1"
    }
  ]
}
Lưu ý:
- Câu ví dụ ("example") BẮT BUỘC phải chứa chính xác từ/cụm từ "term" (hoặc dạng chia cơ bản của nó) để phục vụ bài tập điền từ vào ngữ cảnh.
- Phiên âm IPA chuẩn có dấu gạch chéo /.../.
- Không bịa từ sai chính tả.`;

export async function generateVocabSetWithAi(params: {
  mode: 'word_list' | 'topic';
  input: string;
  gradeLabel: string;
  unitTitle: string;
  count?: number;
}): Promise<{
  title: string;
  description: string;
  words: IVocabWord[];
  providerLabel: string;
}> {
  const desiredCount = Math.max(4, Math.min(25, params.count ?? 12));

  const userPrompt =
    params.mode === 'word_list'
      ? `Trình độ: ${params.gradeLabel} · ${params.unitTitle}.\nHãy tạo thẻ từ vựng chi tiết chuẩn Oxford/Cambridge cho TẤT CẢ các từ/cụm từ sau (giữ đúng từng từ giáo viên cung cấp):\n\n${params.input}`
      : `Trình độ: ${params.gradeLabel} · ${params.unitTitle}.\nChủ đề yêu cầu: "${params.input}".\nHãy tuyển chọn đúng ${desiredCount} từ vựng và cụm từ (collocations) cốt lõi, thực tế, phù hợp trình độ ${params.gradeLabel} và tạo thẻ từ vựng đầy đủ.`;

  const { data, providerLabel } = await callAiJson(VOCAB_SYSTEM_PROMPT, userPrompt, 6000);
  const obj = (data && typeof data === 'object' ? data : {}) as {
    title?: string;
    description?: string;
    words?: RawVocabWord[];
  };

  const words = normalizeWords(Array.isArray(obj.words) ? obj.words : []);
  if (words.length === 0) {
    throw new Error('AI không trả về được danh sách từ vựng hợp lệ.');
  }

  return {
    title:
      (typeof obj.title === 'string' && obj.title.trim()) ||
      `Từ vựng ${params.unitTitle}`,
    description:
      (typeof obj.description === 'string' && obj.description.trim()) ||
      `${words.length} từ vựng trọng tâm · ${params.gradeLabel}`,
    words,
    providerLabel,
  };
}

export async function extractVocabFromExamTextWithAi(params: {
  examTitle: string;
  gradeLabel: string;
  unitTitle: string;
  examText: string;
  count?: number;
}): Promise<{
  title: string;
  description: string;
  words: IVocabWord[];
  providerLabel: string;
}> {
  const desiredCount = Math.max(6, Math.min(20, params.count ?? 14));
  const snippet = params.examText.slice(0, 7000);

  const userPrompt = `Trình độ: ${params.gradeLabel} · ${params.unitTitle}.
Đề thi nguồn: "${params.examTitle}".
Hãy đọc nội dung đoạn văn & câu hỏi của đề thi dưới đây, chọn ra ${desiredCount} từ vựng / cụm từ (collocations, phrasal verbs, academic words) QUAN TRỌNG NHẤT xuất hiện trong đề mà học sinh cần nắm vững trước hoặc sau khi làm đề, rồi tạo bộ thẻ từ vựng chuẩn chi tiết:

---
${snippet}
---`;

  const { data, providerLabel } = await callAiJson(VOCAB_SYSTEM_PROMPT, userPrompt, 6000);
  const obj = (data && typeof data === 'object' ? data : {}) as {
    title?: string;
    description?: string;
    words?: RawVocabWord[];
  };

  const words = normalizeWords(Array.isArray(obj.words) ? obj.words : []);
  if (words.length === 0) {
    throw new Error('AI không trích xuất được từ vựng từ đề thi này.');
  }

  return {
    title: (typeof obj.title === 'string' && obj.title.trim()) || `Từ vựng: ${params.examTitle}`,
    description:
      (typeof obj.description === 'string' && obj.description.trim()) ||
      `Trích lọc ${words.length} từ trọng tâm từ đề "${params.examTitle}"`,
    words,
    providerLabel,
  };
}

export async function lookupSingleWordWithAi(term: string, context?: string): Promise<{
  word: IVocabWord;
  providerLabel: string;
}> {
  const userPrompt = context
    ? `Tra từ điển chi tiết cho từ/cụm từ tiếng Anh: "${term}" (ngữ cảnh xuất hiện: "${context.slice(0, 260)}"). Trả về JSON với mảng "words" chứa đúng 1 phần tử.`
    : `Tra từ điển chi tiết cho từ/cụm từ tiếng Anh: "${term}". Trả về JSON với mảng "words" chứa đúng 1 phần tử.`;

  const { data, providerLabel } = await callAiJson(VOCAB_SYSTEM_PROMPT, userPrompt, 900, true);
  const obj = (data && typeof data === 'object' ? data : {}) as {
    words?: RawVocabWord[];
  };
  const words = normalizeWords(Array.isArray(obj.words) ? obj.words : []);
  if (words.length === 0) {
    throw new Error(`Không tìm thấy nghĩa cho từ "${term}".`);
  }
  return { word: words[0], providerLabel };
}
