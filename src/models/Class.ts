import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type ClassStatus = 'ACTIVE' | 'ARCHIVED';

export interface IClassroom extends Document {
  name: string;
  description: string;
  gradeLabel: string;
  teacherId: Types.ObjectId;
  joinCode: string;
  status: ClassStatus;
  createdAt: Date;
  updatedAt: Date;
}

const classroomSchema = new Schema<IClassroom>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    gradeLabel: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
      default: 'Lớp 11',
    },
    teacherId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    joinCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      index: true,
    },
  },
  {
    collection: 'classes',
    timestamps: true,
  }
);

export const Classroom = mongoose.model<IClassroom>('Classroom', classroomSchema);
