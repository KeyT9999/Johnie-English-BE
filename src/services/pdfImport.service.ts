import path from 'node:path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import WordExtractor from 'word-extractor';
import type { IExamQuestion, IExamSection, OptionId } from '../models/Exam.js';
import { HttpError } from '../middlewares/error.middleware.js';
import { hasAiExamProviders, parseExamTextWithAi } from './aiExamParser.service.js';

const SECTION_ACCENTS = [
  { hex: '#2F63E0', text: '#FFFFFF' },
  { hex: '#118259', text: '#FFFFFF' },
  { hex: '#FBBD2E', text: '#141414' },
  { hex: '#D13D22', text: '#FFFFFF' },
  { hex: '#7B3FD1', text: '#FFFFFF' },
  { hex: '#1D2355', text: '#FFFFFF' },
];

export const SUPPORTED_EXAM_EXTENSIONS = ['.pdf', '.docx', '.doc', '.txt', '.md', '.rtf'] as const;

export interface ParsedExamDraft {
  title: string;
  subtitle: string;
  sourceFile: string;
  sourcePages: number;
  durationMinutes: number;
  sections: IExamSection[];
  questions: IExamQuestion[];
  parserNote: string;
  detectedAnswerCount: number;
}

export type ParsedPdfExamDraft = ParsedExamDraft;

interface ExtractedDocument {
  pageCount: number;
  text: string;
  formattedAnswerHints: Map<number, OptionId>;
  fileTypeLabel: string;
}

/**
 * Strip basic RTF control words so .rtf documents can be parsed cleanly.
 */
function stripRtf(raw: string): string {
  return raw
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, ' ')
    .replace(/\\'[0-9a-fA-F]{2}/g, '')
    .replace(/\\u(-?\d+)\??/g, (_, code: string) => {
      const num = Number(code);
      return String.fromCharCode(num < 0 ? num + 65536 : num);
    })
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\r/g, '');
}

/**
 * Inspect DOCX HTML for teachers who underline or bold the correct option letter (e.g. <u>A.</u> or <strong>A.</strong>)
 */
function detectDocxFormattedAnswerHints(html: string): Map<number, OptionId> {
  const hints = new Map<number, OptionId>();
  const qBlocks = html.split(/(?=(?:Question|Câu)\s+\d+\s*[:.])/gi);
  for (const block of qBlocks) {
    const qm = block.match(/^(?:Question|Câu)\s+(\d+)\s*[:.]/i);
    if (!qm) continue;
    const qNum = Number(qm[1]);
    // Look for <u>A.</u> or <u>A</u> or <strong><u>A.</u></strong>
    const uMatch = block.match(/<u>\s*(?:<[^>]+>\s*)*([A-D])\s*[.)]?\s*(?:<\/[^>]+>\s*)*<\/u>/i);
    if (uMatch) {
      hints.set(qNum, uMatch[1].toUpperCase() as OptionId);
    }
  }
  return hints;
}

