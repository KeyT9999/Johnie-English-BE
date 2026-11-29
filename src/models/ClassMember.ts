import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IClassMember extends Document {
  classId: Types.ObjectId;
  studentId: Types.ObjectId;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const classMemberSchema = new Schema<IClassMember>(
  {
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'Classroom',
      required: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'class_members',
    timestamps: true,
  }
);

// Prevent a student from joining the same class twice
classMemberSchema.index({ classId: 1, studentId: 1 }, { unique: true });

export const ClassMember = mongoose.model<IClassMember>('ClassMember', classMemberSchema);
