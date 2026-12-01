import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import {
  autosaveAttempt,
  createAssignment,
  deleteAssignment,
  exportAssignmentReportCsv,
  getAssignmentReport,
  getAttemptResult,
  listAssignmentsForUser,
  manualGradeAttempt,
  reportAttemptViolation,
  startOrResumeAttempt,
  submitAttempt,
  updateAssignment,
  updateAssignmentStatus,
} from '../services/assignment.service.js';

export const assignmentRouter = Router();
export const attemptRouter = Router();

const antiCheatConfigSchema = z.object({
  mode: z.enum(['RELAXED', 'MONITORED', 'STRICT']).optional(),
  requireFullscreen: z.boolean().optional(),
  maxViolations: z.coerce.number().int().min(1).max(20).optional(),
  shuffleOptions: z.boolean().optional(),
  shuffleQuestions: z.boolean().optional(),
  blockCopyPaste: z.boolean().optional(),
  enableWatermark: z.boolean().optional(),
});

const createAssignmentSchema = z.object({
  classId: z.string().min(1, 'Vui lòng chọn lớp học'),
  examId: z.string().min(1, 'Vui lòng chọn đề thi'),
  title: z.string().trim().max(180).optional(),
  instructions: z.string().trim().max(500).optional(),
  durationMinutes: z.coerce.number().int().min(5).max(180).optional(),
  dueAt: z.string().nullable().optional(),
  maxAttempts: z.coerce.number().int().min(1).max(20).optional(),
  showAnswersAfterSubmit: z.boolean().optional(),
  antiCheatConfig: antiCheatConfigSchema.optional(),
});

const updateAssignmentSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  instructions: z.string().trim().max(500).optional(),
  durationMinutes: z.coerce.number().int().min(5).max(180).optional(),
  dueAt: z.string().nullable().optional(),
  maxAttempts: z.coerce.number().int().min(1).max(20).optional(),
  showAnswersAfterSubmit: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'CLOSED']).optional(),
  antiCheatConfig: antiCheatConfigSchema.optional(),
});

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'CLOSED']),
});

const startAttemptSchema = z.object({
  assignmentId: z.string().optional(),
  examId: z.string().optional(),
  studentFullName: z.string().trim().min(2, 'Vui lòng nhập đầy đủ họ và tên').max(100).optional(),
});

const answerItemSchema = z.object({
  questionId: z.number().int().positive(),
  selectedOptionIds: z.array(z.string()).optional(),
  textAnswer: z.string().max(10000).optional(),
});

const saveAnswersSchema = z.object({
  answers: z.array(answerItemSchema),
  flaggedQuestionIds: z.array(z.number().int().positive()).optional(),
  sessionToken: z.string().max(128).optional(),
});

const submitAttemptSchema = z.object({
  answers: z.array(answerItemSchema).optional(),
  flaggedQuestionIds: z.array(z.number().int().positive()).optional(),
  sessionToken: z.string().max(128).optional(),
});

const reportViolationSchema = z.object({
  type: z.enum([
    'FULLSCREEN_EXIT',
    'TAB_SWITCH',
    'WINDOW_BLUR',
    'SPLIT_SCREEN',
    'COPY_ATTEMPT',
    'PASTE_ATTEMPT',
    'DEVTOOLS_SHORTCUT',
    'MULTI_SESSION',
    'SPEED_ANOMALY',
  ]),
  message: z.string().trim().max(300).optional(),
  durationSeconds: z.coerce.number().min(0).max(86400).optional(),
  questionId: z.coerce.number().int().positive().optional(),
  sessionToken: z.string().max(128).optional(),
  answers: z.array(answerItemSchema).optional(),
  flaggedQuestionIds: z.array(z.number().int().positive()).optional(),
});

const manualGradeSchema = z.object({
  questionGrades: z.array(
    z.object({
      questionId: z.number().int().positive(),
      earnedPoints: z.number().min(0),
      teacherComment: z.string().max(1000).optional(),
    })
  ),
  teacherFeedback: z.string().max(2000).optional(),
});

