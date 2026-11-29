import mongoose, { Schema, type Document } from 'mongoose';

export type UserRole = 'STUDENT' | 'TEACHER';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface IUser extends Document {
  googleId: string;
  email: string;
  fullName: string;
  avatar: string | null;
  role: UserRole;
  status: UserStatus;
  profile: {
    grade?: number | null;
    school?: string | null;
    targetBand?: string | null;
  };
  lastLoginAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    googleId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    avatar: {
      type: String,
      default: null,
    },
    role: {
      type: String,
      enum: ['STUDENT', 'TEACHER'],
      default: 'STUDENT',
      index: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
    },
    profile: {
      grade: { type: Number, default: null },
      school: { type: String, default: null },
      targetBand: { type: String, default: null },
    },
    lastLoginAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'users',
    timestamps: true,
  }
);

export const User = mongoose.model<IUser>('User', userSchema);
