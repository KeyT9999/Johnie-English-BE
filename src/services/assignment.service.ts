import mongoose, { Types } from 'mongoose';
import { getGradeMeta } from '../config/grades.js';
import { Assignment, type IAssignment, type IExamSnapshot } from '../models/Assignment.js';
import { Attempt, type IAttempt, type IStudentAnswer } from '../models/Attempt.js';
import { Classroom } from '../models/Class.js';
import { ClassMember } from '../models/ClassMember.js';
import { Exam } from '../models/Exam.js';
import { MistakeNote } from '../models/Mistake.js';
import { Notification } from '../models/Notification.js';
import { CurriculumUnit } from '../models/Unit.js';
import { User, type UserRole } from '../models/User.js';
import { HttpError } from '../middlewares/error.middleware.js';
import {
  formatCorrectAnswerLabel,
  formatStudentAnswerLabel,
  gradeQuestionsOnServer,
  sanitizeQuestionsForStudent,
} from './grading.service.js';

function assertObjectId(id: string, label = 'ID'): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new HttpError(400, `${label} không hợp lệ.`, 'INVALID_OBJECT_ID');
  }
  return new Types.ObjectId(id);
}

export async function createAssignment(params: {
  teacherId: string;
  classId: string;
  examId: string;
  title?: string;
  instructions?: string;
  durationMinutes?: number;
  dueAt?: string | null;
  maxAttempts?: number;
  showAnswersAfterSubmit?: boolean;
}) {
  const teacherOid = assertObjectId(params.teacherId, 'Mã giáo viên');
  const classOid = assertObjectId(params.classId, 'Mã lớp học');
  const examOid = assertObjectId(params.examId, 'Mã đề thi');

  const [cls, exam] = await Promise.all([
    Classroom.findById(classOid),
    Exam.findById(examOid),
  ]);

  if (!cls) throw new HttpError(404, 'Không tìm thấy lớp học.', 'CLASS_NOT_FOUND');
  if (cls.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không thể giao bài cho lớp của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }
  if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi.', 'EXAM_NOT_FOUND');
  if (exam.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không thể giao đề của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }
  if (exam.questions.length === 0) {
    throw new HttpError(400, 'Đề thi chưa có câu hỏi nào.', 'EXAM_EMPTY');
  }

  const unit = await CurriculumUnit.findById(exam.unitId);
  const gradeMeta = getGradeMeta(exam.gradeCode);

  const snapshot: IExamSnapshot = {
    code: exam.code,
    title: exam.title,
    subtitle: exam.subtitle,
    gradeCode: exam.gradeCode,
    gradeLabel: gradeMeta?.label ?? exam.gradeCode,
    unitTitle: unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unit',
    sourceFile: exam.sourceFile,
    sourcePages: exam.sourcePages,
    sections: exam.sections,
    questions: exam.questions,
  };

  const assignment = await Assignment.create({
    teacherId: teacherOid,
    classId: cls._id,
    examId: exam._id,
    title: (params.title?.trim() || exam.title).slice(0, 180),
    instructions: (params.instructions ?? '').trim(),
    durationMinutes: params.durationMinutes ?? exam.durationMinutes,
    dueAt: params.dueAt ? new Date(params.dueAt) : null,
    maxAttempts: params.maxAttempts ?? 1,
    showAnswersAfterSubmit: params.showAnswersAfterSubmit ?? true,
    status: 'ACTIVE',
    examSnapshot: snapshot,
  });

  // Notify every student in the class
  const members = await ClassMember.find({ classId: cls._id }).select('studentId');
  if (members.length > 0) {
    await Notification.insertMany(
      members.map((m) => ({
        userId: m.studentId,
        type: 'NEW_ASSIGNMENT' as const,
        title: `Bài tập mới · ${cls.name}`,
        message: `Giáo viên vừa giao "${assignment.title}" (${snapshot.questions.length} câu, ${assignment.durationMinutes} phút).`,
        read: false,
        meta: { assignmentId: assignment._id.toString(), classId: cls._id.toString() },
      }))
    );
  }

  return {
    id: assignment._id.toString(),
    classId: cls._id.toString(),
    className: cls.name,
    gradeLabel: snapshot.gradeLabel,
    unitTitle: snapshot.unitTitle,
    examId: exam._id.toString(),
    title: assignment.title,
    instructions: assignment.instructions,
    durationMinutes: assignment.durationMinutes,
    dueAt: assignment.dueAt?.toISOString() ?? null,
    maxAttempts: assignment.maxAttempts,
    showAnswersAfterSubmit: assignment.showAnswersAfterSubmit,
    status: assignment.status,
    questionCount: snapshot.questions.length,
    totalStudents: members.length,
    submittedCount: 0,
    pendingManualCount: 0,
    averageScore10: null as number | null,
    createdAt: assignment.createdAt.toISOString(),
  };
}