async function extractTextFromBuffer(buffer: Buffer, originalName: string): Promise<ExtractedDocument> {
  const ext = path.extname(originalName).toLowerCase();

  // 1. PDF (pure Node.js via pdf-parse v2)
  if (ext === '.pdf' || (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-')) {
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new HttpError(400, 'File tải lên không đúng định dạng PDF hợp lệ.', 'INVALID_PDF_FILE');
    }
    const parser = new PDFParse({ data: buffer });
    try {
      const res = await parser.getText();
      // Remove pdf-parse page footer markers like "-- 1 of 8 --"
      const cleanedText = (res.text || '').replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gim, '');
      return {
        pageCount: Math.max(1, res.total || 1),
        text: cleanedText,
        formattedAnswerHints: new Map(),
        fileTypeLabel: 'PDF',
      };
    } catch (err) {
      console.error('PDF extract error:', err);
      throw new HttpError(
        422,
        'Không thể trích xuất văn bản từ file PDF này. Vui lòng kiểm tra file PDF không bị khóa mật khẩu.',
        'PDF_EXTRACT_FAILED'
      );
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  // 2. Microsoft Word .DOCX (pure Node.js via mammoth)
  if (ext === '.docx') {
    try {
      const [rawRes, htmlRes] = await Promise.all([
        mammoth.extractRawText({ buffer }),
        mammoth.convertToHtml({ buffer }).catch(() => ({ value: '' })),
      ]);
      const text = rawRes.value || '';
      const hints = htmlRes.value ? detectDocxFormattedAnswerHints(htmlRes.value) : new Map<number, OptionId>();
      const estimatedPages = Math.max(1, Math.ceil(text.length / 2400));
      return {
        pageCount: estimatedPages,
        text,
        formattedAnswerHints: hints,
        fileTypeLabel: 'Word (.docx)',
      };
    } catch (err) {
      console.error('DOCX extract error:', err);
      throw new HttpError(
        422,
        'Không thể đọc nội dung file Word (.docx). Vui lòng kiểm tra file không bị hỏng hoặc đặt mật khẩu.',
        'DOCX_EXTRACT_FAILED'
      );
    }
  }

  // 3. Legacy Microsoft Word .DOC (pure Node.js via word-extractor)
  if (ext === '.doc') {
    try {
      const extractor = new WordExtractor();
      const doc = await extractor.extract(buffer);
      const text = doc.getBody() || '';
      const estimatedPages = Math.max(1, Math.ceil(text.length / 2400));
      return {
        pageCount: estimatedPages,
        text,
        formattedAnswerHints: new Map(),
        fileTypeLabel: 'Word (.doc)',
      };
    } catch (err) {
      console.error('DOC extract error:', err);
      throw new HttpError(
        422,
        'Không thể đọc file .doc cũ này. Bạn vui lòng lưu lại sang định dạng .docx hoặc .pdf rồi tải lên.',
        'DOC_EXTRACT_FAILED'
      );
    }
  }

  // 4. Plain Text / Markdown / RTF
  if (ext === '.txt' || ext === '.md' || ext === '.rtf') {
    const raw = buffer.toString('utf-8').replace(/^\uFEFF/, '');
    const text = ext === '.rtf' ? stripRtf(raw) : raw;
    return {
      pageCount: Math.max(1, Math.ceil(text.length / 2400)),
      text,
      formattedAnswerHints: new Map(),
      fileTypeLabel: ext.toUpperCase().replace('.', ''),
    };
  }

  throw new HttpError(
    400,
    'Định dạng file chưa được hỗ trợ. Vui lòng chọn file .PDF, .DOCX, .DOC, .TXT hoặc .MD.',
    'UNSUPPORTED_FILE_TYPE'
  );
}

/**
 * Extract trailing "ANSWER KEY" / "ĐÁP ÁN" section from the document text so it does not pollute questions.
 */
function extractAnswerKeySection(text: string): {
  bodyText: string;
  answerMap: Map<number, OptionId>;
  textAnswerMap: Map<number, string>;
  explanationMap: Map<number, string>;
} {
  const answerMap = new Map<number, OptionId>();
  const textAnswerMap = new Map<number, string>();
  const explanationMap = new Map<number, string>();

  const headerRegex =
    /\n\s*(?:={2,}|-{3,})?\s*(?:ANSWER\s*KEYS?|ĐÁP\s*ÁN(?:\s*(?:VÀ|&)\s*HƯỚNG\s*DẪN\s*GIẢI)?|BẢNG\s*ĐÁP\s*ÁN|HƯỚNG\s*DẪN\s*GIẢI|KEYS?)\s*[:.]?\s*(?:={2,}|-{3,})?\s*\n/i;

  const match = headerRegex.exec(text);
  if (!match || match.index === undefined) {
    return { bodyText: text, answerMap, textAnswerMap, explanationMap };
  }

  const bodyText = text.slice(0, match.index).trim();
  const keyText = text.slice(match.index + match[0].length).trim();

  // Pattern A: compact pairs like "1. A  2. C  3-B  4) D" or "Question 1: A" or "Câu 1: B"
  const pairRegex = /(?:(?:Question|Câu)\s+)?(\d{1,3})\s*(?:[.):\-]\s*|\s+)([A-D])\b/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pairRegex.exec(keyText)) !== null) {
    const num = Number(pm[1]);
    const letter = pm[2].toUpperCase() as OptionId;
    if (num >= 1 && num <= 200 && !answerMap.has(num)) {
      answerMap.set(num, letter);
    }
  }

  // Pattern B: per-line explanation or text answers (e.g. "1. B - Vì ...", "Câu 1: gone (quá khứ phân từ)")
  for (const line of keyText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const lineMcq = trimmed.match(
      /^(?:(?:Question|Câu)\s+)?(\d{1,3})\s*[.):\-]\s*([A-D])\b(?:\s*[-–:|(]\s*(.+))?$/i
    );
    if (lineMcq) {
      const num = Number(lineMcq[1]);
      answerMap.set(num, lineMcq[2].toUpperCase() as OptionId);
      if (lineMcq[3]) {
        const exp = lineMcq[3].replace(/^\s*(?:Giải thích|Explanation|HDG)\s*[:.]?\s*/i, '').replace(/\)\s*$/, '').trim();
        if (exp) explanationMap.set(num, exp);
      }
      continue;
    }

    const lineText = trimmed.match(/^(?:(?:Question|Câu)\s+)?(\d{1,3})\s*[.):\-]\s*([^A-D\s].+|.{2,})$/i);
    if (lineText && !answerMap.has(Number(lineText[1]))) {
      const num = Number(lineText[1]);
      const val = lineText[2].trim();
      if (val && val.length <= 120) {
        textAnswerMap.set(num, val);
      }
    }
  }

  return { bodyText, answerMap, textAnswerMap, explanationMap };
}

