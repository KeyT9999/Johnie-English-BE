import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Classroom } from '../models/Class.js';
import { Exam } from '../models/Exam.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { TeacherInvite } from '../models/TeacherInvite.js';
import { CurriculumUnit } from '../models/Unit.js';
import { User } from '../models/User.js';
import { HttpError } from '../middlewares/error.middleware.js';

export interface TeacherEntryDto {
  email: string;
  userId: string | null;
  fullName: string | null;
  avatar: string | null;
  status: 'ACTIVE' | 'PENDING';
  isRoot: boolean;
  isSelf: boolean;
  classCount: number;
  unitCount: number;
  examCount: number;
  addedByEmail: string | null;
  createdAt: string;
}

/**
 * Checks whether an email is authorized as a TEACHER via env TEACHER_EMAILS or MongoDB teacher_invites.
 */
export async function isTeacherEmail(email: string): Promise<boolean> {
  const lower = email.trim().toLowerCase();
  if (!lower) return false;
  if (env.teacherEmailSet.has(lower)) return true;
  const invite = await TeacherInvite.exists({ email: lower });
  return Boolean(invite);
}

export async function listTeachers(currentTeacherEmail: string): Promise<TeacherEntryDto[]> {
  const currentLower = currentTeacherEmail.trim().toLowerCase();

  const [teacherUsers, invites] = await Promise.all([
    User.find({ role: 'TEACHER' }).sort({ createdAt: 1 }),
    TeacherInvite.find().sort({ createdAt: -1 }),
  ]);

  const userIds = teacherUsers.map((u) => u._id);
  const addedByIds = [
    ...new Set(invites.map((i) => i.addedBy?.toString()).filter((x): x is string => Boolean(x))),
  ].map((id) => new Types.ObjectId(id));

  const [classCounts, unitCounts, examCounts, inviterUsers] = await Promise.all([
    userIds.length > 0
      ? Classroom.aggregate<{ _id: Types.ObjectId; count: number }>([
          { $match: { teacherId: { $in: userIds } } },
          { $group: { _id: '$teacherId', count: { $sum: 1 } } },
        ])
      : [],
    userIds.length > 0
      ? CurriculumUnit.aggregate<{ _id: Types.ObjectId; count: number }>([
          { $match: { teacherId: { $in: userIds } } },
          { $group: { _id: '$teacherId', count: { $sum: 1 } } },
        ])
      : [],
    userIds.length > 0
      ? Exam.aggregate<{ _id: Types.ObjectId; count: number }>([
          { $match: { teacherId: { $in: userIds } } },
          { $group: { _id: '$teacherId', count: { $sum: 1 } } },
        ])
      : [],
    addedByIds.length > 0 ? User.find({ _id: { $in: addedByIds } }).select('email') : [],
  ]);

  const classMap = new Map(classCounts.map((r) => [r._id.toString(), r.count]));
  const unitMap = new Map(unitCounts.map((r) => [r._id.toString(), r.count]));
  const examMap = new Map(examCounts.map((r) => [r._id.toString(), r.count]));
  const inviterMap = new Map(inviterUsers.map((u) => [u._id.toString(), u.email]));

  const inviteByEmail = new Map(invites.map((inv) => [inv.email.toLowerCase(), inv]));
  const userByEmail = new Map(teacherUsers.map((u) => [u.email.toLowerCase(), u]));

  const allEmails = new Set<string>();
  env.teacherEmailSet.forEach((e) => allEmails.add(e));
  teacherUsers.forEach((u) => allEmails.add(u.email.toLowerCase()));
  invites.forEach((inv) => allEmails.add(inv.email.toLowerCase()));

  const entries: TeacherEntryDto[] = [];
  for (const email of allEmails) {
    const user = userByEmail.get(email) ?? null;
    const inv = inviteByEmail.get(email) ?? null;
    const uid = user?._id.toString() ?? null;
    entries.push({
      email,
      userId: uid,
      fullName: user?.fullName ?? null,
      avatar: user?.avatar ?? null,
      status: user ? 'ACTIVE' : 'PENDING',
      isRoot: env.teacherEmailSet.has(email),
      isSelf: email === currentLower,
      classCount: uid ? (classMap.get(uid) ?? 0) : 0,
      unitCount: uid ? (unitMap.get(uid) ?? 0) : 0,
      examCount: uid ? (examMap.get(uid) ?? 0) : 0,
      addedByEmail: inv?.addedBy ? (inviterMap.get(inv.addedBy.toString()) ?? null) : null,
      createdAt: (inv?.createdAt ?? user?.createdAt ?? new Date()).toISOString(),
    });
  }

  // Sort: self/root first, then active, then pending newest
  entries.sort((a, b) => {
    if (a.isRoot !== b.isRoot) return a.isRoot ? -1 : 1;
    if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });

  return entries;
}

