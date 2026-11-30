import mongoose, { Schema, type Document, type Types } from 'mongoose';
import type { CefrLevel } from './VocabSet.js';

export interface IPersonalWord extends Document {
  userId: Types.ObjectId;
  term: string;
  termLower: string;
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
  sourceLabel: string;
  mastered: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const personalWordSchema = new Schema<IPersonalWord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    term: { type: String, required: true, trim: true, maxlength: 120 },
    termLower: { type: String, required: true, lowercase: true, trim: true },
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
    sourceLabel: { type: String, default: 'Sổ từ cá nhân', trim: true, maxlength: 120 },
    mastered: { type: Boolean, default: false, index: true },
  },
  {
    collection: 'personal_words',
    timestamps: true,
  }
);

personalWordSchema.index({ userId: 1, termLower: 1 }, { unique: true });

export const PersonalWord = mongoose.model<IPersonalWord>('PersonalWord', personalWordSchema);
