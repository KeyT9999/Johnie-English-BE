import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { GRADE_LEVEL_CODES, type GradeLevelCode } from '../config/grades.js';

export type OptionId = 'A' | 'B' | 'C' | 'D';
export type ExamStatus = 'DRAFT' | 'PUBLISHED';

export type QuestionType =
  | 'CLOZE_CHOICE'
  | 'SENTENCE_ARRANGEMENT'
  | 'PASSAGE_COMPLETION'
  | 'READING_COMPREHENSION'
  | 'MULTIPLE_CHOICE'
  | 'MULTIPLE_SELECT'
  | 'TRUE_FALSE'
  | 'FILL_IN_BLANK'
  | 'ESSAY_WRITING';

export interface IQuestionOption {
  id: OptionId;
  text: string;
}

export interface IArrangementLine {
  label: string;
  speaker?: string;
  text: string;
}

export interface IArrangementContext {
  header?: string;
  intro?: string;
  lines: IArrangementLine[];
  closing?: string;
  signature?: string;
  source?: string;
}

export interface IExamQuestion {
  id: number;
  sectionId: string;
  type: QuestionType;
  skill: 'LISTENING' | 'READING' | 'SPEAKING' | 'WRITING' | 'VOCAB_GRAMMAR';
  tag: string;
  prompt: string;
  arrangementContext?: IArrangementContext;
  options: IQuestionOption[];
  correctOptionId?: OptionId;
  correctOptionIds?: OptionId[];
  acceptedAnswers?: string[];
  explanation: string;
  points: number;
  verified: boolean;
}

export interface IExamPassage {
  title?: string;
  tagline?: string;
  style: 'advertisement' | 'leaflet' | 'editorial' | 'academic';
  paragraphs: string[];
  callout?: string;
  source?: string;
}

export interface IExamSection {
  id: string;
  code: string;
  shortTitle: string;
  title: string;
  instruction: string;
  accentHex: string;
  accentTextHex: string;
  passage?: IExamPassage;
  questionIds: number[];
}

export interface IExam extends Document {
  teacherId: Types.ObjectId;
  gradeCode: GradeLevelCode;
  unitId: Types.ObjectId;
  code: string;
  title: string;
  subtitle: string;
  sourceFile: string;
  sourcePages: number;
  durationMinutes: number;
  status: ExamStatus;
  sections: IExamSection[];
  questions: IExamQuestion[];
  createdAt: Date;
  updatedAt: Date;
}

const optionSchema = new Schema<IQuestionOption>(
  {
    id: { type: String, enum: ['A', 'B', 'C', 'D'], required: true },
    text: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const arrangementLineSchema = new Schema<IArrangementLine>(
  {
    label: { type: String, required: true },
    speaker: { type: String },
    text: { type: String, required: true },
  },
  { _id: false }
);

const arrangementContextSchema = new Schema<IArrangementContext>(
  {
    header: { type: String },
    intro: { type: String },
    lines: { type: [arrangementLineSchema], default: [] },
    closing: { type: String },
    signature: { type: String },
    source: { type: String },
  },
  { _id: false }
);

const questionSchema = new Schema<IExamQuestion>(
  {
    id: { type: Number, required: true },
    sectionId: { type: String, required: true },
    type: {
      type: String,
      enum: [
        'CLOZE_CHOICE',
        'SENTENCE_ARRANGEMENT',
        'PASSAGE_COMPLETION',
        'READING_COMPREHENSION',
        'MULTIPLE_CHOICE',
        'MULTIPLE_SELECT',
        'TRUE_FALSE',
        'FILL_IN_BLANK',
        'ESSAY_WRITING',
      ],
      default: 'MULTIPLE_CHOICE',
    },
    skill: {
      type: String,
      enum: ['LISTENING', 'READING', 'SPEAKING', 'WRITING', 'VOCAB_GRAMMAR'],
      default: 'VOCAB_GRAMMAR',
    },
    tag: { type: String, default: 'General', trim: true },
    prompt: { type: String, required: true, trim: true },
    arrangementContext: { type: arrangementContextSchema, default: undefined },
    options: { type: [optionSchema], default: [] },
    correctOptionId: { type: String, enum: ['A', 'B', 'C', 'D'], default: 'A' },
    correctOptionIds: { type: [String], default: undefined },
    acceptedAnswers: { type: [String], default: undefined },
    explanation: { type: String, default: '', trim: true },
    points: { type: Number, default: 1, min: 0.25 },
    verified: { type: Boolean, default: true },
  },
  { _id: false }
);

const passageSchema = new Schema<IExamPassage>(
  {
    title: { type: String },
    tagline: { type: String },
    style: {
      type: String,
      enum: ['advertisement', 'leaflet', 'editorial', 'academic'],
      default: 'editorial',
    },
    paragraphs: { type: [String], default: [] },
    callout: { type: String },
    source: { type: String },
  },
  { _id: false }
);

const sectionSchema = new Schema<IExamSection>(
  {
    id: { type: String, required: true },
    code: { type: String, required: true },
    shortTitle: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    instruction: { type: String, default: '', trim: true },
    accentHex: { type: String, default: '#2F63E0' },
    accentTextHex: { type: String, default: '#FFFFFF' },
    passage: { type: passageSchema, default: undefined },
    questionIds: { type: [Number], default: [] },
  },
  { _id: false }
);

const examSchema = new Schema<IExam>(
  {
    teacherId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    gradeCode: {
      type: String,
      enum: GRADE_LEVEL_CODES,
      required: true,
      index: true,
    },
    unitId: {
      type: Schema.Types.ObjectId,
      ref: 'CurriculumUnit',
      required: true,
      index: true,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    subtitle: {
      type: String,
      default: '',
      trim: true,
      maxlength: 240,
    },
    sourceFile: {
      type: String,
      default: 'Soạn trực tiếp trên hệ thống',
      trim: true,
    },
    sourcePages: {
      type: Number,
      default: 1,
      min: 1,
    },
    durationMinutes: {
      type: Number,
      default: 45,
      min: 5,
      max: 180,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED'],
      default: 'DRAFT',
      index: true,
    },
    sections: {
      type: [sectionSchema],
      default: [],
    },
    questions: {
      type: [questionSchema],
      default: [],
    },
  },
  {
    collection: 'exams',
    timestamps: true,
  }
);

examSchema.index({ teacherId: 1, gradeCode: 1, unitId: 1, createdAt: -1 });
examSchema.index({ status: 1, gradeCode: 1, unitId: 1 });

export const Exam = mongoose.model<IExam>('Exam', examSchema);
