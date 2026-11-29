import { env } from '../config/env.js';
import type {
  IExamQuestion,
  IExamSection,
  OptionId,
  QuestionType,
} from '../models/Exam.js';

type SkillCategory = IExamQuestion['skill'];

const SECTION_ACCENTS = [
  { hex: '#2F63E0', text: '#FFFFFF' },
  { hex: '#118259', text: '#FFFFFF' },
  { hex: '#FBBD2E', text: '#141414' },
  { hex: '#D13D22', text: '#FFFFFF' },
  { hex: '#7B3FD1', text: '#FFFFFF' },
  { hex: '#1D2355', text: '#FFFFFF' },
];

interface AiProviderConfig {
  id: string;
  label: string;
  endpoint: string;
  apiKey: string;
  model: string;
  supportsJsonMode: boolean;
}

export interface AiParsedExamResult {
  title: string;
  subtitle: string;
  durationMinutes: number;
  sections: IExamSection[];
  questions: IExamQuestion[];
  providerLabel: string;
  detectedAnswerCount: number;
}

// Remember the most recently healthy provider & temporarily skip providers with 401/402 balance/auth errors
let preferredProviderId: string | null = null;
const providerCooldownUntil = new Map<string, number>();

function buildChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

function getConfiguredProviders(): AiProviderConfig[] {
  const list: AiProviderConfig[] = [];

  if (env.SILICONFLOW_API_KEY.trim()) {
    const model = (env.SILICONFLOW_MODEL || 'deepseek-ai/DeepSeek-V3').trim();
    list.push({
      id: `siliconflow:${model}`,
      label: `SiliconFlow (${model.split('/').pop()})`,
      endpoint: buildChatCompletionsUrl(
        env.SILICONFLOW_API_BASE || 'https://api.siliconflow.com/v1'
      ),
      apiKey: env.SILICONFLOW_API_KEY.trim(),
      model,
      supportsJsonMode: true,
    });
  }

  if (env.XKIRO_API_KEY.trim()) {
    const model = (env.XKIRO_MODEL || 'cohere/command-a').trim();
    list.push({
      id: `xkiro:${model}`,
      label: `Xkiro (${model})`,
      endpoint: buildChatCompletionsUrl(env.XKIRO_API_BASE || 'https://api.xkiro.com/v1'),
      apiKey: env.XKIRO_API_KEY.trim(),
      model,
      supportsJsonMode: false,
    });
  }

  if (env.DEEPSEEK_API_KEY.trim()) {
    const endpoint = buildChatCompletionsUrl(env.DEEPSEEK_API_BASE || 'https://api.deepseek.com');
    const configuredModel = (env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
    list.push({
      id: `deepseek:${configuredModel}`,
      label: `DeepSeek (${configuredModel})`,
      endpoint,
      apiKey: env.DEEPSEEK_API_KEY.trim(),
      model: configuredModel,
      supportsJsonMode: true,
    });
    if (configuredModel !== 'deepseek-chat') {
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
  const active = list.filter((p) => (providerCooldownUntil.get(p.id) ?? 0) <= now);
  const candidates = active.length > 0 ? active : list;

  if (preferredProviderId) {
    const idx = candidates.findIndex((p) => p.id === preferredProviderId);
    if (idx > 0) {
      const [fav] = candidates.splice(idx, 1);
      candidates.unshift(fav);
    }
  }

  return candidates;
}

export function hasAiExamProviders(): boolean {
  return getConfiguredProviders().length > 0;
}

const SYSTEM_PROMPT = `Bạn là chuyên gia số hóa và giải đề Tiếng Anh (Tiểu học, THCS, THPT Global Success, Cambridge, IELTS).
Nhiệm vụ của bạn: Đọc nội dung văn bản trích xuất từ file đề (Word, PDF, TXT — kể cả dạng bảng, bài chia động từ, tìm lỗi sai, phát âm/trọng âm, viết lại câu, đọc hiểu, đục lỗ, điền từ, đúng/sai, viết luận) và chuyển thành cấu trúc JSON đề thi chuẩn để tự động điền vào hệ thống LMS.

QUY TẮC BẮT BUỘC:
1. Chỉ trả về DUY NHẤT một JSON object hợp lệ (không giải thích ngoài JSON, không bọc markdown).
2. Trích xuất ĐẦY ĐỦ tất cả các phần và câu hỏi có trong đoạn văn bản được cung cấp, KHÔNG bỏ sót câu nào.
3. Suy luận cẩn thận và điền ĐÁP ÁN ĐÚNG cho MỌI câu hỏi (ưu tiên bảng đáp án có sẵn trong file nếu có; nếu file không có đáp án thì tự giải chính xác) kèm lời giải ngắn gọn bằng tiếng Việt (1-2 câu) trong trường "explanation".
4. Chọn đúng loại câu hỏi ("type") theo từng dạng bài:
   - "MULTIPLE_CHOICE": Trắc nghiệm 1 đáp án đúng (A, B, C, D). Điền "options" và "correctOptionId".
   - "CLOZE_CHOICE": Trắc nghiệm đục lỗ đi kèm đoạn văn ("passage"). Trong đoạn văn thay chỗ trống số N thành "{{blank:N}}".
   - "READING_COMPREHENSION": Câu hỏi đọc hiểu đi kèm đoạn văn ("passage").
   - "SENTENCE_ARRANGEMENT": Sắp xếp câu / hội thoại / lá thư thành thứ tự đúng (A, B, C, D).
   - "MULTIPLE_SELECT": Chọn nhiều đáp án đúng -> điền "correctOptionIds": ["A", "C"].
   - "TRUE_FALSE": Đúng / Sai -> "options": [{"id":"A","text":"True"},{"id":"B","text":"False"}], "correctOptionId": "A" hoặc "B".
   - "FILL_IN_BLANK": Điền từ, chia động từ trong ngoặc, chuyển đổi dạng từ (word form), viết lại câu có đáp án cố định -> "options": [], điền "acceptedAnswers": ["đáp án chuẩn 1", "biến thể chấp nhận được nếu có"].
   - "ESSAY_WRITING": Viết đoạn văn / bài luận / trả lời mở -> "options": [], "points": 2.
5. Nếu bài tập là chia động từ/điền từ/viết lại câu mà không có A/B/C/D, BẮT BUỘC dùng "FILL_IN_BLANK" (kèm "acceptedAnswers") thay vì tự bịa A/B/C/D.
6. "skill" chỉ được chọn 1 trong 5 giá trị: "VOCAB_GRAMMAR", "READING", "LISTENING", "WRITING", "SPEAKING".
7. Với câu có gạch chân (phát âm/trọng âm), giữ nguyên phần ký hiệu hoặc in hoa/ngoặc phần cần xét trong "options".

CẤU TRÚC JSON ĐẦU RA:
{
  "title": "Tên đề thi ngắn gọn (lấy từ tiêu đề file nếu có)",
  "subtitle": "Mô tả ngắn (1 dòng)",
  "durationMinutes": 45,
  "sections": [
    {
      "shortTitle": "Tên ngắn phần (VD: Phonetics, Grammar, Reading 1, Writing)",
      "title": "Section A · Tên đầy đủ phần",
      "instruction": "Yêu cầu của phần bài tập",
      "passage": {
        "title": "Tiêu đề đoạn văn (chỉ có khi phần này dùng chung 1 đoạn đọc / đục lỗ, nếu không thì bỏ trường passage)",
        "style": "editorial",
        "paragraphs": ["Đoạn 1...", "Đoạn 2..."]
      },
      "questions": [
        {
          "type": "MULTIPLE_CHOICE",
          "skill": "VOCAB_GRAMMAR",
          "tag": "Grammar",
          "prompt": "Nội dung câu hỏi đầy đủ",
          "options": [
            {"id": "A", "text": "..."},
            {"id": "B", "text": "..."},
            {"id": "C", "text": "..."},
            {"id": "D", "text": "..."}
          ],
          "correctOptionId": "B",
          "acceptedAnswers": [],
          "explanation": "Giải thích ngắn gọn bằng tiếng Việt vì sao chọn đáp án đúng.",
          "points": 1
        }
      ]
    }
  ]
}`;

function extractJsonObject(rawContent: string): unknown {
  let cleaned = rawContent
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    // Attempt gentle trailing-comma cleanup
    const repaired = cleaned.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(repaired);
  }
}

async function callSingleProvider(
  provider: AiProviderConfig,
  userPrompt: string
): Promise<{ parsed: unknown; providerLabel: string }> {
  const payload: Record<string, unknown> = {
    model: provider.model,
    temperature: 0.1,
    max_tokens: 8000,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
  };

  if (provider.supportsJsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const res = await fetch(provider.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(90000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 402) {
      providerCooldownUntil.set(provider.id, Date.now() + 5 * 60 * 1000);
    }
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new Error('Empty completion content');
  }

  const parsed = extractJsonObject(content);
  return { parsed, providerLabel: provider.label };
}

async function callAiWithFailover(
  userPrompt: string
): Promise<{ parsed: unknown; providerLabel: string }> {
  const providers = getConfiguredProviders();
  if (providers.length === 0) {
    throw new Error('No AI providers configured');
  }

  const errors: string[] = [];
  for (const provider of providers) {
    try {
      const result = await callSingleProvider(provider, userPrompt);
      preferredProviderId = provider.id;
      return result;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.label}: ${reason}`);
      console.warn(`[AI Exam Parser] ${provider.label} failed -> trying next provider. (${reason})`);
    }
  }

  throw new Error(`All AI providers failed: ${errors.join(' | ')}`);
}

const VALID_TYPES = new Set<QuestionType>([
  'CLOZE_CHOICE',
  'SENTENCE_ARRANGEMENT',
  'PASSAGE_COMPLETION',
  'READING_COMPREHENSION',
  'MULTIPLE_CHOICE',
  'MULTIPLE_SELECT',
  'TRUE_FALSE',
  'FILL_IN_BLANK',
  'ESSAY_WRITING',
]);

const VALID_SKILLS = new Set<SkillCategory>([
  'LISTENING',
  'READING',
  'SPEAKING',
  'WRITING',
  'VOCAB_GRAMMAR',
]);

const VALID_OPTION_IDS: OptionId[] = ['A', 'B', 'C', 'D'];

interface RawAiSection {
  shortTitle?: string;
  title?: string;
  instruction?: string;
  passage?: {
    title?: string;
    style?: string;
    paragraphs?: string[];
  } | null;
  questions?: RawAiQuestion[];
}

interface RawAiQuestion {
  type?: string;
  skill?: string;
  tag?: string;
  prompt?: string;
  options?: { id?: string; text?: string }[];
  correctOptionId?: string;
  correctOptionIds?: string[];
  acceptedAnswers?: string[];
  explanation?: string;
  points?: number;
}

interface RawAiPayload {
  title?: string;
  subtitle?: string;
  durationMinutes?: number;
  sections?: RawAiSection[];
  questions?: RawAiQuestion[];
}

function splitLongDocumentIntoChunks(text: string, maxChunkChars = 6500): string[] {
  if (text.length <= maxChunkChars) return [text];

  const paragraphs = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let buf = '';

  for (const para of paragraphs) {
    if (para.length > maxChunkChars) {
      // Split very large single block by lines
      const lines = para.split('\n');
      for (const line of lines) {
        if (buf.length + line.length + 1 > maxChunkChars && buf.trim()) {
          chunks.push(buf.trim());
          buf = '';
        }
        buf = buf ? `${buf}\n${line}` : line;
      }
      continue;
    }

    if (buf.length + para.length + 2 > maxChunkChars && buf.trim()) {
      chunks.push(buf.trim());
      buf = '';
    }
    buf = buf ? `${buf}\n\n${para}` : para;
  }

  if (buf.trim()) chunks.push(buf.trim());
  // Cap at 6 chunks (~39k chars) to keep latency reasonable
  return chunks.slice(0, 6);
}

function normalizeMergedPayloads(
  payloads: RawAiPayload[],
  originalName: string,
  providerLabel: string
): AiParsedExamResult {
  const sections: IExamSection[] = [];
  const questions: IExamQuestion[] = [];
  let runningQId = 1;
  let detectedAnswerCount = 0;

  let detectedTitle = '';
  let detectedSubtitle = '';
  let detectedDuration = 0;

  for (const payload of payloads) {
    if (!detectedTitle && typeof payload.title === 'string' && payload.title.trim()) {
      detectedTitle = payload.title.trim();
    }
    if (!detectedSubtitle && typeof payload.subtitle === 'string' && payload.subtitle.trim()) {
      detectedSubtitle = payload.subtitle.trim();
    }
    if (
      !detectedDuration &&
      typeof payload.durationMinutes === 'number' &&
      payload.durationMinutes >= 5 &&
      payload.durationMinutes <= 180
    ) {
      detectedDuration = Math.round(payload.durationMinutes);
    }

    const rawSections: RawAiSection[] =
      Array.isArray(payload.sections) && payload.sections.length > 0
        ? payload.sections
        : Array.isArray(payload.questions) && payload.questions.length > 0
          ? [{ shortTitle: 'Phần A', title: 'Section A', questions: payload.questions }]
          : [];

    for (const rawSec of rawSections) {
      const rawQs = Array.isArray(rawSec.questions) ? rawSec.questions : [];
      if (rawQs.length === 0) continue;

      const secIdx = sections.length;
      const code = String.fromCharCode(65 + (secIdx % 26));
      const accent = SECTION_ACCENTS[secIdx % SECTION_ACCENTS.length];
      const secQuestionIds: number[] = [];

      for (const rq of rawQs) {
        const prompt = typeof rq.prompt === 'string' ? rq.prompt.trim() : '';
        if (!prompt) continue;

        let qType: QuestionType =
          typeof rq.type === 'string' && VALID_TYPES.has(rq.type.toUpperCase() as QuestionType)
            ? (rq.type.toUpperCase() as QuestionType)
            : 'MULTIPLE_CHOICE';

        const skill: SkillCategory =
          typeof rq.skill === 'string' && VALID_SKILLS.has(rq.skill.toUpperCase() as SkillCategory)
            ? (rq.skill.toUpperCase() as SkillCategory)
            : 'VOCAB_GRAMMAR';

        const rawOpts = Array.isArray(rq.options)
          ? rq.options
              .map((o, idx) => ({
                id: VALID_OPTION_IDS.includes((o?.id || '').toUpperCase() as OptionId)
                  ? ((o.id || '').toUpperCase() as OptionId)
                  : VALID_OPTION_IDS[idx] || 'A',
                text: typeof o?.text === 'string' ? o.text.trim() : '',
              }))
              .filter((o) => o.text.length > 0)
          : [];

        // Deduplicate option IDs
        const uniqueOptsMap = new Map<OptionId, string>();
        for (const opt of rawOpts) {
          if (!uniqueOptsMap.has(opt.id)) uniqueOptsMap.set(opt.id, opt.text);
        }

        // Auto-correct type if options are missing on an MCQ
        if (
          qType !== 'FILL_IN_BLANK' &&
          qType !== 'ESSAY_WRITING' &&
          qType !== 'TRUE_FALSE' &&
          uniqueOptsMap.size < 2
        ) {
          const hasAccepted =
            Array.isArray(rq.acceptedAnswers) &&
            rq.acceptedAnswers.some((a) => typeof a === 'string' && a.trim().length > 0);
          qType = hasAccepted ? 'FILL_IN_BLANK' : 'ESSAY_WRITING';
        }

        const qId = runningQId++;
        const points =
          typeof rq.points === 'number' && rq.points > 0 && rq.points <= 20
            ? Math.round(rq.points * 10) / 10
            : qType === 'ESSAY_WRITING'
              ? 2
              : 1;
        const explanation = typeof rq.explanation === 'string' ? rq.explanation.trim() : '';
        const tag =
          typeof rq.tag === 'string' && rq.tag.trim()
            ? rq.tag.trim().slice(0, 60)
            : (rawSec.shortTitle?.trim() || 'General').slice(0, 60);

        if (qType === 'ESSAY_WRITING') {
          questions.push({
            id: qId,
            sectionId: code,
            type: 'ESSAY_WRITING',
            skill: 'WRITING',
            tag,
            prompt,
            options: [],
            explanation,
            points,
            verified: true,
          });
          secQuestionIds.push(qId);
          detectedAnswerCount++;
          continue;
        }

        if (qType === 'FILL_IN_BLANK') {
          const accepted = Array.isArray(rq.acceptedAnswers)
            ? rq.acceptedAnswers
                .map((a) => (typeof a === 'string' ? a.trim() : ''))
                .filter(Boolean)
            : [];
          const hasAns = accepted.length > 0;
          if (hasAns) detectedAnswerCount++;
          questions.push({
            id: qId,
            sectionId: code,
            type: 'FILL_IN_BLANK',
            skill,
            tag,
            prompt,
            options: [],
            acceptedAnswers: hasAns ? accepted : ['(Giáo viên điền đáp án)'],
            explanation,
            points,
            verified: hasAns,
          });
          secQuestionIds.push(qId);
          continue;
        }

        if (qType === 'TRUE_FALSE') {
          const options: { id: OptionId; text: string }[] = [
            { id: 'A', text: uniqueOptsMap.get('A') || 'True' },
            { id: 'B', text: uniqueOptsMap.get('B') || 'False' },
          ];
          const rawCorr = (rq.correctOptionId || '').toUpperCase();
          const correctOptionId: OptionId = rawCorr === 'B' || rawCorr === 'F' || rawCorr === 'FALSE' ? 'B' : 'A';
          detectedAnswerCount++;
          questions.push({
            id: qId,
            sectionId: code,
            type: 'TRUE_FALSE',
            skill,
            tag,
            prompt,
            options,
            correctOptionId,
            explanation,
            points,
            verified: true,
          });
          secQuestionIds.push(qId);
          continue;
        }

        // Multiple-choice / Cloze / Arrangement / Reading / Multiple-Select
        const options = Array.from(uniqueOptsMap.entries())
          .sort((a, b) => VALID_OPTION_IDS.indexOf(a[0]) - VALID_OPTION_IDS.indexOf(b[0]))
          .map(([id, text]) => ({ id, text }));
        const validIds = new Set(options.map((o) => o.id));

        if (qType === 'MULTIPLE_SELECT') {
          const corrList = (Array.isArray(rq.correctOptionIds) ? rq.correctOptionIds : [])
            .map((x) => String(x).toUpperCase() as OptionId)
            .filter((x) => validIds.has(x));
          const finalList: OptionId[] = corrList.length > 0 ? [...new Set(corrList)] : [options[0].id];
          if (corrList.length > 0) detectedAnswerCount++;
          questions.push({
            id: qId,
            sectionId: code,
            type: 'MULTIPLE_SELECT',
            skill,
            tag,
            prompt,
            options,
            correctOptionIds: finalList,
            explanation,
            points,
            verified: corrList.length > 0,
          });
          secQuestionIds.push(qId);
          continue;
        }

        const rawCorr = (rq.correctOptionId || '').toUpperCase() as OptionId;
        const hasValidCorr = validIds.has(rawCorr);
        if (hasValidCorr) detectedAnswerCount++;
        questions.push({
          id: qId,
          sectionId: code,
          type: qType,
          skill,
          tag,
          prompt,
          options,
          correctOptionId: hasValidCorr ? rawCorr : options[0].id,
          explanation,
          points,
          verified: hasValidCorr,
        });
        secQuestionIds.push(qId);
      }

      if (secQuestionIds.length === 0) continue;

      let passage: IExamSection['passage'] | undefined;
      if (rawSec.passage && Array.isArray(rawSec.passage.paragraphs)) {
        const cleanParas = rawSec.passage.paragraphs
          .map((p) => (typeof p === 'string' ? p.trim() : ''))
          .filter(Boolean);
        if (cleanParas.length > 0) {
          const styleRaw = rawSec.passage.style || 'editorial';
          const style = (
            ['advertisement', 'leaflet', 'editorial', 'academic'].includes(styleRaw)
              ? styleRaw
              : 'editorial'
          ) as 'advertisement' | 'leaflet' | 'editorial' | 'academic';
          passage = {
            title: rawSec.passage.title?.trim() || `Passage ${code}`,
            style,
            paragraphs: cleanParas,
          };
        }
      }

      const shortTitle = (rawSec.shortTitle?.trim() || `Phần ${code}`).slice(0, 50);
      sections.push({
        id: code,
        code,
        shortTitle,
        title: (rawSec.title?.trim() || `Section ${code} · ${shortTitle}`).slice(0, 140),
        instruction:
          rawSec.instruction?.trim() ||
          'Read carefully and complete all questions in this section.',
        accentHex: accent.hex,
        accentTextHex: accent.text,
        passage,
        questionIds: secQuestionIds,
      });
    }
  }

  if (questions.length === 0 || sections.length === 0) {
    throw new Error('AI returned zero valid questions');
  }

  const baseName = originalName.replace(/\.(pdf|docx|doc|txt|md|rtf)$/i, '').trim();
  const durationMinutes =
    detectedDuration || (questions.length >= 35 ? 50 : Math.max(15, Math.min(90, questions.length * 2)));

  return {
    title: (detectedTitle || baseName || 'Đề thi nhập từ file').slice(0, 150),
    subtitle: (
      detectedSubtitle || `Tự động tách bằng AI từ ${originalName} (${sections.length} phần · ${questions.length} câu)`
    ).slice(0, 230),
    durationMinutes,
    sections,
    questions,
    providerLabel,
    detectedAnswerCount,
  };
}

export async function parseExamTextWithAi(params: {
  rawText: string;
  originalName: string;
  fileTypeLabel: string;
}): Promise<AiParsedExamResult> {
  const cleaned = params.rawText
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const chunks = splitLongDocumentIntoChunks(cleaned, 6500);
  const parsedPayloads: RawAiPayload[] = [];
  let usedProviderLabel = 'AI';

  for (let i = 0; i < chunks.length; i++) {
    const chunkHeader =
      chunks.length > 1
        ? `Đây là phần ${i + 1}/${chunks.length} của file đề "${params.originalName}" (${params.fileTypeLabel}). Hãy trích xuất đầy đủ các phần và câu hỏi nằm trong đoạn này và giải đáp án chính xác:`
        : `Hãy đọc toàn bộ nội dung file đề "${params.originalName}" (${params.fileTypeLabel}) sau đây, phân tách đúng phần/đoạn văn/câu hỏi và tự giải đáp án + lời giải tiếng Việt:`;

    const userPrompt = `${chunkHeader}\n\n---\n${chunks[i]}\n---`;
    const { parsed, providerLabel } = await callAiWithFailover(userPrompt);
    usedProviderLabel = providerLabel;
    if (parsed && typeof parsed === 'object') {
      parsedPayloads.push(parsed as RawAiPayload);
    }
  }

  return normalizeMergedPayloads(parsedPayloads, params.originalName, usedProviderLabel);
}
