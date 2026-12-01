import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED';

export type ProctoringViolationType =
  | 'FULLSCREEN_EXIT'
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'SPLIT_SCREEN'
  | 'COPY_ATTEMPT'
  | 'PASTE_ATTEMPT'
  | 'DEVTOOLS_SHORTCUT'
  | 'MULTI_SESSION'
  | 'SPEED_ANOMALY';

export const PROCTORING_VIOLATION_TYPES: readonly ProctoringViolationType[] = [
  'FULLSCREEN_EXIT',
  'TAB_SWITCH',
  'WINDOW_BLUR',
  'SPLIT_SCREEN',
  'COPY_ATTEMPT',
  'PASTE_ATTEMPT',
  'DEVTOOLS_SHORTCUT',
  'MULTI_SESSION',
  'SPEED_ANOMALY',
] as const;

export type TrustLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface IProctoringLog {
  type: ProctoringViolationType;
  message: string;
  durationSeconds?: number;
  questionId?: number;
  timestamp: Date;
}

export interface IStudentAnswer {
  questionId: number;
  selectedOptionIds?: string[];
  textAnswer?: string;
}

export interface IQuestionGrade {
  questionId: number;
  isCorrect: boolean | null; // null = awaiting manual grading (Essay)
  earnedPoints: number;
  maxPoints: number;
  needsManualGrading: boolean;
  teacherComment?: string;
}

export interface IAttempt extends Document {
  studentId: Types.ObjectId;
  studentFullName: string;
  assignmentId: Types.ObjectId | null;
  classId: Types.ObjectId | null;
  examId: Types.ObjectId;
  examTitle: string;
  examCode: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: Date;
  expiresAt: Date;
  submittedAt: Date | null;
  timeSpentSeconds: number;
  answers: IStudentAnswer[];
  flaggedQuestionIds: number[];
  grading: IQuestionGrade[];
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  totalQuestions: number;
  earnedPoints: number;
  maxPoints: number;
  score10: number;
  needsManualGrading: boolean;
  teacherFeedback: string;
  gradedAt: Date | null;
  sessionToken: string;
  proctoringLogs: IProctoringLog[];
  violationCount: number;
  totalAwaySeconds: number;
  autoSubmittedByViolation: boolean;
  trustLevel: TrustLevel;
  createdAt: Date;
  updatedAt: Date;
}

const proctoringLogSchema = new Schema<IProctoringLog>(
  {
    type: {
      type: String,
      enum: PROCTORING_VIOLATION_TYPES,
      required: true,
    },
    message: {
      type: String,
      required: true,
      maxlength: 300,
    },
    durationSeconds: {
      type: Number,
      default: undefined,
    },
    questionId: {
      type: Number,
      default: undefined,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { _id: false }
);

const studentAnswerSchema = new Schema<IStudentAnswer>(
  {
    questionId: { type: Number, required: true },
    selectedOptionIds: { type: [String], default: undefined },
    textAnswer: { type: String, default: undefined },
  },
  { _id: false }
);

const questionGradeSchema = new Schema<IQuestionGrade>(
  {
    questionId: { type: Number, required: true },
    isCorrect: { type: Boolean, default: null },
    earnedPoints: { type: Number, default: 0 },
    maxPoints: { type: Number, default: 1 },
    needsManualGrading: { type: Boolean, default: false },
    teacherComment: { type: String, default: '' },
  },
  { _id: false }
);

const attemptSchema = new Schema<IAttempt>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    studentFullName: {
      type: String,
      default: '',
      trim: true,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Assignment',
      default: null,
      index: true,
    },
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'Classroom',
      default: null,
      index: true,
    },
    examId: {
      type: Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
      index: true,
    },
    examTitle: {
      type: String,
      required: true,
    },
    examCode: {
      type: String,
      required: true,
    },
    attemptNumber: {
      type: Number,
      required: true,
      default: 1,
    },
    status: {
      type: String,
      enum: ['IN_PROGRESS', 'SUBMITTED', 'GRADED'],
      default: 'IN_PROGRESS',
      index: true,
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    timeSpentSeconds: {
      type: Number,
      default: 0,
    },
    answers: {
      type: [studentAnswerSchema],
      default: [],
    },
    flaggedQuestionIds: {
      type: [Number],
      default: [],
    },
    grading: {
      type: [questionGradeSchema],
      default: [],
    },
    correctCount: { type: Number, default: 0 },
    wrongCount: { type: Number, default: 0 },
    unansweredCount: { type: Number, default: 0 },
    totalQuestions: { type: Number, default: 0 },
    earnedPoints: { type: Number, default: 0 },
    maxPoints: { type: Number, default: 0 },
    score10: { type: Number, default: 0 },
    needsManualGrading: { type: Boolean, default: false, index: true },
    teacherFeedback: { type: String, default: '' },
    gradedAt: { type: Date, default: null },
    sessionToken: { type: String, default: '' },
    proctoringLogs: { type: [proctoringLogSchema], default: [] },
    violationCount: { type: Number, default: 0 },
    totalAwaySeconds: { type: Number, default: 0 },
    autoSubmittedByViolation: { type: Boolean, default: false },
    trustLevel: {
      type: String,
      enum: ['HIGH', 'MEDIUM', 'LOW'],
      default: 'HIGH',
    },
  },
  {
    collection: 'attempts',
    timestamps: true,
  }
);

attemptSchema.index({ studentId: 1, createdAt: -1 });
attemptSchema.index({ assignmentId: 1, studentId: 1, attemptNumber: 1 });

export const Attempt = mongoose.model<IAttempt>('Attempt', attemptSchema);
