import mongoose, { Schema, type Document } from 'mongoose';

export type UserRole = 'STUDENT' | 'TEACHER';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface IUserProfile {
  phone?: string | null;
  dateOfBirth?: string | null;
  grade?: number | null;
  className?: string | null;
  school?: string | null;
  targetBand?: string | null;
  bio?: string | null;
}

export interface IUser extends Document {
  googleId: string;
  email: string;
  fullName: string;
  isCustomName: boolean;
  avatar: string | null;
  role: UserRole;
  status: UserStatus;
  profile: IUserProfile;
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
    isCustomName: {
      type: Boolean,
      default: false,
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
      phone: { type: String, default: null },
      dateOfBirth: { type: String, default: null },
      grade: { type: Number, default: null },
      className: { type: String, default: null },
      school: { type: String, default: null },
      targetBand: { type: String, default: null },
      bio: { type: String, default: null },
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