export async function listAssignmentsForUser(params: { userId: string; role: UserRole }) {
  const userOid = assertObjectId(params.userId, 'Mã người dùng');

  if (params.role === 'TEACHER') {
    const assignments = await Assignment.find({ teacherId: userOid }).sort({ createdAt: -1 });
    if (assignments.length === 0) return [];

    const classIds = [...new Set(assignments.map((a) => a.classId.toString()))].map(
      (id) => new Types.ObjectId(id)
    );
    const assignmentIds = assignments.map((a) => a._id);

    const [classes, memberCounts, attempts] = await Promise.all([
      Classroom.find({ _id: { $in: classIds } }),
      ClassMember.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { classId: { $in: classIds } } },
        { $group: { _id: '$classId', count: { $sum: 1 } } },
      ]),
      Attempt.find({
        assignmentId: { $in: assignmentIds },
        status: { $in: ['SUBMITTED', 'GRADED'] },
      }),
    ]);

    const classMap = new Map(classes.map((c) => [c._id.toString(), c]));
    const countMap = new Map(memberCounts.map((r) => [r._id.toString(), r.count]));

    return assignments.map((a) => {
      const aId = a._id.toString();
      const cls = classMap.get(a.classId.toString());
      const aAttempts = attempts.filter((att) => att.assignmentId?.toString() === aId);
      const uniqueSubmittedStudents = new Set(aAttempts.map((att) => att.studentId.toString()));
      const pendingManual = aAttempts.filter((att) => att.needsManualGrading).length;
      const avg =
        aAttempts.length > 0
          ? Math.round(
              (aAttempts.reduce((sum, att) => sum + att.score10, 0) / aAttempts.length) * 100
            ) / 100
          : null;

      return {
        id: aId,
        classId: a.classId.toString(),
        className: cls?.name ?? 'Lớp đã xóa',
        gradeLabel: a.examSnapshot.gradeLabel,
        unitTitle: a.examSnapshot.unitTitle,
        examId: a.examId.toString(),
        title: a.title,
        instructions: a.instructions,
        durationMinutes: a.durationMinutes,
        dueAt: a.dueAt?.toISOString() ?? null,
        maxAttempts: a.maxAttempts,
        showAnswersAfterSubmit: a.showAnswersAfterSubmit,
        status: a.status,
        questionCount: a.examSnapshot.questions.length,
        totalStudents: countMap.get(a.classId.toString()) ?? 0,
        submittedCount: uniqueSubmittedStudents.size,
        pendingManualCount: pendingManual,
        averageScore10: avg,
        createdAt: a.createdAt.toISOString(),
      };
    });
  }

  // STUDENT: list assignments across all joined classrooms
  const memberships = await ClassMember.find({ studentId: userOid });
  if (memberships.length === 0) return [];

  const classIds = memberships.map((m) => m.classId);
  const [classes, assignments] = await Promise.all([
    Classroom.find({ _id: { $in: classIds }, status: 'ACTIVE' }),
    Assignment.find({ classId: { $in: classIds } }).sort({ createdAt: -1 }),
  ]);

  if (assignments.length === 0) return [];

  const classMap = new Map(classes.map((c) => [c._id.toString(), c]));
  const attempts = await Attempt.find({
    studentId: userOid,
    assignmentId: { $in: assignments.map((a) => a._id) },
  }).sort({ createdAt: -1 });

  return assignments.map((a) => {
    const aId = a._id.toString();
    const cls = classMap.get(a.classId.toString());
    const myAttempts = attempts.filter((att) => att.assignmentId?.toString() === aId);
    const inProgress = myAttempts.find((att) => att.status === 'IN_PROGRESS') ?? null;
    const completed = myAttempts.filter((att) => att.status !== 'IN_PROGRESS');
    const latestCompleted = completed[0] ?? null;
    const bestScore =
      completed.length > 0 ? Math.max(...completed.map((c) => c.score10)) : null;
    const isOverdue = Boolean(a.dueAt && a.dueAt.getTime() < Date.now());

    return {
      id: aId,
      classId: a.classId.toString(),
      className: cls?.name ?? 'Lớp học',
      gradeLabel: a.examSnapshot.gradeLabel,
      unitTitle: a.examSnapshot.unitTitle,
      examId: a.examId.toString(),
      title: a.title,
      instructions: a.instructions,
      durationMinutes: a.durationMinutes,
      dueAt: a.dueAt?.toISOString() ?? null,
      maxAttempts: a.maxAttempts,
      showAnswersAfterSubmit: a.showAnswersAfterSubmit,
      status: a.status,
      questionCount: a.examSnapshot.questions.length,
      myAttemptCount: completed.length,
      inProgressAttemptId: inProgress?._id.toString() ?? null,
      latestAttemptId: latestCompleted?._id.toString() ?? null,
      latestStatus: latestCompleted?.status ?? (inProgress ? 'IN_PROGRESS' : null),
      bestScore10: bestScore,
      needsManualGrading: latestCompleted?.needsManualGrading ?? false,
      isOverdue,
      canStart:
        a.status === 'ACTIVE' &&
        (Boolean(inProgress) || (!isOverdue && completed.length < a.maxAttempts)),
      createdAt: a.createdAt.toISOString(),
    };
  });
}

