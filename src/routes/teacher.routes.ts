import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import {
  addTeacherByEmail,
  listTeachers,
  removeTeacherByEmail,
} from '../services/teacher.service.js';

const router = Router();

const addTeacherSchema = z.object({
  email: z.string().trim().toLowerCase().email('Vui lòng nhập đúng định dạng email hợp lệ.'),
});

// GET /api/teachers — List all teachers (active + invited pending Google login)
router.get('/', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const teachers = await listTeachers(req.authUser!.email);
    res.status(200).json({ success: true, data: { teachers } });
  } catch (err) {
    next(err);
  }
});

// POST /api/teachers — Teacher adds another teacher by email only
router.post('/', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const body = addTeacherSchema.parse(req.body);
    const result = await addTeacherByEmail({
      email: body.email,
      addedByTeacherId: req.authUser!.sub,
      addedByEmail: req.authUser!.email,
    });
    res.status(201).json({
      success: true,
      message: result.upgradedExistingUser
        ? `Đã cấp quyền Giáo viên cho "${body.email}" (tài khoản đã tồn tại được nâng quyền ngay).`
        : `Đã thêm "${body.email}" vào danh sách Giáo viên. Khi người này đăng nhập Google sẽ tự động vào giao diện Giáo viên.`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/teachers/:email — Revoke teacher role / remove pending invite
router.delete('/:email', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const email = decodeURIComponent(String(req.params.email));
    await removeTeacherByEmail({
      email,
      actingTeacherEmail: req.authUser!.email,
    });
    res.status(200).json({
      success: true,
      message: `Đã gỡ quyền Giáo viên của "${email}".`,
      data: { removed: true },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
