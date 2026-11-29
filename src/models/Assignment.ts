import mongoose, { Schema, type Document, type Types } from 'mongoose';
import type { IExamQuestion, IExamSection } from './Exam.js';

export type AssignmentStatus = 'ACTIVE' | 'CLOSED';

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
  examSnapshot: IExamSnapshot;
  createdAt: Date;
  updatedAt: Date;
}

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