export async function updateAssignmentStatus(params: {
  teacherId: string;
  assignmentId: string;
  status: 'ACTIVE' | 'CLOSED';
}) {
  const assignment = await Assignment.findById(assertObjectId(params.assignmentId, 'Mã bài giao'));
  if (!assignment) throw new HttpError(404, 'Không tìm thấy bài tập đã giao.', 'ASSIGNMENT_NOT_FOUND');
  if (assignment.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền sửa bài giao này.', 'FORBIDDEN_RESOURCE');
  }
  assignment.status = params.status;
  await assignment.save();
  return { id: assignment._id.toString(), status: assignment.status };
}

export async function deleteAssignment(params: { teacherId: string; assignmentId: string }) {
  const assignment = await Assignment.findById(assertObjectId(params.assignmentId, 'Mã bài giao'));
  if (!assignment) throw new HttpError(404, 'Không tìm thấy bài tập đã giao.', 'ASSIGNMENT_NOT_FOUND');
  if (assignment.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền xóa bài giao này.', 'FORBIDDEN_RESOURCE');
  }
  await Promise.all([
    Attempt.deleteMany({ assignmentId: assignment._id }),
    Assignment.deleteOne({ _id: assignment._id }),
  ]);
}

export async function getAssignmentReport(params: { teacherId: string; assignmentId: string }) {
  const assignment = await Assignment.findById(assertObjectId(params.assignmentId, 'Mã bài giao'));
  if (!assignment) throw new HttpError(404, 'Không tìm thấy bài tập đã giao.', 'ASSIGNMENT_NOT_FOUND');
  if (assignment.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền xem báo cáo lớp khác.', 'FORBIDDEN_RESOURCE');
  }

  const [cls, memberships, attempts] = await Promise.all([
    Classroom.findById(assignment.classId),
    ClassMember.find({ classId: assignment.classId }).sort({ joinedAt: 1 }),
    Attempt.find({ assignmentId: assignment._id }).sort({ createdAt: -1 }),
  ]);

  const studentIds = [
    ...new Set([
      ...memberships.map((m) => m.studentId.toString()),
      ...attempts.map((a) => a.studentId.toString()),
    ]),
  ].map((id) => new Types.ObjectId(id));

  const users = studentIds.length > 0 ? await User.find({ _id: { $in: studentIds } }) : [];
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const rows = studentIds.map((sid) => {
    const sidStr = sid.toString();
    const u = userMap.get(sidStr);
    const stuAttempts = attempts.filter((a) => a.studentId.toString() === sidStr);
    const completed = stuAttempts.filter((a) => a.status !== 'IN_PROGRESS');
    const latest = completed[0] ?? stuAttempts[0] ?? null;

    return {
      studentId: sidStr,
      fullName: latest?.studentFullName || u?.fullName || 'Học sinh',
      email: u?.email ?? '',
      avatar: u?.avatar ?? null,
      attemptCount: completed.length,
      latestAttemptId: latest?._id.toString() ?? null,
      status: latest?.status ?? 'NOT_STARTED',
      score10: latest && latest.status !== 'IN_PROGRESS' ? latest.score10 : null,
      correctCount: latest?.correctCount ?? 0,
      totalQuestions: assignment.examSnapshot.questions.length,
      timeSpentSeconds: latest?.timeSpentSeconds ?? 0,
      needsManualGrading: latest?.needsManualGrading ?? false,
      submittedAt: latest?.submittedAt?.toISOString() ?? null,
      teacherFeedback: latest?.teacherFeedback ?? '',
    };
  });

  const gradedRows = rows.filter((r) => r.score10 !== null);
  const averageScore10 =
    gradedRows.length > 0
      ? Math.round(
          (gradedRows.reduce((sum, r) => sum + (r.score10 ?? 0), 0) / gradedRows.length) * 100
        ) / 100
      : null;

  return {
    assignment: {
      id: assignment._id.toString(),
      title: assignment.title,
      className: cls?.name ?? 'Lớp học',
      gradeLabel: assignment.examSnapshot.gradeLabel,
      unitTitle: assignment.examSnapshot.unitTitle,
      durationMinutes: assignment.durationMinutes,
      dueAt: assignment.dueAt?.toISOString() ?? null,
      questionCount: assignment.examSnapshot.questions.length,
      status: assignment.status,
    },
    summary: {
      totalStudents: rows.length,
      submittedCount: gradedRows.length,
      pendingManualCount: rows.filter((r) => r.needsManualGrading).length,
      averageScore10,
    },
    rows,
  };
}

