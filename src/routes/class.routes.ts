import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import {
  createClassroom,
  deleteClassroom,
  getClassroomStudents,
  joinClassroomByCode,
  listClassroomsForUser,
  regenerateJoinCode,
  removeStudentFromClassroom,
} from '../services/class.service.js';

const router = Router();

const createClassSchema = z.object({
  name: z.string().trim().min(2, 'Tên lớp cần tối thiểu 2 ký tự').max(100),
  description: z.string().trim().max(300).optional(),
  gradeLabel: z.string().trim().min(1, 'Vui lòng chọn khối/trình độ').max(40),
});

const joinClassSchema = z.object({
  joinCode: z
    .string()
    .trim()
    .min(4, 'Mã lớp không hợp lệ')
    .max(16, 'Mã lớp không hợp lệ'),
});

// GET /api/classes — Teacher sees owned classes; Student sees joined classes
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const classes = await listClassroomsForUser({
      userId: req.authUser!.sub,
      role: req.authUser!.role,
    });
    res.status(200).json({
      success: true,
      data: { classes },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/classes — Teacher creates a new classroom with auto-generated unique joinCode
router.post('/', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = createClassSchema.parse(req.body);
    const classroom = await createClassroom({
      teacherId: req.authUser!.sub,
      name: body.name,
      description: body.description,
      gradeLabel: body.gradeLabel,
    });
    res.status(201).json({
      success: true,
      data: { classroom },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/classes/join — Student joins a classroom via joinCode
router.post('/join', requireAuth, async (req, res, next) => {
  try {
    const body = joinClassSchema.parse(req.body);
    const classroom = await joinClassroomByCode({
      studentId: req.authUser!.sub,
      joinCode: body.joinCode,
    });
    res.status(200).json({
      success: true,
      data: { classroom },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/classes/:id/students — Teacher owner inspects student roster
router.get('/:id/students', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const classId = String(req.params.id);
    const result = await getClassroomStudents({
      classId,
      teacherId: req.authUser!.sub,
    });
    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/classes/:id/regenerate-code — Teacher owner generates a fresh joinCode
router.post('/:id/regenerate-code', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const classId = String(req.params.id);
    const classroom = await regenerateJoinCode({
      classId,
      teacherId: req.authUser!.sub,
    });
    res.status(200).json({
      success: true,
      data: { classroom },
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/classes/:id/students/:studentId — Teacher owner removes student from class
router.delete(
  '/:id/students/:studentId',
  requireAuth,
  requireRole('TEACHER'),
  async (req, res, next) => {
    try {
      await removeStudentFromClassroom({
        classId: String(req.params.id),
        studentId: String(req.params.studentId),
        teacherId: req.authUser!.sub,
      });
      res.status(200).json({
        success: true,
        data: { removed: true },
      });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/classes/:id — Teacher owner deletes a class and its memberships
router.delete('/:id', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    await deleteClassroom({
      classId: String(req.params.id),
      teacherId: req.authUser!.sub,
    });
    res.status(200).json({
      success: true,
      data: { deleted: true },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
