import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';
import { User, type IUser, type UserRole } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { HttpError } from '../middlewares/error.middleware.js';
import { isTeacherEmail } from './teacher.service.js';

const googleClient = new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export interface UserDto {
  id: string;
  email: string;
  fullName: string;
  isCustomName: boolean;
  avatar: string | null;
  role: UserRole;
  status: string;
  profile: {
    phone?: string | null;
    dateOfBirth?: string | null;
    grade?: number | null;
    className?: string | null;
    school?: string | null;
    targetBand?: string | null;
    bio?: string | null;
  };
  lastLoginAt: string;
  createdAt: string;
}

export function toUserDto(user: IUser): UserDto {
  return {
    id: user._id.toString(),
    email: user.email,
    fullName: user.fullName,
    isCustomName: Boolean(user.isCustomName),
    avatar: user.avatar,
    role: user.role,
    status: user.status,
    profile: {
      phone: user.profile?.phone ?? null,
      dateOfBirth: user.profile?.dateOfBirth ?? null,
      grade: user.profile?.grade ?? null,
      className: user.profile?.className ?? null,
      school: user.profile?.school ?? null,
      targetBand: user.profile?.targetBand ?? null,
      bio: user.profile?.bio ?? null,
    },
    lastLoginAt: user.lastLoginAt.toISOString(),
    createdAt: user.createdAt.toISOString(),
  };
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signAccessToken(user: IUser): string {
  const payload: AccessTokenPayload = {
    sub: user._id.toString(),
    email: user.email,
    role: user.role,
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
}

async function issueRefreshToken(
  userId: IUser['_id'],
  meta: { userAgent?: string; ipAddress?: string }
): Promise<{ rawRefreshToken: string; expiresAt: Date }> {
  const rawRefreshToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId,
    tokenHash,
    expiresAt,
    userAgent: meta.userAgent ?? null,
    ipAddress: meta.ipAddress ?? null,
  });

  return { rawRefreshToken, expiresAt };
}

export async function loginWithGoogle(params: {
  credential: string;
  userAgent?: string;
  ipAddress?: string;
}): Promise<{
  user: UserDto;
  accessToken: string;
  rawRefreshToken: string;
  refreshExpiresAt: Date;
}> {
  let ticket;
  try {
    ticket = await googleClient.verifyIdToken({
      idToken: params.credential,
      audience: env.GOOGLE_CLIENT_ID,
    });
  } catch {
    throw new HttpError(401, 'Token Google không hợp lệ hoặc đã hết hạn.', 'INVALID_GOOGLE_TOKEN');
  }

  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new HttpError(401, 'Không thể đọc thông tin tài khoản Google.', 'GOOGLE_PAYLOAD_INVALID');
  }

  if (!payload.email_verified) {
    throw new HttpError(403, 'Email Google chưa được xác minh.', 'EMAIL_NOT_VERIFIED');
  }

  const email = payload.email.toLowerCase();
  const isWhitelistedTeacher = await isTeacherEmail(email);

  let user = await User.findOne({
    $or: [{ googleId: payload.sub }, { email }],
  });

  if (!user) {
    // Auto-detect role: TEACHER if email is in TEACHER_EMAILS, otherwise default to STUDENT
    user = await User.create({
      googleId: payload.sub,
      email,
      fullName: payload.name?.trim() || email.split('@')[0],
      avatar: payload.picture ?? null,
      role: isWhitelistedTeacher ? 'TEACHER' : 'STUDENT',
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    });
  } else {
    if (user.status === 'SUSPENDED') {
      throw new HttpError(403, 'Tài khoản này đã bị tạm khóa.', 'ACCOUNT_SUSPENDED');
    }
    user.googleId = payload.sub;
    if (!user.isCustomName && payload.name?.trim()) {
      user.fullName = payload.name.trim();
    }
    user.avatar = payload.picture ?? user.avatar;
    if (isWhitelistedTeacher && user.role !== 'TEACHER') {
      user.role = 'TEACHER';
    }
    user.lastLoginAt = new Date();
    await user.save();
  }

  const accessToken = signAccessToken(user);
  const { rawRefreshToken, expiresAt } = await issueRefreshToken(user._id, {
    userAgent: params.userAgent,
    ipAddress: params.ipAddress,
  });

  return {
    user: toUserDto(user),
    accessToken,
    rawRefreshToken,
    refreshExpiresAt: expiresAt,
  };
}

