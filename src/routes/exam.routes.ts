import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { GRADE_LEVEL_CODES } from '../config/grades.js';
import { optionalAuth, requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { HttpError } from '../middlewares/error.middleware.js';
import {
  createExam,
  createUnit,
  deleteExam,
  deleteUnit,
  getExamById,
  getExamLibraryTree,
  seedGs11Unit4ForTeacher,
  updateExam,
  updateUnit,
} from '../services/exam.service.js';
import {
  parseUploadedExamFile,
  SUPPORTED_EXAM_EXTENSIONS,
} from '../services/pdfImport.service.js';

const router = Router();

const examFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    const allowed = SUPPORTED_EXAM_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!allowed) {
      cb(
        new HttpError(
          400,
          'Chỉ hỗ trợ các định dạng .PDF, .DOCX, .DOC, .TXT, .MD, .RTF (tối đa 15MB).',
          'INVALID_FILE_TYPE'
        )
      );
      return;
    }
    cb(null, true);
  },
});

const optionSchema = z.object({
  id: z.enum(['A', 'B', 'C', 'D']),
  text: z.string().trim().min(1, 'Nội dung đáp án không được để trống'),
});

const arrangementLineSchema = z.object({
  label: z.string().min(1),
  speaker: z.string().optional(),
  text: z.string().min(1),
});

const arrangementContextSchema = z.object({
  header: z.string().optional(),
  intro: z.string().optional(),
  lines: z.array(arrangementLineSchema).default([]),
  closing: z.string().optional(),
  signature: z.string().optional(),
  source: z.string().optional(),
});

const questionSchema = z.object({
  id: z.number().int().positive(),
  sectionId: z.string().min(1),
  type: z
    .enum([
      'CLOZE_CHOICE',
      'SENTENCE_ARRANGEMENT',
      'PASSAGE_COMPLETION',
      'READING_COMPREHENSION',
      'MULTIPLE_CHOICE',
      'MULTIPLE_SELECT',
      'TRUE_FALSE',
      'FILL_IN_BLANK',
      'ESSAY_WRITING',
    ])
    .default('MULTIPLE_CHOICE'),
  skill: z
    .enum(['LISTENING', 'READING', 'SPEAKING', 'WRITING', 'VOCAB_GRAMMAR'])
    .default('VOCAB_GRAMMAR'),
  tag: z.string().trim().default('General'),
  prompt: z.string().trim().min(1, 'Nội dung câu hỏi không được để trống'),
  arrangementContext: arrangementContextSchema.optional(),
  options: z.array(optionSchema).default([]),
  correctOptionId: z.enum(['A', 'B', 'C', 'D']).optional(),
  correctOptionIds: z.array(z.enum(['A', 'B', 'C', 'D'])).optional(),
  acceptedAnswers: z.array(z.string().trim().min(1)).optional(),
  explanation: z.string().trim().default(''),
  points: z.number().positive().default(1),
  verified: z.boolean().default(true),
});

const passageSchema = z.object({
  title: z.string().optional(),
  tagline: z.string().optional(),
  style: z.enum(['advertisement', 'leaflet', 'editorial', 'academic']).default('editorial'),
  paragraphs: z.array(z.string()).default([]),
  callout: z.string().optional(),
  source: z.string().optional(),
});

const sectionSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  shortTitle: z.string().trim().min(1),
  title: z.string().trim().min(1),
  instruction: z.string().trim().default(''),
  accentHex: z.string().default('#2F63E0'),
  accentTextHex: z.string().default('#FFFFFF'),
  passage: passageSchema.optional(),
  questionIds: z.array(z.number().int()).default([]),
});

const createUnitSchema = z.object({
  gradeCode: z.enum(GRADE_LEVEL_CODES),
  unitNumber: z.coerce.number().int().min(1).max(99).optional(),
  title: z.string().trim().min(2, 'Tên Unit cần tối thiểu 2 ký tự').max(140),
  description: z.string().trim().max(300).optional(),
});

const updateUnitSchema = z.object({
  unitNumber: z.coerce.number().int().min(1).max(99).optional(),
  title: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(300).optional(),
});

