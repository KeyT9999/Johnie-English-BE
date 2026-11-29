import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IMistakeNote extends Document {
  studentId: Types.ObjectId;
  examId: Types.ObjectId;
  examTitle: string;
  questionId: number;
  tag: string;
  prompt: string;
  studentAnswer: string;
  correctAnswer: string;
  explanation: string;
  mastered: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const mistakeSchema = new Schema<IMistakeNote>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    examId: {
      type: Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
    },
    examTitle: {
      type: String,
      required: true,
    },
    questionId: {
      type: Number,
      required: true,
    },
    tag: {
      type: String,
      default: 'General',
    },
    prompt: {
      type: String,
      required: true,
    },
    studentAnswer: {
      type: String,
      default: '(Chưa trả lời)',
    },
    correctAnswer: {
      type: String,
      required: true,
    },
    explanation: {
      type: String,
      default: '',
    },
    mastered: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    collection: 'mistakes',
    timestamps: true,
  }
);

mistakeSchema.index({ studentId: 1, examId: 1, questionId: 1 }, { unique: true });

export const MistakeNote = mongoose.model<IMistakeNote>('MistakeNote', mistakeSchema);