export async function rotateRefreshToken(params: {
  rawRefreshToken: string;
  userAgent?: string;
  ipAddress?: string;
}): Promise<{
  user: UserDto;
  accessToken: string;
  rawRefreshToken: string;
  refreshExpiresAt: Date;
}> {
  const tokenHash = hashToken(params.rawRefreshToken);
  const existing = await RefreshToken.findOne({ tokenHash });

  if (!existing) {
    throw new HttpError(401, 'Phiên đăng nhập không tồn tại.', 'REFRESH_NOT_FOUND');
  }

  if (existing.revokedAt) {
    await RefreshToken.updateMany(
      { userId: existing.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    throw new HttpError(401, 'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.', 'REFRESH_REUSED');
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(401, 'Phiên đăng nhập đã hết hạn.', 'REFRESH_EXPIRED');
  }

  const user = await User.findById(existing.userId);
  if (!user || user.status === 'SUSPENDED') {
    throw new HttpError(401, 'Tài khoản không khả dụng.', 'USER_UNAVAILABLE');
  }

  // Keep teacher emails (env + MongoDB teacher_invites) automatically synced even on refresh
  if ((await isTeacherEmail(user.email)) && user.role !== 'TEACHER') {
    user.role = 'TEACHER';
    await user.save();
  }

  existing.revokedAt = new Date();
  await existing.save();

  const accessToken = signAccessToken(user);
  const { rawRefreshToken, expiresAt } = await issueRefreshToken(user._id, {
    userAgent: params.userAgent,
    ipAddress: params.ipAddress,
  });

  return {
    user: toUserDto(user),
    accessToken,
    rawRefreshToken,
    refreshExpiresAt: expiresAt,
  };
}

export async function revokeRefreshToken(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  await RefreshToken.updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function getUserById(userId: string): Promise<UserDto> {
  const user = await User.findById(userId);
  if (!user) {
    throw new HttpError(404, 'Không tìm thấy tài khoản.', 'USER_NOT_FOUND');
  }
  return toUserDto(user);
}

export interface UpdateProfileInput {
  fullName?: string;
  profile?: {
    phone?: string | null;
    dateOfBirth?: string | null;
    grade?: number | null;
    className?: string | null;
    school?: string | null;
    targetBand?: string | null;
    bio?: string | null;
  };
}

function normalizeOptionalText(val: string | null | undefined, maxLen: number): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput
): Promise<UserDto> {
  const user = await User.findById(userId);
  if (!user) {
    throw new HttpError(404, 'Không tìm thấy tài khoản.', 'USER_NOT_FOUND');
  }

  if (input.fullName !== undefined) {
    const cleaned = input.fullName.trim().replace(/\s+/g, ' ');
    if (cleaned.length < 2) {
      throw new HttpError(400, 'Họ và tên phải có ít nhất 2 ký tự.', 'INVALID_FULL_NAME');
    }
    user.fullName = cleaned.slice(0, 100);
    user.isCustomName = true;
  }

  if (input.profile) {
    const current = user.profile ?? {};
    const nextPhone = normalizeOptionalText(input.profile.phone, 25);
    const nextDob = normalizeOptionalText(input.profile.dateOfBirth, 20);
    const nextClassName = normalizeOptionalText(input.profile.className, 40);
    const nextSchool = normalizeOptionalText(input.profile.school, 150);
    const nextTargetBand = normalizeOptionalText(input.profile.targetBand, 80);
    const nextBio = normalizeOptionalText(input.profile.bio, 500);

    user.profile = {
      phone: nextPhone !== undefined ? nextPhone : (current.phone ?? null),
      dateOfBirth: nextDob !== undefined ? nextDob : (current.dateOfBirth ?? null),
      grade: input.profile.grade !== undefined ? input.profile.grade : (current.grade ?? null),
      className: nextClassName !== undefined ? nextClassName : (current.className ?? null),
      school: nextSchool !== undefined ? nextSchool : (current.school ?? null),
      targetBand: nextTargetBand !== undefined ? nextTargetBand : (current.targetBand ?? null),
      bio: nextBio !== undefined ? nextBio : (current.bio ?? null),
    };
    user.markModified('profile');
  }

  await user.save();
  return toUserDto(user);
}
