import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import {
  deleteMistakeNote,
  getStudentDashboard,
  getTeacherDashboard,
  listNotifications,
  markAllNotificationsRead,
  toggleMistakeMastered,
} from '../services/dashboard.service.js';

const router = Router();

router.get('/teacher', requireAuth, requireRole('TEACHER'), async (req, res, next) => {
  try {
    const data = await getTeacherDashboard(req.authUser!.sub);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/student', requireAuth, async (req, res, next) => {
  try {
    const data = await getStudentDashboard(req.authUser!.sub);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch('/mistakes/:id/toggle', requireAuth, async (req, res, next) => {
  try {
    const data = await toggleMistakeMastered(req.authUser!.sub, String(req.params.id));
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.delete('/mistakes/:id', requireAuth, async (req, res, next) => {
  try {
    await deleteMistakeNote(req.authUser!.sub, String(req.params.id));
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', requireAuth, async (req, res, next) => {
  try {
    const data = await listNotifications(req.authUser!.sub);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/read-all', requireAuth, async (req, res, next) => {
  try {
    await markAllNotificationsRead(req.authUser!.sub);
    res.status(200).json({ success: true, data: { ok: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