function detectDurationMinutes(text: string, questionCount: number): number {
  const m = text.match(
    /(?:Time\s*(?:allowed|allotted)?|Duration|Thời\s*gian(?:\s*làm\s*bài)?)\s*[:.]?\s*(\d{1,3})\s*(?:mins?|minutes?|phút)/i
  );
  if (m) {
    const mins = Number(m[1]);
    if (mins >= 5 && mins <= 180) return mins;
  }
  return questionCount >= 35 ? 50 : Math.max(15, Math.min(90, questionCount * 2));
}

function parseSingleQuestionBlock(params: {
  rawBlock: string;
  origNum: number;
  runningQId: number;
  sectionCode: string;
  shortTitle: string;
  lowerInstr: string;
  answerKeyMap: Map<number, OptionId>;
  textAnswerKeyMap: Map<number, string>;
  explanationKeyMap: Map<number, string>;
  docxHints: Map<number, OptionId>;
}): { question: IExamQuestion; answerDetected: boolean } | null {
  const {
    rawBlock,
    origNum,
    runningQId,
    sectionCode,
    shortTitle,
    lowerInstr,
    answerKeyMap,
    textAnswerKeyMap,
    explanationKeyMap,
    docxHints,
  } = params;

  let working = rawBlock.trim();

  // Extract inline Explanation ("Explanation: ..." or "Giải thích: ...")
  let inlineExplanation = '';
  const expMatch = working.match(/(?:^|\n)\s*(?:Explanation|Giải\s*thích|HDG|Hướng\s*dẫn)\s*[:.]\s*([\s\S]+)$/i);
  if (expMatch && expMatch.index !== undefined) {
    inlineExplanation = expMatch[1].replace(/\s+/g, ' ').trim();
    working = working.slice(0, expMatch.index).trim();
  }

  // Extract inline Answer ("Answer: B" or "Đáp án: B" or "Key: went")
  let inlineCorrectOption: OptionId | undefined;
  let inlineTextAnswer: string | undefined;
  const ansMatch = working.match(
    /(?:^|\n)\s*(?:Answer|Correct\s*Answer|Key|Đáp\s*án(?:\s*đúng)?)\s*[:.]\s*([^\n]+)$/i
  );
  if (ansMatch && ansMatch.index !== undefined) {
    const rawAns = ansMatch[1].trim();
    working = working.slice(0, ansMatch.index).trim();
    const letterOnly = rawAns.match(/^\*?([A-D])(?:\s*[.)]|$)/i);
    if (letterOnly) {
      inlineCorrectOption = letterOnly[1].toUpperCase() as OptionId;
    } else if (/^(?:true|t|đúng)$/i.test(rawAns)) {
      inlineCorrectOption = 'A';
    } else if (/^(?:false|f|sai)$/i.test(rawAns)) {
      inlineCorrectOption = 'B';
    } else if (rawAns.length > 0) {
      inlineTextAnswer = rawAns;
    }
  }

  // Try extracting A./B./C./D. or A)/B)/C)/D) or *A. options
  const firstOptIdx = working.search(/(?:^|\s)\*?(?:[A]\s*[.)]|\(A\))\s+/);
  const promptRaw = firstOptIdx >= 0 ? working.slice(0, firstOptIdx).trim() : working;
  const optsChunk = firstOptIdx >= 0 ? working.slice(firstOptIdx).trim() : '';

  const foundOpts = new Map<OptionId, string>();
  let starredOption: OptionId | undefined;

  if (optsChunk) {
    const optRegex = /(?:^|\s)(\*)?(?:\(([A-D])\)|([A-D])\s*[.)])\s+([\s\S]*?)(?=(?:\s+\*?(?:\([A-D]\)|[A-D]\s*[.)])\s+)|$)/g;
    let m: RegExpExecArray | null;
    while ((m = optRegex.exec(optsChunk)) !== null) {
      const hasStar = Boolean(m[1]);
      const letter = (m[2] || m[3]).toUpperCase() as OptionId;
      let optText = m[4].replace(/\s+/g, ' ').trim();
      if (optText.startsWith('*')) {
        starredOption = letter;
        optText = optText.slice(1).trim();
      }
      if (hasStar) starredOption = letter;
      if (optText && !foundOpts.has(letter)) {
        foundOpts.set(letter, optText);
      }
    }
  }

  const keyExplanation = explanationKeyMap.get(origNum) || '';
  const finalExplanation = inlineExplanation || keyExplanation || '';

  // Case 1: Multiple-choice or True/False question (>= 2 options detected)
  if (foundOpts.size >= 2) {
    const isTrueFalse =
      foundOpts.size === 2 &&
      /^(?:true|t|đúng)$/i.test(foundOpts.get('A') || '') &&
      /^(?:false|f|sai)$/i.test(foundOpts.get('B') || '');

    const letters: OptionId[] = isTrueFalse ? ['A', 'B'] : ['A', 'B', 'C', 'D'];
    const options = letters.map((id) => ({
      id,
      text: foundOpts.get(id) ?? (isTrueFalse ? (id === 'A' ? 'True' : 'False') : `Đáp án ${id}`),
    }));

    const detectedOption =
      inlineCorrectOption ||
      starredOption ||
      answerKeyMap.get(origNum) ||
      docxHints.get(origNum);

    const isArrangement =
      lowerInstr.includes('arrangement') ||
      (/(?:^|\n)\s*a\.\s+/.test(promptRaw) && /(?:^|\n)\s*b\.\s+/.test(promptRaw));

    return {
      answerDetected: Boolean(detectedOption),
      question: {
        id: runningQId,
        sectionId: sectionCode,
        type: isTrueFalse
          ? 'TRUE_FALSE'
          : isArrangement
            ? 'SENTENCE_ARRANGEMENT'
            : lowerInstr.includes('blanks')
              ? 'CLOZE_CHOICE'
              : lowerInstr.includes('passage') || lowerInstr.includes('reading')
                ? 'READING_COMPREHENSION'
                : 'MULTIPLE_CHOICE',
        skill:
          lowerInstr.includes('passage') || lowerInstr.includes('reading') || isArrangement
            ? 'READING'
            : lowerInstr.includes('listen')
              ? 'LISTENING'
              : lowerInstr.includes('write') || lowerInstr.includes('writing')
                ? 'WRITING'
                : 'VOCAB_GRAMMAR',
        tag: shortTitle,
        prompt: promptRaw
          ? promptRaw.replace(/\s+/g, ' ').trim()
          : `Choose the best option for blank (${origNum}):`,
        options,
        correctOptionId: detectedOption ?? 'A',
        explanation: finalExplanation,
        points: 1,
        verified: Boolean(detectedOption),
      },
    };
  }

  // Case 2: Non-MCQ question (Fill in blank or Essay Writing)
  const cleanPrompt = promptRaw.replace(/\s+/g, ' ').trim();
  if (cleanPrompt.length < 6) return null;

  const isEssay =
    /^(?:write\s+(?:a|an)\s+(?:paragraph|essay|letter|email|report)|viết\s+(?:đoạn\s*văn|bài\s*luận|thư))/i.test(
      cleanPrompt
    ) || lowerInstr.includes('essay') || lowerInstr.includes('write a paragraph');

  const detectedTextAns = inlineTextAnswer || textAnswerKeyMap.get(origNum);

  if (isEssay) {
    return {
      answerDetected: false,
      question: {
        id: runningQId,
        sectionId: sectionCode,
        type: 'ESSAY_WRITING',
        skill: 'WRITING',
        tag: 'Writing',
        prompt: cleanPrompt,
        options: [],
        explanation: finalExplanation,
        points: 2,
        verified: true,
      },
    };
  }

  // Fill in blank if it has blanks or a text answer
  if (/_{2,}|\.{3,}|\(\s*\)/.test(cleanPrompt) || detectedTextAns) {
    const accepted = detectedTextAns
      ? detectedTextAns
          .split(/[|/]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    return {
      answerDetected: accepted.length > 0,
      question: {
        id: runningQId,
        sectionId: sectionCode,
        type: 'FILL_IN_BLANK',
        skill: 'VOCAB_GRAMMAR',
        tag: shortTitle,
        prompt: cleanPrompt,
        options: [],
        acceptedAnswers: accepted.length > 0 ? accepted : [''],
        explanation: finalExplanation,
        points: 1,
        verified: accepted.length > 0,
      },
    };
  }

  return null;
}