export async function exportAssignmentReportCsv(params: {
  teacherId: string;
  assignmentId: string;
}): Promise<{ filename: string; csv: string }> {
  const report = await getAssignmentReport(params);
  const escapeCsv = (val: string | number | null) => {
    const s = val === null || val === undefined ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };

  const headers = [
    'STT',
    'Họ và tên',
    'Email',
    'Trạng thái',
    'Điểm (thang 10)',
    'Số câu đúng',
    'Tổng số câu',
    'Thời gian làm (giây)',
    'Ngày nộp',
    'Nhận xét giáo viên',
  ];

  const lines = [headers.map(escapeCsv).join(',')];
  report.rows.forEach((row, idx) => {
    const statusLabel =
      row.status === 'GRADED'
        ? 'Đã chấm'
        : row.status === 'SUBMITTED'
          ? 'Chờ chấm tự luận'
          : row.status === 'IN_PROGRESS'
            ? 'Đang làm'
            : 'Chưa làm';
    lines.push(
      [
        idx + 1,
        row.fullName,
        row.email,
        statusLabel,
        row.score10 !== null ? row.score10.toFixed(2) : '',
        row.score10 !== null ? row.correctCount : '',
        row.totalQuestions,
        row.score10 !== null ? row.timeSpentSeconds : '',
        row.submittedAt ? new Date(row.submittedAt).toLocaleString('vi-VN') : '',
        row.teacherFeedback,
      ]
        .map(escapeCsv)
        .join(',')
    );
  });

  const safeTitle = report.assignment.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
  // Prepend UTF-8 BOM so Microsoft Excel displays Vietnamese characters cleanly
  return {
    filename: `BangDiem_${safeTitle}.csv`,
    csv: '\uFEFF' + lines.join('\r\n'),
  };
}

// ==================== SECURE EXAM ATTEMPT & GRADING ENGINE ====================

async function resolveExamSourceForAttempt(attempt: IAttempt): Promise<{
  snapshot: IExamSnapshot;
  showAnswersAfterSubmit: boolean;
  teacherId: string;
}> {
  if (attempt.assignmentId) {
    const assignment = await Assignment.findById(attempt.assignmentId);
    if (!assignment) throw new HttpError(404, 'Không tìm thấy bài tập gốc.', 'ASSIGNMENT_NOT_FOUND');
    return {
      snapshot: assignment.examSnapshot,
      showAnswersAfterSubmit: assignment.showAnswersAfterSubmit,
      teacherId: assignment.teacherId.toString(),
    };
  }

  const exam = await Exam.findById(attempt.examId);
  if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi gốc.', 'EXAM_NOT_FOUND');
  const unit = await CurriculumUnit.findById(exam.unitId);
  const gradeMeta = getGradeMeta(exam.gradeCode);

  return {
    snapshot: {
      code: exam.code,
      title: exam.title,
      subtitle: exam.subtitle,
      gradeCode: exam.gradeCode,
      gradeLabel: gradeMeta?.label ?? exam.gradeCode,
      unitTitle: unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unit',
      sourceFile: exam.sourceFile,
      sourcePages: exam.sourcePages,
      sections: exam.sections,
      questions: exam.questions,
    },
    showAnswersAfterSubmit: true,
    teacherId: exam.teacherId.toString(),
  };
}