// ==================== ASSIGNMENTS ====================

assignmentRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const assignments = await listAssignmentsForUser({
      userId: req.authUser!.sub,
      role: req.authUser!.role,
    });
    res.status(200).json({ success: true, data: { assignments } });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.post('/', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = createAssignmentSchema.parse(req.body);
    const assignment = await createAssignment({
      teacherId: req.authUser!.sub,
      ...body,
    });
    res.status(201).json({ success: true, data: { assignment } });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.patch('/:id/status', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = statusSchema.parse(req.body);
    const updated = await updateAssignmentStatus({
      teacherId: req.authUser!.sub,
      assignmentId: String(req.params.id),
      status: body.status,
    });
    res.status(200).json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.patch('/:id', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = updateAssignmentSchema.parse(req.body);
    const assignment = await updateAssignment({
      teacherId: req.authUser!.sub,
      assignmentId: String(req.params.id),
      ...body,
    });
    res.status(200).json({ success: true, data: { assignment } });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.delete('/:id', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    await deleteAssignment({
      teacherId: req.authUser!.sub,
      assignmentId: String(req.params.id),
    });
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.get('/:id/report', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const report = await getAssignmentReport({
      teacherId: req.authUser!.sub,
      assignmentId: String(req.params.id),
    });
    res.status(200).json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
});

assignmentRouter.get('/:id/export', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const { filename, csv } = await exportAssignmentReportCsv({
      teacherId: req.authUser!.sub,
      assignmentId: String(req.params.id),
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
});

// ==================== SECURE ATTEMPTS & SERVER GRADING ====================

attemptRouter.post('/start', requireAuth, async (req, res, next) => {
  try {
    const body = startAttemptSchema.parse(req.body);
    const data = await startOrResumeAttempt({
      studentId: req.authUser!.sub,
      role: req.authUser!.role,
      assignmentId: body.assignmentId,
      examId: body.examId,
      studentFullName: body.studentFullName,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

attemptRouter.put('/:id/answers', requireAuth, async (req, res, next) => {
  try {
    const body = saveAnswersSchema.parse(req.body);
    const data = await autosaveAttempt({
      studentId: req.authUser!.sub,
      attemptId: String(req.params.id),
      answers: body.answers,
      flaggedQuestionIds: body.flaggedQuestionIds,
      sessionToken: body.sessionToken,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

attemptRouter.post('/:attemptId/violation', requireAuth, async (req, res, next) => {
  try {
    const body = reportViolationSchema.parse(req.body);
    const data = await reportAttemptViolation({
      studentId: req.authUser!.sub,
      attemptId: String(req.params.attemptId),
      type: body.type,
      message: body.message,
      durationSeconds: body.durationSeconds,
      questionId: body.questionId,
      sessionToken: body.sessionToken,
      answers: body.answers,
      flaggedQuestionIds: body.flaggedQuestionIds,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

attemptRouter.post('/:id/submit', requireAuth, async (req, res, next) => {
  try {
    const body =
      req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0
        ? submitAttemptSchema.parse(req.body)
        : undefined;
    const data = await submitAttempt({
      studentId: req.authUser!.sub,
      attemptId: String(req.params.id),
      answers: body?.answers,
      flaggedQuestionIds: body?.flaggedQuestionIds,
      sessionToken: body?.sessionToken,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

attemptRouter.get('/:id/result', requireAuth, async (req, res, next) => {
  try {
    const data = await getAttemptResult({
      userId: req.authUser!.sub,
      role: req.authUser!.role,
      attemptId: String(req.params.id),
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

attemptRouter.post('/:id/grade', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = manualGradeSchema.parse(req.body);
    const data = await manualGradeAttempt({
      teacherId: req.authUser!.sub,
      attemptId: String(req.params.id),
      questionGrades: body.questionGrades,
      teacherFeedback: body.teacherFeedback,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