/**
 * Smart multi-format parser for Vietnamese & English exam documents (PDF, DOCX, DOC, TXT, MD, RTF).
 */
function parseExamText(
  rawText: string,
  originalName: string,
  pageCount: number,
  fileTypeLabel: string,
  docxHints: Map<number, OptionId>
): ParsedExamDraft {
  // Preserve paragraph gaps while trimming lines
  const normalizedRaw = rawText
    .replace(/\r/g, '')
    .replace(/\t/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Separate optional Answer Key / Đáp án block from the end
  const { bodyText, answerMap, textAnswerMap, explanationMap } = extractAnswerKeySection(normalizedRaw);

  const lines = bodyText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const fullText = lines.join('\n');

  // Detect whether document uses explicit "Question N" / "Câu N" or plain "1." / "1)" numbering
  const hasExplicitQuestionPrefix = /(?:^|\n)\s*(?:Question|Câu)\s+\d+\s*[:.)]/i.test(fullText);

  // Split into sections by common English/Vietnamese exam cues
  const sectionSplitter =
    /(?=(?:^|\n)(?:Read the following\s+(?:advertisement|leaflet|passage|announcement|email|letter|notice|text)|Mark the letter\s+A,\s*B,\s*C|(?:PART|SECTION|PHẦN)\s+(?:[IVX]+|\d+|[A-F])\b|(?:Exercise|Task|Bài)\s+\d+\s*[:.]|[IVX]+\.\s+[A-ZÀ-Ỹ]))/gi;

  const questionCueRegex = hasExplicitQuestionPrefix
    ? /(?:^|\n)\s*(?:Question|Câu)\s+\d+\s*[:.)]/i
    : /(?:^|\n)\s*\d{1,3}\s*[.)]\s+\S/;

  const rawChunks = fullText
    .split(sectionSplitter)
    .map((c) => c.trim())
    .filter((c) => questionCueRegex.test(c));

  const chunks = rawChunks.length > 0 ? rawChunks : [fullText];

  const sections: IExamSection[] = [];
  const questions: IExamQuestion[] = [];
  let runningQId = 1;
  let detectedAnswerCount = 0;

  chunks.forEach((chunk, sIdx) => {
    const code = String.fromCharCode(65 + sIdx);
    const accent = SECTION_ACCENTS[sIdx % SECTION_ACCENTS.length];

    const firstQMatch = chunk.match(questionCueRegex);
    const firstQIndex = firstQMatch?.index !== undefined ? firstQMatch.index : -1;
    const preBlock = firstQIndex >= 0 ? chunk.slice(0, firstQIndex).trim() : '';
    const qBlock = firstQIndex >= 0 ? chunk.slice(firstQIndex).trim() : chunk;

    let instruction = 'Mark the letter A, B, C, or D to indicate the correct answer.';
    let passageLines: string[] = [];

    if (preBlock) {
      const preLines = preBlock.split('\n').filter(Boolean);
      const instrLines: string[] = [];
      let i = 0;
      while (i < preLines.length && i < 3) {
        instrLines.push(preLines[i]);
        if (preLines[i].endsWith('.') || preLines[i].endsWith(':')) {
          i++;
          break;
        }
        i++;
      }
      if (instrLines.length > 0) instruction = instrLines.join(' ');
      passageLines = preLines.slice(i);
    }

    const lowerInstr = instruction.toLowerCase();
    let shortTitle = `Phần ${code}`;
    let passageStyle: 'advertisement' | 'leaflet' | 'editorial' | 'academic' = 'editorial';
    if (lowerInstr.includes('advertisement')) {
      shortTitle = 'Ad Cloze';
      passageStyle = 'advertisement';
    } else if (lowerInstr.includes('leaflet')) {
      shortTitle = 'Leaflet Cloze';
      passageStyle = 'leaflet';
    } else if (lowerInstr.includes('arrangement')) {
      shortTitle = 'Arrangement';
    } else if (lowerInstr.includes('blanks') || lowerInstr.includes('điền từ')) {
      shortTitle = 'Completion';
      passageStyle = 'editorial';
    } else if (lowerInstr.includes('passage') || lowerInstr.includes('đọc hiểu') || lowerInstr.includes('reading')) {
      shortTitle = `Reading ${sIdx + 1}`;
      passageStyle = 'academic';
    } else if (lowerInstr.includes('listening') || lowerInstr.includes('nghe')) {
      shortTitle = 'Listening';
    } else if (lowerInstr.includes('writing') || lowerInstr.includes('viết')) {
      shortTitle = 'Writing';
    } else if (lowerInstr.includes('grammar') || lowerInstr.includes('vocabulary') || lowerInstr.includes('từ vựng')) {
      shortTitle = 'Vocab & Grammar';
    }

    const splitRegex = hasExplicitQuestionPrefix
      ? /(?=(?:^|\n)\s*(?:Question|Câu)\s+\d+\s*[:.)])/gi
      : /(?=(?:^|\n)\s*\d{1,3}\s*[.)]\s+)/g;

    const headerStripRegex = hasExplicitQuestionPrefix
      ? /^\s*(?:Question|Câu)\s+(\d+)\s*[:.)]\s*/i
      : /^\s*(\d{1,3})\s*[.)]\s+/;

    const qParts = qBlock
      .split(splitRegex)
      .map((p) => p.trim())
      .filter((p) => headerStripRegex.test(p));

    const secQuestionIds: number[] = [];

    for (const part of qParts) {
      const m = part.match(headerStripRegex);
      if (!m) continue;
      const origNum = Number(m[1]) || runningQId;
      const body = part.slice(m[0].length).trim();

      const parsed = parseSingleQuestionBlock({
        rawBlock: body,
        origNum,
        runningQId,
        sectionCode: code,
        shortTitle,
        lowerInstr,
        answerKeyMap: answerMap,
        textAnswerKeyMap: textAnswerMap,
        explanationKeyMap: explanationMap,
        docxHints,
      });

      if (!parsed) continue;
      runningQId++;
      secQuestionIds.push(parsed.question.id);
      if (parsed.answerDetected) detectedAnswerCount++;
      questions.push(parsed.question);
    }

    if (secQuestionIds.length === 0) return;

    // Build shared passage if present
    let passage: IExamSection['passage'] | undefined;
    if (passageLines.length > 0 && !lowerInstr.includes('arrangement')) {
      const hasTitleLine = passageLines.length > 1 && passageLines[0].length <= 100 && !passageLines[0].endsWith('.');
      const passageTitle = hasTitleLine ? passageLines[0] : `Passage ${code}`;
      const contentLines = hasTitleLine ? passageLines.slice(1) : passageLines;

      // Group lines into readable paragraphs (break when a line ends with sentence punctuation and next starts capitalized & length > 160)
      const paragraphs: string[] = [];
      let currentBuf = '';
      for (const line of contentLines) {
        const formatted = line
          .replace(/\((\d+)\)\s*(?:_{2,}|\.{3,})/g, '{{blank:$1}}')
          .replace(/(?:_{2,}|\.{3,})\s*\((\d+)\)\s*(?:_{2,}|\.{3,})?/g, '{{blank:$1}}')
          .replace(/\[([I|V]+)\]/g, '{{marker:[$1]}}');
        currentBuf = currentBuf ? `${currentBuf} ${formatted}` : formatted;
        if (currentBuf.length >= 240 && /[.!?"]$/.test(formatted)) {
          paragraphs.push(currentBuf.trim());
          currentBuf = '';
        }
      }
      if (currentBuf.trim()) paragraphs.push(currentBuf.trim());

      if (paragraphs.length > 0) {
        passage = {
          title: passageTitle,
          style: passageStyle,
          paragraphs,
        };
      }
    }

    sections.push({
      id: code,
      code,
      shortTitle,
      title: `Section ${code} · ${shortTitle}`,
      instruction,
      accentHex: accent.hex,
      accentTextHex: accent.text,
      passage,
      questionIds: secQuestionIds,
    });
  });

  if (questions.length === 0) {
    throw new HttpError(
      422,
      `Không nhận diện được cấu trúc câu hỏi (ví dụ: "Question 1: ... A. ... B. ... C. ... D. ..." hoặc "1. ... A. ... B. ...") trong file ${fileTypeLabel}. Nếu đây là PDF ảnh scan, vui lòng dùng file văn bản (.docx, .pdf có text, .txt).`,
      'NO_QUESTIONS_DETECTED'
    );
  }

  const baseName = originalName.replace(/\.(pdf|docx|doc|txt|md|rtf)$/i, '').trim();
  const durationMinutes = detectDurationMinutes(fullText, questions.length);

  const answerSummary =
    detectedAnswerCount === questions.length
      ? `Đã nhận diện tự động đầy đủ ${detectedAnswerCount}/${questions.length} đáp án đúng!`
      : detectedAnswerCount > 0
        ? `Đã nhận diện tự động ${detectedAnswerCount}/${questions.length} đáp án đúng — vui lòng kiểm tra các câu còn lại.`
        : `Chưa thấy bảng đáp án trong file — đáp án đang đặt tạm A, giáo viên kiểm tra nhanh trước khi lưu.`;

  return {
    title: baseName || `Đề thi nhập từ ${fileTypeLabel}`,
    subtitle: `Nhập tự động từ ${originalName} (${sections.length} phần · ${questions.length} câu)`,
    sourceFile: originalName,
    sourcePages: pageCount,
    durationMinutes,
    sections,
    questions,
    detectedAnswerCount,
    parserNote: `Đã đọc file ${fileTypeLabel} và tự động điền ${questions.length} câu (${sections.length} phần) vào đề bài. ${answerSummary}`,
  };
}