export async function startOrResumeAttempt(params: {
  studentId: string;
  role: UserRole;
  assignmentId?: string;
  examId?: string;
  studentFullName?: string;
}) {
  const studentOid = assertObjectId(params.studentId, 'Mã người dùng');
  const cleanedFullName = params.studentFullName?.trim().replace(/\s+/g, ' ').slice(0, 100);

  let resolvedStudentName = cleanedFullName || '';
  const studentDoc = await User.findById(studentOid);
  if (studentDoc) {
    if (cleanedFullName && cleanedFullName.length >= 2) {
      if (studentDoc.fullName !== cleanedFullName || !studentDoc.isCustomName) {
        studentDoc.fullName = cleanedFullName;
        studentDoc.isCustomName = true;
        await studentDoc.save();
      }
      resolvedStudentName = cleanedFullName;
    } else {
      resolvedStudentName = studentDoc.fullName;
    }
  }

  let assignment: IAssignment | null = null;
  let snapshot: IExamSnapshot;
  let durationMinutes = 45;
  let examOid: Types.ObjectId;
  let classOid: Types.ObjectId | null = null;

  if (params.assignmentId) {
    assignment = await Assignment.findById(assertObjectId(params.assignmentId, 'Mã bài tập'));
    if (!assignment) throw new HttpError(404, 'Không tìm thấy bài tập.', 'ASSIGNMENT_NOT_FOUND');

    // Students must belong to the assigned class
    if (params.role === 'STUDENT') {
      const isMember = await ClassMember.exists({
        classId: assignment.classId,
        studentId: studentOid,
      });
      if (!isMember) {
        throw new HttpError(403, 'Bạn không phải thành viên của lớp được giao bài này.', 'NOT_CLASS_MEMBER');
      }
    }

    if (assignment.status !== 'ACTIVE') {
      throw new HttpError(400, 'Bài tập này đã đóng, không thể làm thêm.', 'ASSIGNMENT_CLOSED');
    }

    // Resume existing IN_PROGRESS attempt if present
    const existingActive = await Attempt.findOne({
      studentId: studentOid,
      assignmentId: assignment._id,
      status: 'IN_PROGRESS',
    });

    if (existingActive) {
      if (cleanedFullName && existingActive.studentFullName !== cleanedFullName) {
        existingActive.studentFullName = cleanedFullName;
        await existingActive.save();
      }
      const remainingSeconds = Math.max(
        0,
        Math.floor((existingActive.expiresAt.getTime() - Date.now()) / 1000)
      );
      return {
        attempt: formatActiveAttemptDto(existingActive, remainingSeconds),
        exam: {
          id: assignment.examId.toString(),
          code: assignment.examSnapshot.code,
          title: assignment.title,
          subtitle: assignment.examSnapshot.subtitle,
          gradeLabel: assignment.examSnapshot.gradeLabel,
          unitTitle: assignment.examSnapshot.unitTitle,
          sourceFile: assignment.examSnapshot.sourceFile,
          durationMinutes: assignment.durationMinutes,
          sections: assignment.examSnapshot.sections,
          questions: sanitizeQuestionsForStudent(assignment.examSnapshot.questions),
        },
      };
    }

    if (assignment.dueAt && assignment.dueAt.getTime() < Date.now()) {
      throw new HttpError(400, 'Bài tập này đã quá hạn nộp.', 'ASSIGNMENT_OVERDUE');
    }

    const previousCount = await Attempt.countDocuments({
      studentId: studentOid,
      assignmentId: assignment._id,
    });
    if (previousCount >= assignment.maxAttempts) {
      throw new HttpError(
        400,
        `Bạn đã dùng hết ${assignment.maxAttempts} lượt làm bài cho bài tập này.`,
        'MAX_ATTEMPTS_REACHED'
      );
    }

    snapshot = assignment.examSnapshot;
    durationMinutes = assignment.durationMinutes;
    examOid = assignment.examId;
    classOid = assignment.classId;
  } else if (params.examId) {
    const exam = await Exam.findById(assertObjectId(params.examId, 'Mã đề thi'));
    if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi.', 'EXAM_NOT_FOUND');
    if (params.role === 'TEACHER' && exam.teacherId.toString() !== params.studentId) {
      throw new HttpError(
        403,
        'Bạn không có quyền mở đề thi của giáo viên khác.',
        'FORBIDDEN_RESOURCE'
      );
    }
    if (exam.status !== 'PUBLISHED' && exam.teacherId.toString() !== params.studentId) {
      throw new HttpError(403, 'Đề thi này chưa được xuất bản.', 'EXAM_NOT_PUBLISHED');
    }
    if (params.role === 'STUDENT') {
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
          'Bạn cần tham gia lớp của giáo viên tạo đề này để làm bài.',
          'NOT_ENROLLED_WITH_TEACHER'
        );
      }
    }

    const unit = await CurriculumUnit.findById(exam.unitId);
    const gradeMeta = getGradeMeta(exam.gradeCode);
    snapshot = {
      code: exam.code,
      title: exam.title,
      subtitle: exam.subtitle,
      gradeCode: exam.gradeCode,
      gradeLabel: gradeMeta?.label ?? exam.gradeCode,
      unitTitle: unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unit',
      sourceFile: exam.sourceFile,
      sourcePages: exam.sourcePages,
      sections: exam.sections,
      questions: exam.questions,
    };
    durationMinutes = exam.durationMinutes;
    examOid = exam._id;

    // Resume open practice attempt for this exam if still valid
    const existingPractice = await Attempt.findOne({
      studentId: studentOid,
      assignmentId: null,
      examId: exam._id,
      status: 'IN_PROGRESS',
      expiresAt: { $gt: new Date() },
    });
    if (existingPractice) {
      if (cleanedFullName && existingPractice.studentFullName !== cleanedFullName) {
        existingPractice.studentFullName = cleanedFullName;
        await existingPractice.save();
      }
      const remainingSeconds = Math.max(
        0,
        Math.floor((existingPractice.expiresAt.getTime() - Date.now()) / 1000)
      );
      return {
        attempt: formatActiveAttemptDto(existingPractice, remainingSeconds),
        exam: {
          id: exam._id.toString(),
          code: snapshot.code,
          title: snapshot.title,
          subtitle: snapshot.subtitle,
          gradeLabel: snapshot.gradeLabel,
          unitTitle: snapshot.unitTitle,
          sourceFile: snapshot.sourceFile,
          durationMinutes,
          sections: snapshot.sections,
          questions: sanitizeQuestionsForStudent(snapshot.questions),
        },
      };
    }
  } else {
    throw new HttpError(400, 'Cần cung cấp assignmentId hoặc examId.', 'MISSING_TARGET');
  }

  const prevCount = await Attempt.countDocuments({
    studentId: studentOid,
    assignmentId: assignment ? assignment._id : null,
    examId: examOid,
  });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + durationMinutes * 60 * 1000);

  const attempt = await Attempt.create({
    studentId: studentOid,
    studentFullName: resolvedStudentName,
    assignmentId: assignment ? assignment._id : null,
    classId: classOid,
    examId: examOid,
    examTitle: assignment ? assignment.title : snapshot.title,
    examCode: snapshot.code,
    attemptNumber: prevCount + 1,
    status: 'IN_PROGRESS',
    startedAt: now,
    expiresAt,
    totalQuestions: snapshot.questions.length,
    answers: [],
    flaggedQuestionIds: [],
  });

  return {
    attempt: formatActiveAttemptDto(attempt, durationMinutes * 60),
    exam: {
      id: examOid.toString(),
      code: snapshot.code,
      title: assignment ? assignment.title : snapshot.title,
      subtitle: snapshot.subtitle,
      gradeLabel: snapshot.gradeLabel,
      unitTitle: snapshot.unitTitle,
      sourceFile: snapshot.sourceFile,
      durationMinutes,
      sections: snapshot.sections,
      questions: sanitizeQuestionsForStudent(snapshot.questions),
    },
  };
}

