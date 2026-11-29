import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { GRADE_LEVEL_CODES, type GradeLevelCode } from '../config/grades.js';

export interface ICurriculumUnit extends Document {
  teacherId: Types.ObjectId;
  gradeCode: GradeLevelCode;
  unitNumber: number;
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const unitSchema = new Schema<ICurriculumUnit>(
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
    unitNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 99,
      default: 1,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
  },
  {
    collection: 'units',
    timestamps: true,
  }
);

unitSchema.index({ teacherId: 1, gradeCode: 1, unitNumber: 1 });

export const CurriculumUnit = mongoose.model<ICurriculumUnit>('CurriculumUnit', unitSchema);
