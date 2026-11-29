import mongoose, { Types } from 'mongoose';
import { Assignment } from '../models/Assignment.js';
import { Attempt } from '../models/Attempt.js';
import { Classroom } from '../models/Class.js';
import { ClassMember } from '../models/ClassMember.js';
import { Exam } from '../models/Exam.js';
import { MistakeNote } from '../models/Mistake.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { HttpError } from '../middlewares/error.middleware.js';

function assertObjectId(id: string): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new HttpError(400, 'ID không hợp lệ.', 'INVALID_OBJECT_ID');
  }
  return new Types.ObjectId(id);
}

export async function getTeacherDashboard(teacherId: string) {
  const teacherOid = assertObjectId(teacherId);

  const [classes, examCount, assignments] = await Promise.all([
    Classroom.find({ teacherId: teacherOid, status: 'ACTIVE' }),
    Exam.countDocuments({ teacherId: teacherOid }),
    Assignment.find({ teacherId: teacherOid }).sort({ createdAt: -1 }),
  ]);

  const classIds = classes.map((c) => c._id);
  const assignmentIds = assignments.map((a) => a._id);

  const [memberStudentIds, completedAttempts] = await Promise.all([
    classIds.length > 0 ? ClassMember.distinct('studentId', { classId: { $in: classIds } }) : [],
    assignmentIds.length > 0
      ? Attempt.find({
          assignmentId: { $in: assignmentIds },
          status: { $in: ['SUBMITTED', 'GRADED'] },
        })
          .sort({ submittedAt: -1 })
          .limit(30)
      : [],
  ]);

  const studentIds = [...new Set(completedAttempts.map((a) => a.studentId.toString()))].map(
    (id) => new Types.ObjectId(id)
  );
  const students = studentIds.length > 0 ? await User.find({ _id: { $in: studentIds } }) : [];
  const studentMap = new Map(students.map((s) => [s._id.toString(), s]));
  const classMap = new Map(classes.map((c) => [c._id.toString(), c]));

  const avgScore =
    completedAttempts.length > 0
      ? Math.round(
          (completedAttempts.reduce((s, a) => s + a.score10, 0) / completedAttempts.length) * 100
        ) / 100
      : null;

  return {
    stats: {
      classCount: classes.length,
      studentCount: memberStudentIds.length,
      examCount,
      assignmentCount: assignments.length,
      submissionCount: completedAttempts.length,
      pendingManualCount: completedAttempts.filter((a) => a.needsManualGrading).length,
      averageScore10: avgScore,
    },
    recentSubmissions: completedAttempts.slice(0, 8).map((a) => {
      const stu = studentMap.get(a.studentId.toString());
      const cls = a.classId ? classMap.get(a.classId.toString()) : null;
      return {
        attemptId: a._id.toString(),
        examTitle: a.examTitle,
        className: cls?.name ?? 'Luyện tập',
        studentName: a.studentFullName || stu?.fullName || 'Học sinh',
        studentEmail: stu?.email ?? '',
        studentAvatar: stu?.avatar ?? null,
        score10: a.score10,
        status: a.status,
        needsManualGrading: a.needsManualGrading,
        submittedAt: a.submittedAt?.toISOString() ?? a.updatedAt.toISOString(),
      };
    }),
  };
}

