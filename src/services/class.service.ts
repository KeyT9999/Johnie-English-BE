import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { Classroom, type IClassroom } from '../models/Class.js';
import { ClassMember } from '../models/ClassMember.js';
import { User, type IUser, type UserRole } from '../models/User.js';
import { HttpError } from '../middlewares/error.middleware.js';

const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface TeacherSummaryDto {
  id: string;
  fullName: string;
  email: string;
  avatar: string | null;
}

export interface ClassroomDto {
  id: string;
  name: string;
  description: string;
  gradeLabel: string;
  joinCode: string;
  status: string;
  studentCount: number;
  teacher: TeacherSummaryDto | null;
  joinedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClassStudentDto {
  id: string;
  fullName: string;
  email: string;
  avatar: string | null;
  joinedAt: string;
}

function assertValidObjectId(id: string, label = 'ID'): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new HttpError(400, `${label} không hợp lệ.`, 'INVALID_OBJECT_ID');
  }
  return new Types.ObjectId(id);
}

function randomJoinCode(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += JOIN_CODE_ALPHABET[bytes[i] % JOIN_CODE_ALPHABET.length];
  }
  return code;
}

async function generateUniqueJoinCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = randomJoinCode(6);
    const exists = await Classroom.exists({ joinCode: candidate });
    if (!exists) return candidate;
  }
  throw new HttpError(500, 'Không thể tạo mã lớp duy nhất. Vui lòng thử lại.', 'JOIN_CODE_COLLISION');
}

function toTeacherSummary(teacher: IUser | null | undefined): TeacherSummaryDto | null {
  if (!teacher) return null;
  return {
    id: teacher._id.toString(),
    fullName: teacher.fullName,
    email: teacher.email,
    avatar: teacher.avatar ?? null,
  };
}

function toClassroomDto(
  cls: IClassroom,
  studentCount: number,
  teacher: IUser | null | undefined,
  joinedAt?: Date
): ClassroomDto {
  return {
    id: cls._id.toString(),
    name: cls.name,
    description: cls.description,
    gradeLabel: cls.gradeLabel,
    joinCode: cls.joinCode,
    status: cls.status,
    studentCount,
    teacher: toTeacherSummary(teacher),
    ...(joinedAt ? { joinedAt: joinedAt.toISOString() } : {}),
    createdAt: cls.createdAt.toISOString(),
    updatedAt: cls.updatedAt.toISOString(),
  };
}

async function getStudentCountsByClassIds(classIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (classIds.length === 0) return map;

  const rows = await ClassMember.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { classId: { $in: classIds } } },
    { $group: { _id: '$classId', count: { $sum: 1 } } },
  ]);

  rows.forEach((row) => map.set(row._id.toString(), row.count));
  return map;
}

async function getOwnedClassOrThrow(classId: string, teacherId: string): Promise<IClassroom> {
  const oid = assertValidObjectId(classId, 'Mã lớp học');
  const cls = await Classroom.findById(oid);
  if (!cls) {
    throw new HttpError(404, 'Không tìm thấy lớp học.', 'CLASS_NOT_FOUND');
  }
  if (cls.teacherId.toString() !== teacherId) {
    throw new HttpError(
      403,
      'Bạn không có quyền truy cập hoặc chỉnh sửa lớp học của giáo viên khác.',
      'FORBIDDEN_RESOURCE'
    );
  }
  return cls;
}

export async function createClassroom(params: {
  teacherId: string;
  name: string;
  description?: string;
  gradeLabel: string;
}): Promise<ClassroomDto> {
  const teacherOid = assertValidObjectId(params.teacherId, 'Mã giáo viên');
  const teacher = await User.findById(teacherOid);
  if (!teacher) {
    throw new HttpError(404, 'Không tìm thấy tài khoản giáo viên.', 'USER_NOT_FOUND');
  }

  const joinCode = await generateUniqueJoinCode();
  const created = await Classroom.create({
    name: params.name.trim(),
    description: (params.description ?? '').trim(),
    gradeLabel: params.gradeLabel.trim(),
    teacherId: teacherOid,
    joinCode,
    status: 'ACTIVE',
  });

  return toClassroomDto(created, 0, teacher);
}