const createExamSchema = z.object({
  gradeCode: z.enum(GRADE_LEVEL_CODES),
  unitId: z.string().min(1, 'Vui lòng chọn Unit'),
  title: z.string().trim().min(2, 'Tên đề thi cần tối thiểu 2 ký tự').max(160),
  subtitle: z.string().trim().max(240).optional(),
  durationMinutes: z.coerce.number().int().min(5).max(180).default(45),
  status: z.enum(['DRAFT', 'PUBLISHED']).default('PUBLISHED'),
  sourceFile: z.string().trim().optional(),
  sections: z.array(sectionSchema).min(1, 'Đề thi cần ít nhất 1 phần (Section)'),
  questions: z.array(questionSchema).min(1, 'Đề thi cần ít nhất 1 câu hỏi'),
});

const updateExamSchema = z.object({
  unitId: z.string().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  subtitle: z.string().trim().max(240).optional(),
  durationMinutes: z.coerce.number().int().min(5).max(180).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  sections: z.array(sectionSchema).optional(),
  questions: z.array(questionSchema).optional(),
});

// GET /api/exams/tree — Full 3-tier hierarchy (Grade -> Unit -> Exam summaries)
router.get('/tree', optionalAuth, async (req, res, next) => {
  try {
    const viewer = req.authUser
      ? { userId: req.authUser.sub, role: req.authUser.role }
      : undefined;
    const tree = await getExamLibraryTree(viewer);
    res.status(200).json({ success: true, data: tree });
  } catch (err) {
    next(err);
  }
});

// POST /api/exams/import-file (and /import-pdf alias) — Upload PDF, DOCX, DOC, TXT, MD, RTF to auto-fill Exam Builder
const handleImportExamFile = async (
  req: import('express').Request,
  res: import('express').Response,
  next: import('express').NextFunction
) => {
  try {
    if (!req.file) {
      throw new HttpError(
        400,
        'Vui lòng chọn file đề (.PDF, .DOCX, .DOC, .TXT, .MD) cần nhập.',
        'FILE_REQUIRED'
      );
    }
    const draft = await parseUploadedExamFile(req.file.buffer, req.file.originalname);
    res.status(200).json({ success: true, data: { draft } });
  } catch (err) {
    next(err);
  }
};

router.post(
  '/import-file',
  requireAuth,
  requireRole('TEACHER'),
  examFileUpload.single('file'),
  handleImportExamFile
);

router.post(
  '/import-pdf',
  requireAuth,
  requireRole('TEACHER'),
  examFileUpload.single('file'),
  handleImportExamFile
);

// POST /api/exams/seed-sample — Teacher idempotently seeds the real 40-question GS 11 Unit 4 exam
router.post('/seed-sample', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const result = await seedGs11Unit4ForTeacher(req.authUser!.sub);
    res.status(result.created ? 201 : 200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// Units CRUD
router.post('/units', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = createUnitSchema.parse(req.body);
    const unit = await createUnit({ teacherId: req.authUser!.sub, ...body });
    res.status(201).json({ success: true, data: { unit } });
  } catch (err) {
    next(err);
  }
});

router.put('/units/:unitId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = updateUnitSchema.parse(req.body);
    const unit = await updateUnit({
      teacherId: req.authUser!.sub,
      unitId: String(req.params.unitId),
      ...body,
    });
    res.status(200).json({ success: true, data: { unit } });
  } catch (err) {
    next(err);
  }
});

router.delete('/units/:unitId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    await deleteUnit({
      teacherId: req.authUser!.sub,
      unitId: String(req.params.unitId),
    });
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// Exams CRUD
router.post('/', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = createExamSchema.parse(req.body);
    const exam = await createExam({ teacherId: req.authUser!.sub, ...body });
    res.status(201).json({ success: true, data: { exam } });
  } catch (err) {
    next(err);
  }
});

router.get('/:examId', optionalAuth, async (req, res, next) => {
  try {
    const viewer = req.authUser
      ? { userId: req.authUser.sub, role: req.authUser.role }
      : undefined;
    const exam = await getExamById(String(req.params.examId), viewer);
    res.status(200).json({ success: true, data: { exam } });
  } catch (err) {
    next(err);
  }
});

router.put('/:examId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = updateExamSchema.parse(req.body);
    const exam = await updateExam({
      teacherId: req.authUser!.sub,
      examId: String(req.params.examId),
      ...body,
    });
    res.status(200).json({ success: true, data: { exam } });
  } catch (err) {
    next(err);
  }
});

router.delete('/:examId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    await deleteExam({
      teacherId: req.authUser!.sub,
      examId: String(req.params.examId),
    });
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