export async function addTeacherByEmail(params: {
  email: string;
  addedByTeacherId: string;
  addedByEmail: string;
}): Promise<{ teacher: TeacherEntryDto; upgradedExistingUser: boolean }> {
  const email = params.email.trim().toLowerCase();

  const existingInvite = await TeacherInvite.findOne({ email });
  const existingUser = await User.findOne({ email });

  if (env.teacherEmailSet.has(email) || (existingInvite && existingUser?.role === 'TEACHER')) {
    throw new HttpError(409, `Email "${email}" đã là tài khoản Giáo viên.`, 'ALREADY_TEACHER');
  }

  if (existingInvite && !existingUser) {
    throw new HttpError(
      409,
      `Email "${email}" đã có trong danh sách Giáo viên (đang chờ đăng nhập Google).`,
      'ALREADY_INVITED'
    );
  }

  const inv =
    existingInvite ??
    (await TeacherInvite.create({
      email,
      addedBy: new Types.ObjectId(params.addedByTeacherId),
    }));

  let upgradedExistingUser = false;
  if (existingUser && existingUser.role !== 'TEACHER') {
    existingUser.role = 'TEACHER';
    await existingUser.save();
    upgradedExistingUser = true;
  }

  const uid = existingUser?._id.toString() ?? null;
  return {
    upgradedExistingUser,
    teacher: {
      email,
      userId: uid,
      fullName: existingUser?.fullName ?? null,
      avatar: existingUser?.avatar ?? null,
      status: existingUser ? 'ACTIVE' : 'PENDING',
      isRoot: false,
      isSelf: email === params.addedByEmail.toLowerCase(),
      classCount: 0,
      unitCount: 0,
      examCount: 0,
      addedByEmail: params.addedByEmail.toLowerCase(),
      createdAt: inv.createdAt.toISOString(),
    },
  };
}

export async function removeTeacherByEmail(params: {
  email: string;
  actingTeacherEmail: string;
}): Promise<void> {
  const email = params.email.trim().toLowerCase();

  if (email === params.actingTeacherEmail.trim().toLowerCase()) {
    throw new HttpError(400, 'Bạn không thể tự gỡ quyền Giáo viên của chính mình.', 'CANNOT_REMOVE_SELF');
  }
  if (env.teacherEmailSet.has(email)) {
    throw new HttpError(
      400,
      'Không thể gỡ tài khoản Giáo viên quản trị gốc (cấu hình trong hệ thống).',
      'CANNOT_REMOVE_ROOT_TEACHER'
    );
  }

  const [invRes, existingUser] = await Promise.all([
    TeacherInvite.deleteOne({ email }),
    User.findOne({ email }),
  ]);

  let downgraded = false;
  if (existingUser && existingUser.role === 'TEACHER') {
    existingUser.role = 'STUDENT';
    await existingUser.save();
    await RefreshToken.updateMany(
      { userId: existingUser._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    downgraded = true;
  }

  if (invRes.deletedCount === 0 && !downgraded) {
    throw new HttpError(404, `Không tìm thấy giáo viên với email "${email}".`, 'TEACHER_NOT_FOUND');
  }
}
