import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  MONGODB_URL: z.string().min(1, 'MONGODB_URL is required'),
  GOOGLE_CLIENT_ID: z.string().min(1, 'GOOGLE_CLIENT_ID is required'),
  GOOGLE_CLIENT_SECRET: z.string().min(1, 'GOOGLE_CLIENT_SECRET is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(14),
  TEACHER_EMAILS: z.string().default(''),
  DEEPSEEK_API_KEY: z.string().optional().default(''),
  DEEPSEEK_API_BASE: z.string().optional().default('https://api.deepseek.com'),
  DEEPSEEK_MODEL: z.string().optional().default('deepseek-chat'),
  SILICONFLOW_API_KEY: z.string().optional().default(''),
  SILICONFLOW_API_BASE: z.string().optional().default('https://api.siliconflow.com/v1'),
  SILICONFLOW_MODEL: z.string().optional().default('deepseek-ai/DeepSeek-V3'),
  XKIRO_API_KEY: z.string().optional().default(''),
  XKIRO_API_BASE: z.string().optional().default('https://api.xkiro.com/v1'),
  XKIRO_MODEL: z.string().optional().default('cohere/command-a'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const teacherEmailSet = new Set(
  parsed.data.TEACHER_EMAILS.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  teacherEmailSet,
};
