import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { GRADE_LEVELS, getGradeMeta, type GradeLevelCode } from '../config/grades.js';
import { CurriculumUnit, type ICurriculumUnit } from '../models/Unit.js';
import { Classroom } from '../models/Class.js';
import { ClassMember } from '../models/ClassMember.js';
import {
  Exam,
  type ExamStatus,
  type IExam,
  type IExamQuestion,
  type IExamSection,
} from '../models/Exam.js';
import { User, type UserRole } from '../models/User.js';
import { HttpError } from '../middlewares/error.middleware.js';
import { GS11_UNIT4_SEED } from '../data/gs11Unit4Seed.js';

export interface UnitDto {
  id: string;
  teacherId?: string;
  teacherName?: string;
  gradeCode: GradeLevelCode;
  gradeLabel: string;
  unitNumber: number;
  title: string;
  description: string;
  examCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExamSummaryDto {
  id: string;
  teacherId?: string;
  teacherName?: string;
  gradeCode: GradeLevelCode;
  gradeLabel: string;
  unitId: string;
  unitTitle: string;
  unitNumber: number;
  code: string;
  title: string;
  subtitle: string;
  sourceFile: string;
  durationMinutes: number;
  status: ExamStatus;
  sectionCount: number;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExamDetailDto extends ExamSummaryDto {
  sourcePages: number;
  sections: IExamSection[];
  questions: IExamQuestion[];
}

function assertObjectId(id: string, label = 'ID'): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new HttpError(400, `${label} không hợp lệ.`, 'INVALID_OBJECT_ID');
  }
  return new Types.ObjectId(id);
}

