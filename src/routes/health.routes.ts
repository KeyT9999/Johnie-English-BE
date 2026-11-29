import { Router } from 'express';
import { getDatabaseState } from '../config/database.js';

const router = Router();

router.get('/', (_req, res) => {
  const dbState = getDatabaseState();
  res.status(dbState === 'connected' ? 200 : 503).json({
    success: dbState === 'connected',
    service: 'johnie-english-api',
    mongodb: dbState,
    timestamp: new Date().toISOString(),
  });
});

export default router;