function formatActiveAttemptDto(attempt: IAttempt, remainingSeconds: number) {
  return {
    id: attempt._id.toString(),
    studentFullName: attempt.studentFullName || '',
    assignmentId: attempt.assignmentId?.toString() ?? null,
    examId: attempt.examId.toString(),
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startedAt: attempt.startedAt.toISOString(),
    expiresAt: attempt.expiresAt.toISOString(),
    remainingSeconds,
    answers: attempt.answers,
    flaggedQuestionIds: attempt.flaggedQuestionIds,
  };
}

export async function autosaveAttempt(params: {
  studentId: string;
  attemptId: string;
  answers: IStudentAnswer[];
  flaggedQuestionIds?: number[];
}) {
  const attempt = await Attempt.findById(assertObjectId(params.attemptId, 'Mã lượt làm bài'));
  if (!attempt) throw new HttpError(404, 'Không tìm thấy phiên làm bài.', 'ATTEMPT_NOT_FOUND');
  if (attempt.studentId.toString() !== params.studentId) {
    throw new HttpError(403, 'Bạn không có quyền sửa bài làm của người khác.', 'FORBIDDEN_RESOURCE');
  }
  if (attempt.status !== 'IN_PROGRESS') {
    throw new HttpError(400, 'Bài làm này đã được nộp.', 'ATTEMPT_ALREADY_SUBMITTED');
  }

  attempt.answers = params.answers;
  if (params.flaggedQuestionIds) {
    attempt.flaggedQuestionIds = params.flaggedQuestionIds;
  }
  attempt.timeSpentSeconds = Math.max(
    0,
    Math.floor((Date.now() - attempt.startedAt.getTime()) / 1000)
  );
  await attempt.save();

  return {
    savedAt: new Date().toISOString(),
    answeredCount: attempt.answers.length,
    remainingSeconds: Math.max(0, Math.floor((attempt.expiresAt.getTime() - Date.now()) / 1000)),
  };
}