export async function listClassroomsForUser(params: {
  userId: string;
  role: UserRole;
}): Promise<ClassroomDto[]> {
  const userOid = assertValidObjectId(params.userId, 'Mã người dùng');

  if (params.role === 'TEACHER') {
    const classes = await Classroom.find({ teacherId: userOid, status: 'ACTIVE' }).sort({
      createdAt: -1,
    });
    const teacher = await User.findById(userOid);
    const counts = await getStudentCountsByClassIds(classes.map((c) => c._id));
    return classes.map((cls) => toClassroomDto(cls, counts.get(cls._id.toString()) ?? 0, teacher));
  }

  // STUDENT: list joined active classrooms
  const memberships = await ClassMember.find({ studentId: userOid }).sort({ joinedAt: -1 });
  if (memberships.length === 0) return [];

  const classIds = memberships.map((m) => m.classId);
  const classes = await Classroom.find({ _id: { $in: classIds }, status: 'ACTIVE' });
  const classMap = new Map(classes.map((c) => [c._id.toString(), c]));

  const teacherIds = [...new Set(classes.map((c) => c.teacherId.toString()))].map(
    (id) => new Types.ObjectId(id)
  );
  const teachers = await User.find({ _id: { $in: teacherIds } });
  const teacherMap = new Map(teachers.map((t) => [t._id.toString(), t]));

  const counts = await getStudentCountsByClassIds(classes.map((c) => c._id));

  const results: ClassroomDto[] = [];
  for (const membership of memberships) {
    const cls = classMap.get(membership.classId.toString());
    if (!cls) continue;
    results.push(
      toClassroomDto(
        cls,
        counts.get(cls._id.toString()) ?? 0,
        teacherMap.get(cls.teacherId.toString()),
        membership.joinedAt
      )
    );
  }
  return results;
}

export async function joinClassroomByCode(params: {
  studentId: string;
  joinCode: string;
}): Promise<ClassroomDto> {
  const studentOid = assertValidObjectId(params.studentId, 'Mã học sinh');
  const normalizedCode = params.joinCode.trim().toUpperCase();

  const cls = await Classroom.findOne({ joinCode: normalizedCode, status: 'ACTIVE' });
  if (!cls) {
    throw new HttpError(
      404,
      `Không tìm thấy lớp học nào có mã "${normalizedCode}". Vui lòng kiểm tra lại với giáo viên.`,
      'CLASS_CODE_NOT_FOUND'
    );
  }

  if (cls.teacherId.toString() === studentOid.toString()) {
    throw new HttpError(
      400,
      'Bạn đang là giáo viên phụ trách lớp học này.',
      'CANNOT_JOIN_OWN_CLASS'
    );
  }

  let membership;
  try {
    membership = await ClassMember.create({
      classId: cls._id,
      studentId: studentOid,
      joinedAt: new Date(),
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      throw new HttpError(409, `Bạn đã tham gia lớp "${cls.name}" trước đó rồi.`, 'ALREADY_JOINED');
    }
    throw err;
  }

  const [teacher, studentCount] = await Promise.all([
    User.findById(cls.teacherId),
    ClassMember.countDocuments({ classId: cls._id }),
  ]);

  return toClassroomDto(cls, studentCount, teacher, membership.joinedAt);
}

export async function getClassroomStudents(params: {
  classId: string;
  teacherId: string;
}): Promise<{ classroom: ClassroomDto; students: ClassStudentDto[] }> {
  const cls = await getOwnedClassOrThrow(params.classId, params.teacherId);
  const [teacher, memberships] = await Promise.all([
    User.findById(cls.teacherId),
    ClassMember.find({ classId: cls._id }).sort({ joinedAt: -1 }),
  ]);

  const studentIds = memberships.map((m) => m.studentId);
  const users = studentIds.length > 0 ? await User.find({ _id: { $in: studentIds } }) : [];
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const students: ClassStudentDto[] = [];
  for (const m of memberships) {
    const u = userMap.get(m.studentId.toString());
    if (!u) continue;
    students.push({
      id: u._id.toString(),
      fullName: u.fullName,
      email: u.email,
      avatar: u.avatar ?? null,
      joinedAt: m.joinedAt.toISOString(),
    });
  }

  return {
    classroom: toClassroomDto(cls, students.length, teacher),
    students,
  };
}

export async function removeStudentFromClassroom(params: {
  classId: string;
  studentId: string;
  teacherId: string;
}): Promise<void> {
  const cls = await getOwnedClassOrThrow(params.classId, params.teacherId);
  const studentOid = assertValidObjectId(params.studentId, 'Mã học sinh');

  const deleted = await ClassMember.findOneAndDelete({
    classId: cls._id,
    studentId: studentOid,
  });

  if (!deleted) {
    throw new HttpError(404, 'Học sinh này không có trong lớp.', 'MEMBER_NOT_FOUND');
  }
}

export async function regenerateJoinCode(params: {
  classId: string;
  teacherId: string;
}): Promise<ClassroomDto> {
  const cls = await getOwnedClassOrThrow(params.classId, params.teacherId);
  cls.joinCode = await generateUniqueJoinCode();
  await cls.save();

  const [teacher, studentCount] = await Promise.all([
    User.findById(cls.teacherId),
    ClassMember.countDocuments({ classId: cls._id }),
  ]);

  return toClassroomDto(cls, studentCount, teacher);
}

export async function deleteClassroom(params: {
  classId: string;
  teacherId: string;
}): Promise<void> {
  const cls = await getOwnedClassOrThrow(params.classId, params.teacherId);
  await Promise.all([
    ClassMember.deleteMany({ classId: cls._id }),
    Classroom.deleteOne({ _id: cls._id }),
  ]);
}
