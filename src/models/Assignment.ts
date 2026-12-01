import mongoose, { Schema, type Document, type Types } from 'mongoose';
import type { IExamQuestion, IExamSection } from './Exam.js';

export type AssignmentStatus = 'ACTIVE' | 'CLOSED';

export type AntiCheatMode = 'RELAXED' | 'MONITORED' | 'STRICT';

export interface IAntiCheatConfig {
  mode: AntiCheatMode;
  requireFullscreen: boolean;
  maxViolations: number;
  shuffleOptions: boolean;
  shuffleQuestions: boolean;
  blockCopyPaste: boolean;
  enableWatermark: boolean;
}

export const DEFAULT_ANTI_CHEAT_CONFIG: IAntiCheatConfig = {
  mode: 'MONITORED',
  requireFullscreen: true,
  maxViolations: 3,
  shuffleOptions: true,
  shuffleQuestions: false,
  blockCopyPaste: true,
  enableWatermark: true,
};

export const PRACTICE_ANTI_CHEAT_CONFIG: IAntiCheatConfig = {
  mode: 'RELAXED',
  requireFullscreen: false,
  maxViolations: 3,
  shuffleOptions: false,
  shuffleQuestions: false,
  blockCopyPaste: false,
  enableWatermark: false,
};

export function normalizeAntiCheatConfig(
  raw?: Partial<IAntiCheatConfig> | null
): IAntiCheatConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ANTI_CHEAT_CONFIG };
  }
  const mode: AntiCheatMode =
    raw.mode === 'RELAXED' || raw.mode === 'MONITORED' || raw.mode === 'STRICT'
      ? raw.mode
      : DEFAULT_ANTI_CHEAT_CONFIG.mode;
  const isRelaxed = mode === 'RELAXED';
  const rawMax =
    typeof raw.maxViolations === 'number' && Number.isFinite(raw.maxViolations)
      ? Math.round(raw.maxViolations)
      : DEFAULT_ANTI_CHEAT_CONFIG.maxViolations;
  const maxViolations = Math.min(20, Math.max(1, rawMax));

  return {
    mode,
    requireFullscreen:
      typeof raw.requireFullscreen === 'boolean' ? raw.requireFullscreen : !isRelaxed,
    maxViolations,
    shuffleOptions:
      typeof raw.shuffleOptions === 'boolean' ? raw.shuffleOptions : !isRelaxed,
    shuffleQuestions:
      typeof raw.shuffleQuestions === 'boolean' ? raw.shuffleQuestions : false,
    blockCopyPaste:
      typeof raw.blockCopyPaste === 'boolean' ? raw.blockCopyPaste : !isRelaxed,
    enableWatermark:
      typeof raw.enableWatermark === 'boolean' ? raw.enableWatermark : !isRelaxed,
  };
}

export interface IExamSnapshot {
  code: string;
  title: string;
  subtitle: string;
  gradeCode: string;
  gradeLabel: string;
  unitTitle: string;
  sourceFile: string;
  sourcePages: number;
  sections: IExamSection[];
  questions: IExamQuestion[];
}

export interface IAssignment extends Document {
  teacherId: Types.ObjectId;
  classId: Types.ObjectId;
  examId: Types.ObjectId;
  title: string;
  instructions: string;
  durationMinutes: number;
  dueAt: Date | null;
  maxAttempts: number;
  showAnswersAfterSubmit: boolean;
  status: AssignmentStatus;
  antiCheatConfig?: IAntiCheatConfig;
  examSnapshot: IExamSnapshot;
  createdAt: Date;
  updatedAt: Date;
}

const antiCheatConfigSchema = new Schema<IAntiCheatConfig>(
  {
    mode: {
      type: String,
      enum: ['RELAXED', 'MONITORED', 'STRICT'],
      default: 'MONITORED',
    },
    requireFullscreen: {
      type: Boolean,
      default: true,
    },
    maxViolations: {
      type: Number,
      default: 3,
      min: 1,
      max: 20,
    },
    shuffleOptions: {
      type: Boolean,
      default: true,
    },
    shuffleQuestions: {
      type: Boolean,
      default: false,
    },
    blockCopyPaste: {
      type: Boolean,
      default: true,
    },
    enableWatermark: {
      type: Boolean,
      default: true,
    },
  },
  { _id: false }
);

const assignmentSchema = new Schema<IAssignment>(
  {
    teacherId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'Classroom',
      required: true,
      index: true,
    },
    examId: {
      type: Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    instructions: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 5,
      max: 180,
      default: 45,
    },
    dueAt: {
      type: Date,
      default: null,
    },
    maxAttempts: {
      type: Number,
      default: 1,
      min: 1,
      max: 20,
    },
    showAnswersAfterSubmit: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'CLOSED'],
      default: 'ACTIVE',
      index: true,
    },
    antiCheatConfig: {
      type: antiCheatConfigSchema,
      default: () => ({ ...DEFAULT_ANTI_CHEAT_CONFIG }),
    },
    // Immutable exam version snapshot at assignment creation time
    examSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
  },
  {
    collection: 'assignments',
    timestamps: true,
  }
);

assignmentSchema.index({ classId: 1, status: 1, createdAt: -1 });
assignmentSchema.index({ teacherId: 1, createdAt: -1 });

export const Assignment = mongoose.model<IAssignment>('Assignment', assignmentSchema);
