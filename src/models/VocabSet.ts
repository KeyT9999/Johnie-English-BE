import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { GRADE_LEVEL_CODES, type GradeLevelCode } from '../config/grades.js';

export type VocabSetStatus = 'DRAFT' | 'PUBLISHED';
export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

export interface IVocabWord {
  id: string;
  term: string;
  partOfSpeech: string;
  ipa: string;
  meaningVi: string;
  definitionEn: string;
  example: string;
  exampleVi: string;
  collocations: string[];
  wordFamily: string[];
  synonyms: string[];
  level: CefrLevel;
}

export interface IVocabSet extends Document {
  teacherId: Types.ObjectId;
  gradeCode: GradeLevelCode;
  unitId: Types.ObjectId;
  title: string;
  description: string;
  status: VocabSetStatus;
  words: IVocabWord[];
  createdAt: Date;
  updatedAt: Date;
}

const vocabWordSchema = new Schema<IVocabWord>(
  {
    id: { type: String, required: true, trim: true },
    term: { type: String, required: true, trim: true, maxlength: 120 },
    partOfSpeech: { type: String, default: 'n', trim: true, maxlength: 30 },
    ipa: { type: String, default: '', trim: true, maxlength: 100 },
    meaningVi: { type: String, required: true, trim: true, maxlength: 220 },
    definitionEn: { type: String, default: '', trim: true, maxlength: 280 },
    example: { type: String, default: '', trim: true, maxlength: 360 },
    exampleVi: { type: String, default: '', trim: true, maxlength: 360 },
    collocations: { type: [String], default: [] },
    wordFamily: { type: [String], default: [] },
    synonyms: { type: [String], default: [] },
    level: {
      type: String,
      enum: ['A1', 'A2', 'B1', 'B2', 'C1'],
      default: 'B1',
    },
  },
  { _id: false }
);

const vocabSetSchema = new Schema<IVocabSet>(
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
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED'],
      default: 'PUBLISHED',
      index: true,
    },
    words: {
      type: [vocabWordSchema],
      default: [],
    },
  },
  {
    collection: 'vocab_sets',
    timestamps: true,
  }
);

vocabSetSchema.index({ teacherId: 1, gradeCode: 1, unitId: 1, createdAt: -1 });
vocabSetSchema.index({ status: 1, teacherId: 1 });

export const VocabSet = mongoose.model<IVocabSet>('VocabSet', vocabSetSchema);
