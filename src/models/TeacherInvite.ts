import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface ITeacherInvite extends Document {
  email: string;
  addedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const teacherInviteSchema = new Schema<ITeacherInvite>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    addedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'teacher_invites',
    timestamps: true,
  }
);

export const TeacherInvite = mongoose.model<ITeacherInvite>('TeacherInvite', teacherInviteSchema);