export async function submitAttempt(params: {
  studentId: string;
  attemptId: string;
  answers?: IStudentAnswer[];
  flaggedQuestionIds?: number[];
}) {
  const attempt = await Attempt.findById(assertObjectId(params.attemptId, 'Mã lượt làm bài'));
  if (!attempt) throw new HttpError(404, 'Không tìm thấy phiên làm bài.', 'ATTEMPT_NOT_FOUND');
  if (attempt.studentId.toString() !== params.studentId) {
    throw new HttpError(403, 'Bạn không có quyền nộp bài của người khác.', 'FORBIDDEN_RESOURCE');
  }

  // Idempotent: if already submitted, return existing result cleanly
  if (attempt.status !== 'IN_PROGRESS') {
    return getAttemptResult({
      userId: params.studentId,
      role: 'STUDENT',
      attemptId: attempt._id.toString(),
    });
  }

  if (params.answers) attempt.answers = params.answers;
  if (params.flaggedQuestionIds) attempt.flaggedQuestionIds = params.flaggedQuestionIds;

  const { snapshot, showAnswersAfterSubmit } = await resolveExamSourceForAttempt(attempt);
  const graded = gradeQuestionsOnServer(snapshot.questions, attempt.answers);

  const now = new Date();
  attempt.submittedAt = now;
  attempt.timeSpentSeconds = Math.max(
    1,
    Math.floor((now.getTime() - attempt.startedAt.getTime()) / 1000)
  );
  attempt.grading = graded.grading;
  attempt.correctCount = graded.correctCount;
  attempt.wrongCount = graded.wrongCount;
  attempt.unansweredCount = graded.unansweredCount;
  attempt.totalQuestions = snapshot.questions.length;
  attempt.earnedPoints = graded.earnedPoints;
  attempt.maxPoints = graded.maxPoints;
  attempt.score10 = graded.score10;
  attempt.needsManualGrading = graded.needsManualGrading;
  attempt.status = graded.needsManualGrading ? 'SUBMITTED' : 'GRADED';
  attempt.gradedAt = graded.needsManualGrading ? null : now;
  await attempt.save();

  // Auto-populate student's MongoDB Mistake Notebook for wrong/unanswered objective questions (when answers are allowed)
  if (showAnswersAfterSubmit) {
    const answerMap = new Map(attempt.answers.map((a) => [a.questionId, a]));
    const wrongOps = snapshot.questions
      .filter((q) => {
        const g = graded.grading.find((item) => item.questionId === q.id);
        return g && !g.needsManualGrading && g.isCorrect === false;
      })
      .map((q) => ({
        updateOne: {
          filter: { studentId: attempt.studentId, examId: attempt.examId, questionId: q.id },
          update: {
            $set: {
              examTitle: attempt.examTitle,
              tag: q.tag,
              prompt: q.prompt,
              studentAnswer: formatStudentAnswerLabel(q, answerMap.get(q.id)),
              correctAnswer: formatCorrectAnswerLabel(q),
              explanation: q.explanation,
              mastered: false,
            },
          },
          upsert: true,
        },
      }));

    if (wrongOps.length > 0) {
      await MistakeNote.bulkWrite(wrongOps);
    }
  }

  return getAttemptResult({
    userId: params.studentId,
    role: 'STUDENT',
    attemptId: attempt._id.toString(),
  });
}

