import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { IExamQuestion, IExamSection, OptionId } from '../models/Exam.js';
import { HttpError } from '../middlewares/error.middleware.js';

const execFileAsync = promisify(execFile);

const SECTION_ACCENTS = [
  { hex: '#2F63E0', text: '#FFFFFF' },
  { hex: '#118259', text: '#FFFFFF' },
  { hex: '#FBBD2E', text: '#141414' },
  { hex: '#D13D22', text: '#FFFFFF' },
  { hex: '#7B3FD1', text: '#FFFFFF' },
  { hex: '#1D2355', text: '#FFFFFF' },
];

export interface ParsedPdfExamDraft {
  title: string;
  subtitle: string;
  sourceFile: string;
  sourcePages: number;
  durationMinutes: number;
  sections: IExamSection[];
  questions: IExamQuestion[];
  parserNote: string;
}

const PY_EXTRACT_SCRIPT = `
import json, sys, pymupdf

pdf_path = sys.argv[1]
doc = pymupdf.open(pdf_path)
pages = []
for page in doc:
    pages.append(page.get_text("text"))

print(json.dumps({
    "pageCount": len(doc),
    "text": "\\n".join(pages)
}, ensure_ascii=False))
`;

async function extractTextFromPdfBuffer(buffer: Buffer): Promise<{ pageCount: number; text: string }> {
  const tmpFile = path.join(os.tmpdir(), `je_import_${Date.now()}_${Math.random().toString(36).slice(2)}.pdf`);
  await fs.writeFile(tmpFile, buffer);

  try {
    const { stdout } = await execFileAsync('python', ['-c', PY_EXTRACT_SCRIPT, tmpFile], {
      maxBuffer: 15 * 1024 * 1024,
      timeout: 30000,
    });
    return JSON.parse(stdout) as { pageCount: number; text: string };
  } catch (err) {
    console.error('PDF extract error:', err);
    throw new HttpError(
      422,
      'Không thể trích xuất văn bản từ file PDF này. Vui lòng kiểm tra file PDF không bị khóa mật khẩu.',
      'PDF_EXTRACT_FAILED'
    );
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}

/**
 * Deterministic parser for Vietnamese English exam PDFs (Global Success / THPT / IELTS format):
 * Splits sections by "Read the following..." or "Mark the letter...", preserves shared passages
 * converting "(1) _____" -> "{{blank:1}}", and extracts "Question N:" + A/B/C/D options.
 */
function parseExamText(
  rawText: string,
  originalName: string,
  pageCount: number
): ParsedPdfExamDraft {
  // Normalize whitespace & strip common watermark headers
  const cleanedLines = rawText
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const fullText = cleanedLines.join('\n');

  // Split by instruction cues ("Read the following..." or "Mark the letter...")
  const sectionSplitter =
    /(?=(?:Read the following\s+(?:advertisement|leaflet|passage|announcement)|Mark the letter\s+A,\s*B,\s*C))/gi;
  const rawChunks = fullText
    .split(sectionSplitter)
    .map((c) => c.trim())
    .filter((c) => /Question\s+\d+\s*[:.]/i.test(c));

  const chunks = rawChunks.length > 0 ? rawChunks : [fullText];

  const sections: IExamSection[] = [];
  const questions: IExamQuestion[] = [];
  let runningQId = 1;

  chunks.forEach((chunk, sIdx) => {
    const code = String.fromCharCode(65 + sIdx);
    const accent = SECTION_ACCENTS[sIdx % SECTION_ACCENTS.length];

    // Locate first "Question N:"
    const firstQMatch = chunk.match(/Question\s+\d+\s*[:.]/i);
    const preBlock = firstQMatch?.index !== undefined ? chunk.slice(0, firstQMatch.index).trim() : '';
    const qBlock = firstQMatch?.index !== undefined ? chunk.slice(firstQMatch.index).trim() : chunk;

    // Extract instruction vs passage from preBlock
    let instruction = 'Mark the letter A, B, C, or D to indicate the correct answer.';
    let passageLines: string[] = [];

    if (preBlock) {
      const preLines = preBlock.split('\n').filter(Boolean);
      const instrLines: string[] = [];
      let i = 0;
      while (i < preLines.length && i < 3) {
        instrLines.push(preLines[i]);
        if (preLines[i].endsWith('.')) {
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
    } else if (lowerInstr.includes('blanks')) {
      shortTitle = 'Completion';
      passageStyle = 'editorial';
    } else if (lowerInstr.includes('passage')) {
      shortTitle = `Reading ${sIdx + 1}`;
      passageStyle = 'academic';
    }

    // Parse individual questions inside qBlock
    const qParts = qBlock.split(/(?=Question\s+\d+\s*[:.])/gi).filter((p) => /^Question\s+\d+/i.test(p.trim()));
    const secQuestionIds: number[] = [];

    qParts.forEach((part) => {
      const qNumMatch = part.match(/^Question\s+(\d+)\s*[:.]\s*/i);
      const origNum = qNumMatch ? Number(qNumMatch[1]) : runningQId;
      const body = qNumMatch ? part.slice(qNumMatch[0].length).trim() : part.trim();

      // Extract A. ... B. ... C. ... D. ...
      const optRegex = /\b([A-D])\.\s*([\s\S]*?)(?=(?:\s+\b[A-D]\.\s)|$)/g;
      const firstOptIdx = body.search(/(?:^|\s)A\.\s/);
      const promptRaw = firstOptIdx >= 0 ? body.slice(0, firstOptIdx).trim() : body;
      const optsChunk = firstOptIdx >= 0 ? body.slice(firstOptIdx).trim() : '';

      const foundOpts = new Map<OptionId, string>();
      let m: RegExpExecArray | null;
      while ((m = optRegex.exec(optsChunk)) !== null) {
        const letter = m[1] as OptionId;
        const text = m[2].replace(/\s+/g, ' ').trim();
        if (text && !foundOpts.has(letter)) {
          foundOpts.set(letter, text);
        }
      }

      if (foundOpts.size < 2) return; // skip malformed noise

      const qId = runningQId++;
      secQuestionIds.push(qId);

      const options: { id: OptionId; text: string }[] = (['A', 'B', 'C', 'D'] as OptionId[]).map(
        (id) => ({
          id,
          text: foundOpts.get(id) ?? `Đáp án ${id}`,
        })
      );

      questions.push({
        id: qId,
        sectionId: code,
        type: lowerInstr.includes('arrangement')
          ? 'SENTENCE_ARRANGEMENT'
          : lowerInstr.includes('blanks')
            ? 'CLOZE_CHOICE'
            : lowerInstr.includes('passage')
              ? 'READING_COMPREHENSION'
              : 'MULTIPLE_CHOICE',
        skill: lowerInstr.includes('passage') || lowerInstr.includes('arrangement')
          ? 'READING'
          : 'VOCAB_GRAMMAR',
        tag: shortTitle,
        prompt: promptRaw
          ? promptRaw.replace(/\s+/g, ' ')
          : `Choose the best option for blank (${origNum}):`,
        options,
        correctOptionId: 'A',
        explanation: 'Giáo viên kiểm tra và bổ sung lời giải trước khi xuất bản.',
        points: 1,
        verified: false,
      });
    });

    if (secQuestionIds.length === 0) return;

    // Build shared passage if present
    let passage: IExamSection['passage'] | undefined;
    if (passageLines.length > 0 && !lowerInstr.includes('arrangement')) {
      const joined = passageLines
        .join(' ')
        .replace(/\((\d+)\)\s*_{2,}/g, '{{blank:$1}}')
        .replace(/\[([I|V]+)\]/g, '{{marker:[$1]}}');

      passage = {
        title: passageLines[0].length <= 100 ? passageLines[0] : `Passage ${code}`,
        style: passageStyle,
        paragraphs: [joined],
      };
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
      'Không nhận diện được cấu trúc "Question 1: A. ... B. ... C. ... D. ..." trong file PDF. Nếu là PDF ảnh scan, bạn có thể tạo đề trực tiếp trong Trình soạn đề.',
      'NO_QUESTIONS_DETECTED'
    );
  }

  const baseName = originalName.replace(/\.pdf$/i, '').trim();

  return {
    title: baseName || 'Đề thi nhập từ PDF',
    subtitle: `Trích xuất tự động từ ${originalName} (${pageCount} trang · ${questions.length} câu)`,
    sourceFile: originalName,
    sourcePages: pageCount,
    durationMinutes: questions.length >= 35 ? 50 : Math.max(15, questions.length * 2),
    sections,
    questions,
    parserNote:
      'Đã tách tự động cấu trúc đề từ PDF. Giáo viên vui lòng kiểm tra lại đáp án đúng (đang đặt tạm A) trước khi lưu và xuất bản.',
  };
}

export async function parseUploadedPdfExam(
  buffer: Buffer,
  originalName: string
): Promise<ParsedPdfExamDraft> {
  // Validate PDF magic header "%PDF-"
  if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new HttpError(400, 'File tải lên không đúng định dạng PDF hợp lệ.', 'INVALID_PDF_FILE');
  }

  const { pageCount, text } = await extractTextFromPdfBuffer(buffer);
  if (!text || text.trim().length < 30) {
    throw new HttpError(
      422,
      'File PDF không có lớp văn bản (có thể là bản ảnh scan). Vui lòng dùng PDF có văn bản hoặc soạn trực tiếp.',
      'SCANNED_PDF_UNSUPPORTED'
    );
  }

  return parseExamText(text, originalName, pageCount);
}