export async function parseUploadedExamFile(
  buffer: Buffer,
  originalName: string
): Promise<ParsedExamDraft> {
  const { pageCount, text, formattedAnswerHints, fileTypeLabel } = await extractTextFromBuffer(
    buffer,
    originalName
  );

  if (!text || text.trim().length < 20) {
    throw new HttpError(
      422,
      `File ${fileTypeLabel} không có nội dung văn bản (có thể là file ảnh scan). Vui lòng dùng file PDF có text, Word (.docx/.doc) hoặc .txt.`,
      'EMPTY_DOCUMENT_TEXT'
    );
  }

  // 1. Primary path: AI-powered understanding, structuring, solving & Vietnamese explanations
  if (hasAiExamProviders()) {
    try {
      const aiResult = await parseExamTextWithAi({
        rawText: text,
        originalName,
        fileTypeLabel,
      });

      return {
        title: aiResult.title,
        subtitle: aiResult.subtitle,
        sourceFile: originalName,
        sourcePages: pageCount,
        durationMinutes: aiResult.durationMinutes,
        sections: aiResult.sections,
        questions: aiResult.questions,
        detectedAnswerCount: aiResult.detectedAnswerCount,
        parserNote: `AI (${aiResult.providerLabel}) đã đọc file ${fileTypeLabel}, suy luận đáp án & tự động điền ${aiResult.questions.length} câu (${aiResult.sections.length} phần) kèm lời giải. Giáo viên có thể kiểm tra lại rồi bấm Lưu!`,
      };
    } catch (aiErr) {
      console.warn(
        '[Exam File Import] AI parser unavailable, falling back to deterministic parser:',
        aiErr instanceof Error ? aiErr.message : aiErr
      );
    }
  }

  // 2. Fallback path: Deterministic regex parser if AI providers fail or are unconfigured
  return parseExamText(text, originalName, pageCount, fileTypeLabel, formattedAnswerHints);
}

// Backward-compatible alias
export const parseUploadedPdfExam = parseUploadedExamFile;
