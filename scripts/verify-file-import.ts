import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { connectDatabase } from '../src/config/database.js';
import { User } from '../src/models/User.js';
import { signAccessToken } from '../src/services/auth.service.js';

const API_BASE = 'http://localhost:4000/api';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  PASS: ${msg}`);
}

/**
 * Create a genuine, valid Microsoft Word .docx file containing formatted questions & answer key
 */
function buildTempDocx(paragraphs: string[]): Buffer {
  const tmpDocx = path.join(os.tmpdir(), `je_test_${Date.now()}.docx`);
  const escaped = paragraphs
    .map((p) => {
      const xmlSafe = p
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `<w:p><w:r><w:t xml:space="preserve">${xmlSafe}</w:t></w:r></w:p>`;
    })
    .join('');

  const pyCode = `
import sys, zipfile
doc_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${escaped}</w:body>
</w:document>'''
ct_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>'''
rels_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>'''
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', ct_xml)
    z.writestr('_rels/.rels', rels_xml)
    z.writestr('word/document.xml', doc_xml)
`;
  execFileSync('python', ['-c', pyCode, tmpDocx]);
  const buf = fs.readFileSync(tmpDocx);
  fs.unlinkSync(tmpDocx);
  return buf;
}

async function uploadToApi(token: string, filename: string, buffer: Buffer, mime: string) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mime }), filename);
  const res = await fetch(`${API_BASE}/exams/import-file`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = (await res.json()) as {
    success: boolean;
    data?: {
      draft: {
        title: string;
        durationMinutes: number;
        sourcePages: number;
        sections: { code: string; shortTitle: string; passage?: { paragraphs: string[] } }[];
        questions: {
          id: number;
          type: string;
          prompt: string;
          correctOptionId?: string;
          acceptedAnswers?: string[];
          explanation: string;
          verified: boolean;
        }[];
        detectedAnswerCount: number;
        parserNote: string;
      };
    };
    error?: { message: string };
  };
  return { status: res.status, json };
}

async function run() {
  await connectDatabase();
  const suffix = Date.now();
  let teacherId = '';

  try {
    const teacher = await User.create({
      googleId: `google-import-${suffix}`,
      email: `verify-import-${suffix}@example.com`,
      fullName: 'Teacher Import Verifier',
      role: 'TEACHER',
      status: 'ACTIVE',
    });
    teacherId = teacher._id.toString();
    const token = signAccessToken(teacher);

    // 1. Test real 8-page PDF (pure Node.js pdf-parse v2)
    console.log('\n1. Testing real PDF (GS 11 - U4 - ADVANCED 02.pdf)...');
    const pdfPath = path.resolve('..', 'GS 11 - U4 - ADVANCED 02.pdf');
    const pdfBuf = fs.readFileSync(pdfPath);
    const pdfRes = await uploadToApi(token, 'GS 11 - U4 - ADVANCED 02.pdf', pdfBuf, 'application/pdf');
    assert(pdfRes.status === 200 && pdfRes.json.success, 'PDF import returns HTTP 200');
    const pdfDraft = pdfRes.json.data!.draft;
    console.log(
      `    Parsed PDF: ${pdfDraft.sourcePages} pages, ${pdfDraft.sections.length} sections, ${pdfDraft.questions.length} questions`
    );
    assert(pdfDraft.sourcePages === 8, 'PDF detected 8 pages');
    assert(pdfDraft.sections.length >= 5, `PDF split into ${pdfDraft.sections.length} sections`);
    assert(pdfDraft.questions.length === 40, `PDF extracted all 40 questions (got ${pdfDraft.questions.length})`);

    // 2. Test real Microsoft Word .DOCX with Vietnamese prompts, *star answer, and ĐÁP ÁN section
    console.log('\n2. Testing real Word .DOCX file with answer key & explanations...');
    const docxBuf = buildTempDocx([
      'ĐỀ KIỂM TRA 15 PHÚT - UNIT 4 (Thời gian làm bài: 15 phút)',
      'PART I. VOCABULARY & GRAMMAR',
      'Câu 1: Vietnam became a member of ASEAN in ___.',
      'A. 1990',
      '*B. 1995',
      'C. 2000',
      'D. 2005',
      'Giải thích: Việt Nam gia nhập ASEAN ngày 28/7/1995.',
      'Câu 2: The cultural exchange programme helps students ___ new skills.',
      'A. making',
      'B. did',
      'C. develop',
      'D. developing',
      'Câu 3: She is responsible ___ organizing the youth conference.',
      'A. for',
      'B. with',
      'C. at',
      'D. on',
      'ĐÁP ÁN',
      '2. C - help + O + V-bare (develop)',
      '3. A - be responsible for + V-ing',
    ]);
    const docxRes = await uploadToApi(
      token,
      'Unit4_Grammar_Test.docx',
      docxBuf,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    assert(docxRes.status === 200 && docxRes.json.success, 'DOCX import returns HTTP 200');
    const docxDraft = docxRes.json.data!.draft;
    console.log(`    Parsed DOCX: ${docxDraft.questions.length} questions, ${docxDraft.detectedAnswerCount} answers detected, duration=${docxDraft.durationMinutes}m`);
    assert(docxDraft.durationMinutes === 15, 'DOCX detected durationMinutes = 15 from header');
    assert(docxDraft.questions.length === 3, `DOCX extracted 3 questions (got ${docxDraft.questions.length})`);
    assert(docxDraft.questions[0].correctOptionId === 'B', 'Q1 detected *B star answer');
    assert(docxDraft.questions[1].correctOptionId === 'C', 'Q2 detected C from ĐÁP ÁN section');
    assert(docxDraft.questions[2].correctOptionId === 'A', 'Q3 detected A from ĐÁP ÁN section');
    assert(docxDraft.detectedAnswerCount === 3, 'All 3/3 answers auto-detected');

    // 3. Test .TXT file with mixed question types (MCQ, True/False, Fill-in-blank, Essay)
    console.log('\n3. Testing .TXT file with mixed types (MCQ, True/False, Fill-in-blank, Essay)...');
    const txtContent = `
PART I. MULTIPLE CHOICE
1. My sister ___ English since 2020.
A. learns
B. learned
C. has learned
D. is learning
Answer: C
Explanation: Use present perfect with "since 2020".

2. ASEAN stands for Association of Southeast Asian Nations.
A. True
B. False
Answer: True

PART II. FILL IN THE BLANK & WRITING
3. Fill in the blank: If it rains tomorrow, we ___ (stay) at home.
Answer: will stay

4. Write a paragraph of about 120 words about the benefits of learning English.
`;
    const txtRes = await uploadToApi(token, 'Mixed_Quiz.txt', Buffer.from(txtContent, 'utf-8'), 'text/plain');
    assert(txtRes.status === 200 && txtRes.json.success, 'TXT import returns HTTP 200');
    const txtDraft = txtRes.json.data!.draft;
    console.log(
      `    Parsed TXT: ${txtDraft.questions.map((q) => `${q.id}:${q.type}`).join(', ')}`
    );
    assert(txtDraft.questions.length === 4, `TXT extracted 4 mixed questions (got ${txtDraft.questions.length})`);
    assert(txtDraft.questions[0].type === 'MULTIPLE_CHOICE' && txtDraft.questions[0].correctOptionId === 'C', 'Q1 MCQ + Answer C');
    assert(txtDraft.questions[1].type === 'TRUE_FALSE' && txtDraft.questions[1].correctOptionId === 'A', 'Q2 TRUE_FALSE + True(A)');
    assert(txtDraft.questions[2].type === 'FILL_IN_BLANK' && txtDraft.questions[2].acceptedAnswers?.[0] === 'will stay', 'Q3 FILL_IN_BLANK + acceptedAnswer "will stay"');
    assert(txtDraft.questions[3].type === 'ESSAY_WRITING', 'Q4 ESSAY_WRITING detected');

    console.log('\nALL MULTI-FORMAT EXAM AUTO-FILL TESTS (PDF + DOCX + TXT) PASSED!');
  } finally {
    if (teacherId) await User.deleteOne({ _id: teacherId }).catch(() => {});
  }
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
