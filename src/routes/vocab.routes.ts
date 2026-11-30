import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import {
  aiExtractVocabFromExam,
  aiGenerateVocabDraft,
  aiLookupWord,
  createVocabSet,
  deletePersonalWord,
  deleteVocabSet,
  getVocabLibraryTree,
  getVocabSetById,
  listPersonalWords,
  recordVocabReview,
  savePersonalWord,
  togglePersonalWordMastered,
  updateVocabSet,
} from '../services/vocab.service.js';

const router = Router();

const wordSchema = z.object({
  id: z.string().trim().optional(),
  term: z.string().trim().min(1, 'Từ tiếng Anh không được để trống').max(120),
  partOfSpeech: z.string().trim().max(30).default('n'),
  ipa: z.string().trim().max(100).default(''),
  meaningVi: z.string().trim().min(1, 'Nghĩa tiếng Việt không được để trống').max(220),
  definitionEn: z.string().trim().max(280).default(''),
  example: z.string().trim().max(360).default(''),
  exampleVi: z.string().trim().max(360).default(''),
  collocations: z.array(z.string().trim()).default([]),
  wordFamily: z.array(z.string().trim()).default([]),
  synonyms: z.array(z.string().trim()).default([]),
  level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1']).default('B1'),
});

const createSetSchema = z.object({
  unitId: z.string().min(1, 'Vui lòng chọn Unit'),
  title: z.string().trim().min(2, 'Tên bộ từ cần tối thiểu 2 ký tự').max(160),
  description: z.string().trim().max(300).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).default('PUBLISHED'),
  words: z.array(wordSchema).min(1, 'Bộ từ vựng cần ít nhất 1 từ'),
});

const updateSetSchema = z.object({
  unitId: z.string().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(300).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  words: z.array(wordSchema).min(1).optional(),
});

const aiGenerateSchema = z.object({
  unitId: z.string().min(1),
  mode: z.enum(['word_list', 'topic']),
  input: z.string().trim().min(2, 'Vui lòng nhập danh sách từ hoặc chủ đề').max(3000),
  count: z.coerce.number().int().min(4).max(25).optional(),
});

const reviewSchema = z.object({
  items: z
    .array(
      z.object({
        wordId: z.string().min(1),
        rating: z.enum(['AGAIN', 'HARD', 'GOOD', 'EASY']),
      })
    )
    .min(1),
});

const personalWordSchema = wordSchema.extend({
  sourceLabel: z.string().trim().max(120).optional(),
});

const lookupSchema = z.object({
  term: z.string().trim().min(1).max(80),
  context: z.string().trim().max(300).optional(),
});

// GET /api/vocab/tree — Teacher's own sets or Student's enrolled teachers' published sets + SRS stats
router.get('/tree', requireAuth, async (req, res, next) => {
  try {
    const data = await getVocabLibraryTree({
      userId: req.authUser!.sub,
      role: req.authUser!.role,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Personal Wordbook + AI Dictionary Lookup
router.get('/personal', requireAuth, async (req, res, next) => {
  try {
    const words = await listPersonalWords(req.authUser!.sub);
    res.status(200).json({ success: true, data: { words } });
  } catch (err) {
    next(err);
  }
});

router.post('/personal', requireAuth, async (req, res, next) => {
  try {
    const body = personalWordSchema.parse(req.body);
    const word = await savePersonalWord(req.authUser!.sub, body);
    res.status(201).json({ success: true, data: { word } });
  } catch (err) {
    next(err);
  }
});

router.patch('/personal/:wordId/toggle', requireAuth, async (req, res, next) => {
  try {
    const word = await togglePersonalWordMastered(req.authUser!.sub, String(req.params.wordId));
    res.status(200).json({ success: true, data: { word } });
  } catch (err) {
    next(err);
  }
});

router.delete('/personal/:wordId', requireAuth, async (req, res, next) => {
  try {
    await deletePersonalWord(req.authUser!.sub, String(req.params.wordId));
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.post('/lookup', requireAuth, async (req, res, next) => {
  try {
    const body = lookupSchema.parse(req.body);
    const result = await aiLookupWord(body.term, body.context);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// Teacher AI Generators
router.post('/ai-generate', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = aiGenerateSchema.parse(req.body);
    const draft = await aiGenerateVocabDraft({
      teacherId: req.authUser!.sub,
      ...body,
    });
    res.status(200).json({ success: true, data: { draft } });
  } catch (err) {
    next(err);
  }
});

router.post('/ai-from-exam/:examId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const count = req.body?.count ? Number(req.body.count) : undefined;
    const draft = await aiExtractVocabFromExam({
      teacherId: req.authUser!.sub,
      examId: String(req.params.examId),
      count,
    });
    res.status(200).json({ success: true, data: { draft } });
  } catch (err) {
    next(err);
  }
});

// Vocab Set CRUD & SRS Review
router.post('/sets', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = createSetSchema.parse(req.body);
    const set = await createVocabSet({
      teacherId: req.authUser!.sub,
      ...body,
    });
    res.status(201).json({ success: true, data: { set } });
  } catch (err) {
    next(err);
  }
});

router.get('/sets/:setId', requireAuth, async (req, res, next) => {
  try {
    const set = await getVocabSetById(String(req.params.setId), {
      userId: req.authUser!.sub,
      role: req.authUser!.role,
    });
    res.status(200).json({ success: true, data: { set } });
  } catch (err) {
    next(err);
  }
});

router.put('/sets/:setId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = updateSetSchema.parse(req.body);
    const set = await updateVocabSet({
      teacherId: req.authUser!.sub,
      setId: String(req.params.setId),
      ...body,
    });
    res.status(200).json({ success: true, data: { set } });
  } catch (err) {
    next(err);
  }
});

router.delete('/sets/:setId', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    await deleteVocabSet({
      teacherId: req.authUser!.sub,
      setId: String(req.params.setId),
    });
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.post('/sets/:setId/review', requireAuth, async (req, res, next) => {
  try {
    const body = reviewSchema.parse(req.body);
    const result = await recordVocabReview({
      studentId: req.authUser!.sub,
      setId: String(req.params.setId),
      items: body.items,
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
