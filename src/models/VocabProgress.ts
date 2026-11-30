import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type VocabMastery = 'NEW' | 'LEARNING' | 'REVIEW' | 'MASTERED';

export interface IVocabProgress extends Document {
  studentId: Types.ObjectId;
  vocabSetId: Types.ObjectId;
  wordId: string;
  term: string;
  box: number; // 0 = Again, 1 = Hard (1d), 2 = Good (3d), 3 = Mastered (7d+)
  mastery: VocabMastery;
  correctStreak: number;
  wrongCount: number;
  reviewCount: number;
  nextReviewAt: Date;
  lastReviewedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const vocabProgressSchema = new Schema<IVocabProgress>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    vocabSetId: {
      type: Schema.Types.ObjectId,
      ref: 'VocabSet',
      required: true,
      index: true,
    },
    wordId: {
      type: String,
      required: true,
      trim: true,
    },
    term: {
      type: String,
      required: true,
      trim: true,
    },
    box: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    mastery: {
      type: String,
      enum: ['NEW', 'LEARNING', 'REVIEW', 'MASTERED'],
      default: 'LEARNING',
      index: true,
    },
    correctStreak: { type: Number, default: 0 },
    wrongCount: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    nextReviewAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    lastReviewedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'vocab_progress',
    timestamps: true,
  }
);

vocabProgressSchema.index({ studentId: 1, vocabSetId: 1, wordId: 1 }, { unique: true });

export const VocabProgress = mongoose.model<IVocabProgress>('VocabProgress', vocabProgressSchema);