export async function getStudentDashboard(studentId: string) {
  const studentOid = assertObjectId(studentId);

  const [memberships, attempts, mistakes] = await Promise.all([
    ClassMember.find({ studentId: studentOid }),
    Attempt.find({
      studentId: studentOid,
      status: { $in: ['SUBMITTED', 'GRADED'] },
    })
      .sort({ submittedAt: -1 })
      .limit(40),
    MistakeNote.find({ studentId: studentOid }).sort({ mastered: 1, updatedAt: -1 }).limit(80),
  ]);

  const classIds = memberships.map((m) => m.classId);

  // Real Leaderboard across student's joined classes (or global student leaderboard if not in a class yet)
  let leaderboardStudentIds: Types.ObjectId[] = [];
  if (classIds.length > 0) {
    leaderboardStudentIds = (await ClassMember.distinct('studentId', {
      classId: { $in: classIds },
    })) as Types.ObjectId[];
  }

  const matchStage =
    leaderboardStudentIds.length > 0
      ? { studentId: { $in: leaderboardStudentIds }, status: { $in: ['SUBMITTED', 'GRADED'] } }
      : { status: { $in: ['SUBMITTED', 'GRADED'] } };

  const leaderAgg = await Attempt.aggregate<{
    _id: Types.ObjectId;
    totalScore: number;
    avgScore: number;
    completedCount: number;
  }>([
    { $match: matchStage },
    {
      $group: {
        _id: '$studentId',
        totalScore: { $sum: '$earnedPoints' },
        avgScore: { $avg: '$score10' },
        completedCount: { $sum: 1 },
      },
    },
    { $sort: { totalScore: -1, avgScore: -1 } },
    { $limit: 10 },
  ]);

  const leaderUsers =
    leaderAgg.length > 0
      ? await User.find({ _id: { $in: leaderAgg.map((l) => l._id) } })
      : [];
  const leaderUserMap = new Map(leaderUsers.map((u) => [u._id.toString(), u]));

  const avgScore =
    attempts.length > 0
      ? Math.round((attempts.reduce((s, a) => s + a.score10, 0) / attempts.length) * 100) / 100
      : null;

  return {
    stats: {
      classCount: memberships.length,
      completedAttempts: attempts.length,
      averageScore10: avgScore,
      activeMistakes: mistakes.filter((m) => !m.mastered).length,
      masteredMistakes: mistakes.filter((m) => m.mastered).length,
    },
    history: attempts.map((a) => ({
      attemptId: a._id.toString(),
      assignmentId: a.assignmentId?.toString() ?? null,
      examId: a.examId.toString(),
      examTitle: a.examTitle,
      examCode: a.examCode,
      attemptNumber: a.attemptNumber,
      status: a.status,
      score10: a.score10,
      correctCount: a.correctCount,
      totalQuestions: a.totalQuestions,
      timeSpentSeconds: a.timeSpentSeconds,
      needsManualGrading: a.needsManualGrading,
      teacherFeedback: a.teacherFeedback,
      submittedAt: a.submittedAt?.toISOString() ?? a.updatedAt.toISOString(),
    })),
    mistakes: mistakes.map((m) => ({
      id: m._id.toString(),
      examId: m.examId.toString(),
      examTitle: m.examTitle,
      questionId: m.questionId,
      tag: m.tag,
      prompt: m.prompt,
      studentAnswer: m.studentAnswer,
      correctAnswer: m.correctAnswer,
      explanation: m.explanation,
      mastered: m.mastered,
      updatedAt: m.updatedAt.toISOString(),
    })),
    leaderboard: leaderAgg.map((row, idx) => {
      const u = leaderUserMap.get(row._id.toString());
      return {
        rank: idx + 1,
        studentId: row._id.toString(),
        fullName: u?.fullName ?? 'Học sinh',
        avatar: u?.avatar ?? null,
        totalPoints: Math.round(row.totalScore * 10),
        avgScore10: Math.round(row.avgScore * 100) / 100,
        completedCount: row.completedCount,
        isCurrentUser: row._id.toString() === studentId,
      };
    }),
  };
}

export async function toggleMistakeMastered(studentId: string, mistakeId: string) {
  const note = await MistakeNote.findById(assertObjectId(mistakeId));
  if (!note) throw new HttpError(404, 'Không tìm thấy ghi chú lỗi sai.', 'MISTAKE_NOT_FOUND');
  if (note.studentId.toString() !== studentId) {
    throw new HttpError(403, 'Không có quyền thao tác mục này.', 'FORBIDDEN_RESOURCE');
  }
  note.mastered = !note.mastered;
  await note.save();
  return { id: note._id.toString(), mastered: note.mastered };
}

export async function deleteMistakeNote(studentId: string, mistakeId: string) {
  const note = await MistakeNote.findById(assertObjectId(mistakeId));
  if (!note) throw new HttpError(404, 'Không tìm thấy ghi chú lỗi sai.', 'MISTAKE_NOT_FOUND');
  if (note.studentId.toString() !== studentId) {
    throw new HttpError(403, 'Không có quyền xóa mục này.', 'FORBIDDEN_RESOURCE');
  }
  await MistakeNote.deleteOne({ _id: note._id });
}

export async function listNotifications(userId: string) {
  const userOid = assertObjectId(userId);
  const items = await Notification.find({ userId: userOid }).sort({ createdAt: -1 }).limit(25);
  return {
    unreadCount: items.filter((n) => !n.read).length,
    notifications: items.map((n) => ({
      id: n._id.toString(),
      type: n.type,
      title: n.title,
      message: n.message,
      read: n.read,
      meta: n.meta ?? {},
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

export async function markAllNotificationsRead(userId: string) {
  await Notification.updateMany(
    { userId: assertObjectId(userId), read: false },
    { $set: { read: true } }
  );
}
