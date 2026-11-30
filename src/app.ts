import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import classRoutes from './routes/class.routes.js';
import examRoutes from './routes/exam.routes.js';
import { assignmentRouter, attemptRouter } from './routes/assignment.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import teacherRoutes from './routes/teacher.routes.js';
import vocabRoutes from './routes/vocab.routes.js';
import healthRoutes from './routes/health.routes.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );

  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/classes', classRoutes);
  app.use('/api/exams', examRoutes);
  app.use('/api/assignments', assignmentRouter);
  app.use('/api/attempts', attemptRouter);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/teachers', teacherRoutes);
  app.use('/api/vocab', vocabRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