export async function getAttemptResult(params: {
  userId: string;
  role: UserRole;
  attemptId: string;
}) {
  const attempt = await Attempt.findById(assertObjectId(params.attemptId, 'Mã bài làm'));
  if (!attempt) throw new HttpError(404, 'Không tìm thấy bài làm.', 'ATTEMPT_NOT_FOUND');

  const { snapshot, showAnswersAfterSubmit, teacherId } = await resolveExamSourceForAttempt(attempt);

  const isOwnerStudent = attempt.studentId.toString() === params.userId;
  const isOwnerTeacher = params.role === 'TEACHER' && teacherId === params.userId;

  if (!isOwnerStudent && !isOwnerTeacher) {
    throw new HttpError(403, 'Bạn không có quyền xem kết quả bài làm này.', 'FORBIDDEN_RESOURCE');
  }

  const revealAnswers = isOwnerTeacher || (attempt.status !== 'IN_PROGRESS' && showAnswersAfterSubmit);
  const studentUser = await User.findById(attempt.studentId);

  return {
    attempt: {
      id: attempt._id.toString(),
      assignmentId: attempt.assignmentId?.toString() ?? null,
      examId: attempt.examId.toString(),
      examTitle: attempt.examTitle,
      examCode: attempt.examCode,
      student: studentUser
        ? {
            id: studentUser._id.toString(),
            fullName: attempt.studentFullName || studentUser.fullName,
            email: studentUser.email,
            avatar: studentUser.avatar ?? null,
          }
        : null,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      timeSpentSeconds: attempt.timeSpentSeconds,
      answers: attempt.answers,
      grading: attempt.grading,
      correctCount: attempt.correctCount,
      wrongCount: attempt.wrongCount,
      unansweredCount: attempt.unansweredCount,
      totalQuestions: attempt.totalQuestions,
      earnedPoints: attempt.earnedPoints,
      maxPoints: attempt.maxPoints,
      score10: attempt.score10,
      needsManualGrading: attempt.needsManualGrading,
      teacherFeedback: attempt.teacherFeedback,
      gradedAt: attempt.gradedAt?.toISOString() ?? null,
    },
    showAnswers: revealAnswers,
    exam: {
      id: attempt.examId.toString(),
      code: snapshot.code,
      title: attempt.examTitle,
      subtitle: snapshot.subtitle,
      gradeLabel: snapshot.gradeLabel,
      unitTitle: snapshot.unitTitle,
      sourceFile: snapshot.sourceFile,
      sections: snapshot.sections,
      questions: revealAnswers ? snapshot.questions : sanitizeQuestionsForStudent(snapshot.questions),
    },
  };
}

export async function manualGradeAttempt(params: {
  teacherId: string;
  attemptId: string;
  questionGrades: { questionId: number; earnedPoints: number; teacherComment?: string }[];
  teacherFeedback?: string;
}) {
  const attempt = await Attempt.findById(assertObjectId(params.attemptId, 'Mã bài làm'));
  if (!attempt) throw new HttpError(404, 'Không tìm thấy bài làm.', 'ATTEMPT_NOT_FOUND');

  const { teacherId } = await resolveExamSourceForAttempt(attempt);
  if (teacherId !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền chấm bài làm của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  const updateMap = new Map(params.questionGrades.map((g) => [g.questionId, g]));
  let earnedPoints = 0;
  let maxPoints = 0;

  attempt.grading = attempt.grading.map((g) => {
    maxPoints += g.maxPoints;
    const upd = updateMap.get(g.questionId);
    if (upd) {
      const clamped = Math.max(0, Math.min(g.maxPoints, upd.earnedPoints));
      earnedPoints += clamped;
      return {
        ...g,
        earnedPoints: clamped,
        isCorrect: clamped >= g.maxPoints * 0.5,
        needsManualGrading: false,
        teacherComment: upd.teacherComment ?? g.teacherComment ?? '',
      };
    }
    earnedPoints += g.earnedPoints;
    return g;
  });

  attempt.earnedPoints = Math.round(earnedPoints * 100) / 100;
  attempt.maxPoints = Math.round(maxPoints * 100) / 100;
  attempt.score10 = maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 1000) / 100 : 0;
  attempt.needsManualGrading = false;
  attempt.status = 'GRADED';
  attempt.gradedAt = new Date();
  if (params.teacherFeedback !== undefined) {
    attempt.teacherFeedback = params.teacherFeedback.trim();
  }
  await attempt.save();

  // Notify student
  await Notification.create({
    userId: attempt.studentId,
    type: 'ATTEMPT_GRADED',
    title: `Đã có điểm · ${attempt.examTitle}`,
    message: `Giáo viên đã chấm bài của bạn: ${attempt.score10.toFixed(2)}/10.${
      attempt.teacherFeedback ? ` Nhận xét: "${attempt.teacherFeedback.slice(0, 80)}"` : ''
    }`,
    read: false,
    meta: { attemptId: attempt._id.toString() },
  });

  return getAttemptResult({
    userId: params.teacherId,
    role: 'TEACHER',
    attemptId: attempt._id.toString(),
  });
}