function generateExamCode(gradeCode: GradeLevelCode, unitNumber: number): string {
  const shortGrade = gradeCode.replace('LOP_', 'G').replace('IELTS_', 'IE').slice(0, 4);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${shortGrade}-U${unitNumber}-${rand}`;
}

function toUnitDto(
  unit: ICurriculumUnit,
  examCount: number,
  teacherName?: string
): UnitDto {
  const meta = getGradeMeta(unit.gradeCode);
  return {
    id: unit._id.toString(),
    teacherId: unit.teacherId.toString(),
    ...(teacherName ? { teacherName } : {}),
    gradeCode: unit.gradeCode,
    gradeLabel: meta?.label ?? unit.gradeCode,
    unitNumber: unit.unitNumber,
    title: unit.title,
    description: unit.description,
    examCount,
    createdAt: unit.createdAt.toISOString(),
    updatedAt: unit.updatedAt.toISOString(),
  };
}

function toExamSummaryDto(
  exam: IExam,
  unit?: ICurriculumUnit | null,
  teacherName?: string
): ExamSummaryDto {
  const meta = getGradeMeta(exam.gradeCode);
  return {
    id: exam._id.toString(),
    teacherId: exam.teacherId.toString(),
    ...(teacherName ? { teacherName } : {}),
    gradeCode: exam.gradeCode,
    gradeLabel: meta?.label ?? exam.gradeCode,
    unitId: exam.unitId.toString(),
    unitTitle: unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unit',
    unitNumber: unit?.unitNumber ?? 1,
    code: exam.code,
    title: exam.title,
    subtitle: exam.subtitle,
    sourceFile: exam.sourceFile,
    durationMinutes: exam.durationMinutes,
    status: exam.status,
    sectionCount: exam.sections.length,
    questionCount: exam.questions.length,
    createdAt: exam.createdAt.toISOString(),
    updatedAt: exam.updatedAt.toISOString(),
  };
}

function toExamDetailDto(exam: IExam, unit?: ICurriculumUnit | null): ExamDetailDto {
  return {
    ...toExamSummaryDto(exam, unit),
    sourcePages: exam.sourcePages,
    sections: exam.sections,
    questions: exam.questions,
  };
}

function normalizeSectionsAndQuestions(
  sections: IExamSection[],
  questions: IExamQuestion[]
): { sections: IExamSection[]; questions: IExamQuestion[] } {
  const normalizedQuestions = questions.map((q, idx) => ({
    ...q,
    id: idx + 1,
  }));

  const normalizedSections = sections.map((sec, idx) => {
    const code = sec.code || String.fromCharCode(65 + idx);
    const matchingQIds = normalizedQuestions
      .filter((q) => q.sectionId === sec.id || q.sectionId === code)
      .map((q) => q.id);

    return {
      ...sec,
      id: code,
      code,
      questionIds: matchingQIds,
    };
  });

  // Sync question.sectionId to canonical section code
  const codeMap = new Map<string, string>();
  sections.forEach((sec, idx) => {
    const canonical = sec.code || String.fromCharCode(65 + idx);
    codeMap.set(sec.id, canonical);
    codeMap.set(canonical, canonical);
  });

  const finalQuestions = normalizedQuestions.map((q) => ({
    ...q,
    sectionId: codeMap.get(q.sectionId) ?? normalizedSections[0]?.code ?? 'A',
  }));

  return { sections: normalizedSections, questions: finalQuestions };
}

export async function getExamLibraryTree(viewer?: { userId: string; role: UserRole }) {
  const isTeacher = viewer?.role === 'TEACHER';

  if (isTeacher && viewer) {
    const teacherOid = assertObjectId(viewer.userId, 'Mã giáo viên');
    const [units, exams] = await Promise.all([
      CurriculumUnit.find({ teacherId: teacherOid }).sort({ gradeCode: 1, unitNumber: 1 }),
      Exam.find({ teacherId: teacherOid }).sort({ createdAt: -1 }),
    ]);

    const unitMap = new Map(units.map((u) => [u._id.toString(), u]));
    const countByUnit = new Map<string, number>();
    exams.forEach((ex) => {
      const uid = ex.unitId.toString();
      countByUnit.set(uid, (countByUnit.get(uid) ?? 0) + 1);
    });

    return {
      grades: GRADE_LEVELS,
      units: units.map((u) => toUnitDto(u, countByUnit.get(u._id.toString()) ?? 0)),
      exams: exams.map((ex) => toExamSummaryDto(ex, unitMap.get(ex.unitId.toString()))),
    };
  }

  // Student: strictly show PUBLISHED exams & units belonging to teachers of the classes this student has joined
  if (viewer?.role === 'STUDENT') {
    const studentOid = assertObjectId(viewer.userId, 'Mã học sinh');
    const memberships = await ClassMember.find({ studentId: studentOid }).select('classId');
    if (memberships.length === 0) {
      return { grades: GRADE_LEVELS, units: [], exams: [] };
    }

    const classes = await Classroom.find({
      _id: { $in: memberships.map((m) => m.classId) },
      status: 'ACTIVE',
    }).select('teacherId');

    const teacherIds = [...new Set(classes.map((c) => c.teacherId.toString()))].map(
      (id) => new Types.ObjectId(id)
    );
    if (teacherIds.length === 0) {
      return { grades: GRADE_LEVELS, units: [], exams: [] };
    }

    const [publishedExams, teacherDocs] = await Promise.all([
      Exam.find({ status: 'PUBLISHED', teacherId: { $in: teacherIds } }).sort({ createdAt: -1 }),
      User.find({ _id: { $in: teacherIds } }).select('fullName'),
    ]);

    const teacherNameMap = new Map(teacherDocs.map((t) => [t._id.toString(), t.fullName]));
    const unitIds = [...new Set(publishedExams.map((e) => e.unitId.toString()))].map(
      (id) => new Types.ObjectId(id)
    );
    const units =
      unitIds.length > 0
        ? await CurriculumUnit.find({ _id: { $in: unitIds } }).sort({ gradeCode: 1, unitNumber: 1 })
        : [];

    const unitMap = new Map(units.map((u) => [u._id.toString(), u]));
    const countByUnit = new Map<string, number>();
    publishedExams.forEach((ex) => {
      const uid = ex.unitId.toString();
      countByUnit.set(uid, (countByUnit.get(uid) ?? 0) + 1);
    });

    return {
      grades: GRADE_LEVELS,
      units: units.map((u) =>
        toUnitDto(
          u,
          countByUnit.get(u._id.toString()) ?? 0,
          teacherNameMap.get(u.teacherId.toString())
        )
      ),
      exams: publishedExams.map((ex) =>
        toExamSummaryDto(
          ex,
          unitMap.get(ex.unitId.toString()),
          teacherNameMap.get(ex.teacherId.toString())
        )
      ),
    };
  }

  // Unauthenticated guest: do not expose private teacher exams
  return { grades: GRADE_LEVELS, units: [], exams: [] };
}

export async function createUnit(params: {
  teacherId: string;
  gradeCode: GradeLevelCode;
  unitNumber?: number;
  title: string;
  description?: string;
}): Promise<UnitDto> {
  const teacherOid = assertObjectId(params.teacherId, 'Mã giáo viên');

  let unitNumber = params.unitNumber;
  if (!unitNumber) {
    const lastUnit = await CurriculumUnit.findOne({
      teacherId: teacherOid,
      gradeCode: params.gradeCode,
    }).sort({ unitNumber: -1 });
    unitNumber = (lastUnit?.unitNumber ?? 0) + 1;
  }

  const created = await CurriculumUnit.create({
    teacherId: teacherOid,
    gradeCode: params.gradeCode,
    unitNumber,
    title: params.title.trim(),
    description: (params.description ?? '').trim(),
  });

  return toUnitDto(created, 0);
}

export async function updateUnit(params: {
  teacherId: string;
  unitId: string;
  unitNumber?: number;
  title?: string;
  description?: string;
}): Promise<UnitDto> {
  const unitOid = assertObjectId(params.unitId, 'Mã Unit');
  const unit = await CurriculumUnit.findById(unitOid);
  if (!unit) throw new HttpError(404, 'Không tìm thấy Unit.', 'UNIT_NOT_FOUND');
  if (unit.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền sửa Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  if (params.unitNumber !== undefined) unit.unitNumber = params.unitNumber;
  if (params.title !== undefined) unit.title = params.title.trim();
  if (params.description !== undefined) unit.description = params.description.trim();
  await unit.save();

  const examCount = await Exam.countDocuments({ unitId: unit._id });
  return toUnitDto(unit, examCount);
}

export async function deleteUnit(params: { teacherId: string; unitId: string }): Promise<void> {
  const unitOid = assertObjectId(params.unitId, 'Mã Unit');
  const unit = await CurriculumUnit.findById(unitOid);
  if (!unit) throw new HttpError(404, 'Không tìm thấy Unit.', 'UNIT_NOT_FOUND');
  if (unit.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền xóa Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  await Promise.all([
    Exam.deleteMany({ unitId: unit._id, teacherId: unit.teacherId }),
    CurriculumUnit.deleteOne({ _id: unit._id }),
  ]);
}

export async function createExam(params: {
  teacherId: string;
  gradeCode: GradeLevelCode;
  unitId: string;
  title: string;
  subtitle?: string;
  durationMinutes?: number;
  status?: ExamStatus;
  sourceFile?: string;
  sections: IExamSection[];
  questions: IExamQuestion[];
}): Promise<ExamDetailDto> {
  const teacherOid = assertObjectId(params.teacherId, 'Mã giáo viên');
  const unitOid = assertObjectId(params.unitId, 'Mã Unit');

  const unit = await CurriculumUnit.findById(unitOid);
  if (!unit) throw new HttpError(404, 'Không tìm thấy Unit đã chọn.', 'UNIT_NOT_FOUND');
  if (unit.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền thêm đề vào Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  const normalized = normalizeSectionsAndQuestions(params.sections, params.questions);
  const created = await Exam.create({
    teacherId: teacherOid,
    gradeCode: unit.gradeCode,
    unitId: unit._id,
    code: generateExamCode(unit.gradeCode, unit.unitNumber),
    title: params.title.trim(),
    subtitle: (params.subtitle ?? '').trim(),
    sourceFile: params.sourceFile?.trim() || 'Soạn trực tiếp trên Johnie English',
    sourcePages: 1,
    durationMinutes: params.durationMinutes ?? 45,
    status: params.status ?? 'PUBLISHED',
    sections: normalized.sections,
    questions: normalized.questions,
  });

  return toExamDetailDto(created, unit);
}

export async function getExamById(
  examId: string,
  viewer?: { userId: string; role: UserRole }
): Promise<ExamDetailDto> {
  const examOid = assertObjectId(examId, 'Mã đề thi');
  const exam = await Exam.findById(examOid);
  if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi.', 'EXAM_NOT_FOUND');

  const isOwnerTeacher =
    viewer?.role === 'TEACHER' && exam.teacherId.toString() === viewer.userId;

  if (viewer?.role === 'TEACHER' && !isOwnerTeacher) {
    throw new HttpError(
      403,
      'Bạn không có quyền xem hoặc chỉnh sửa đề thi thuộc giáo viên khác.',
      'FORBIDDEN_RESOURCE'
    );
  }

  if (exam.status !== 'PUBLISHED' && !isOwnerTeacher) {
    throw new HttpError(403, 'Đề thi này đang ở chế độ nháp.', 'EXAM_NOT_PUBLISHED');
  }

  if (viewer?.role === 'STUDENT') {
    const studentOid = assertObjectId(viewer.userId, 'Mã học sinh');
    const teacherClasses = await Classroom.find({
      teacherId: exam.teacherId,
      status: 'ACTIVE',
    }).select('_id');
    const enrolled =
      teacherClasses.length > 0 &&
      (await ClassMember.exists({
        studentId: studentOid,
        classId: { $in: teacherClasses.map((c) => c._id) },
      }));
    if (!enrolled) {
      throw new HttpError(
        403,
        'Bạn cần tham gia lớp của giáo viên này để mở đề thi.',
        'NOT_ENROLLED_WITH_TEACHER'
      );
    }
  }

  const unit = await CurriculumUnit.findById(exam.unitId);
  return toExamDetailDto(exam, unit);
}

export async function updateExam(params: {
  teacherId: string;
  examId: string;
  unitId?: string;
  title?: string;
  subtitle?: string;
  durationMinutes?: number;
  status?: ExamStatus;
  sections?: IExamSection[];
  questions?: IExamQuestion[];
}): Promise<ExamDetailDto> {
  const examOid = assertObjectId(params.examId, 'Mã đề thi');
  const exam = await Exam.findById(examOid);
  if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi.', 'EXAM_NOT_FOUND');
  if (exam.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền chỉnh sửa đề thi của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  let unit = await CurriculumUnit.findById(exam.unitId);
  if (params.unitId && params.unitId !== exam.unitId.toString()) {
    const nextUnit = await CurriculumUnit.findById(assertObjectId(params.unitId, 'Mã Unit'));
    if (!nextUnit) throw new HttpError(404, 'Không tìm thấy Unit đích.', 'UNIT_NOT_FOUND');
    if (nextUnit.teacherId.toString() !== params.teacherId) {
      throw new HttpError(403, 'Không thể chuyển đề sang Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
    }
    exam.unitId = nextUnit._id;
    exam.gradeCode = nextUnit.gradeCode;
    unit = nextUnit;
  }

  if (params.title !== undefined) exam.title = params.title.trim();
  if (params.subtitle !== undefined) exam.subtitle = params.subtitle.trim();
  if (params.durationMinutes !== undefined) exam.durationMinutes = params.durationMinutes;
  if (params.status !== undefined) exam.status = params.status;

  if (params.sections !== undefined && params.questions !== undefined) {
    const normalized = normalizeSectionsAndQuestions(params.sections, params.questions);
    exam.sections = normalized.sections;
    exam.questions = normalized.questions;
  }

  await exam.save();
  return toExamDetailDto(exam, unit);
}

export async function deleteExam(params: { teacherId: string; examId: string }): Promise<void> {
  const examOid = assertObjectId(params.examId, 'Mã đề thi');
  const exam = await Exam.findById(examOid);
  if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi.', 'EXAM_NOT_FOUND');
  if (exam.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền xóa đề thi của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  await Exam.deleteOne({ _id: exam._id });
}

/**
 * Idempotently seeds the real 40-question GS 11 - Unit 4 - Advanced 02 exam into MongoDB
 * under LOP_11 -> Unit 4: ASEAN and Vietnam so teachers have real data on day one.
 */
export async function seedGs11Unit4ForTeacher(teacherId: string): Promise<{
  created: boolean;
  unit: UnitDto;
  exam: ExamDetailDto;
}> {
  const teacherOid = assertObjectId(teacherId, 'Mã giáo viên');

  let unit = await CurriculumUnit.findOne({
    teacherId: teacherOid,
    gradeCode: 'LOP_11',
    unitNumber: 4,
  });

  if (!unit) {
    unit = await CurriculumUnit.create({
      teacherId: teacherOid,
      gradeCode: 'LOP_11',
      unitNumber: 4,
      title: 'ASEAN and Vietnam',
      description: 'Global Success 11 · Chủ đề ASEAN & Việt Nam',
    });
  }

  let existingExam = await Exam.findOne({
    teacherId: teacherOid,
    unitId: unit._id,
    code: GS11_UNIT4_SEED.code,
  });

  if (existingExam) {
    const count = await Exam.countDocuments({ unitId: unit._id });
    return {
      created: false,
      unit: toUnitDto(unit, count),
      exam: toExamDetailDto(existingExam, unit),
    };
  }

  existingExam = await Exam.create({
    teacherId: teacherOid,
    gradeCode: 'LOP_11',
    unitId: unit._id,
    code: GS11_UNIT4_SEED.code,
    title: GS11_UNIT4_SEED.title,
    subtitle: GS11_UNIT4_SEED.subtitle,
    sourceFile: GS11_UNIT4_SEED.sourceFile,
    sourcePages: GS11_UNIT4_SEED.sourcePages,
    durationMinutes: GS11_UNIT4_SEED.durationMinutes,
    status: 'PUBLISHED',
    sections: GS11_UNIT4_SEED.sections as unknown as IExamSection[],
    questions: GS11_UNIT4_SEED.questions as unknown as IExamQuestion[],
  });

  const count = await Exam.countDocuments({ unitId: unit._id });
  return {
    created: true,
    unit: toUnitDto(unit, count),
    exam: toExamDetailDto(existingExam, unit),
  };
}
