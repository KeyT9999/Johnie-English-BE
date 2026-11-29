import { connectDatabase } from '../src/config/database.js';
import { User } from '../src/models/User.js';
import { Attempt } from '../src/models/Attempt.js';
import { Exam } from '../src/models/Exam.js';
import { CurriculumUnit } from '../src/models/Unit.js';
import { signAccessToken } from '../src/services/auth.service.js';

const API_BASE = 'http://localhost:4000/api';

async function api<T>(path: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const json = await res.json();
  return { status: res.status, json: json as { success: boolean; data?: T; error?: { message: string } } };
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  PASS: ${msg}`);
}

async function run() {
  await connectDatabase();
  const suffix = Date.now();
  const testEmail = `verify-profile-${suffix}@example.com`;
  let studentId = '';
  let unitId = '';
  let examId = '';
  let attemptId = '';

  try {
    console.log('1. Creating temporary test student & published exam...');
    const student = await User.create({
      googleId: `google-verify-${suffix}`,
      email: testEmail,
      fullName: 'Google Default Name',
      role: 'STUDENT',
      status: 'ACTIVE',
    });
    studentId = student._id.toString();
    const token = signAccessToken(student);

    // 2. Reject too-short fullName
    const badRes = await api('/auth/profile', token, {
      method: 'PATCH',
      body: JSON.stringify({ fullName: 'A' }),
    });
    assert(badRes.status === 400, 'PATCH /api/auth/profile rejects 1-char fullName (HTTP 400)');

    // 3. Update full profile
    const updRes = await api<{
      user: {
        fullName: string;
        isCustomName: boolean;
        profile: {
          phone: string;
          dateOfBirth: string;
          grade: number;
          className: string;
          school: string;
          targetBand: string;
          bio: string;
        };
      };
    }>('/auth/profile', token, {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: 'Trần Gia Bảo',
        profile: {
          phone: '0912345678',
          dateOfBirth: '2009-05-14',
          grade: 11,
          className: '11A2',
          school: 'THPT Chu Văn An',
          targetBand: 'IELTS 7.0+',
          bio: 'Mục tiêu đạt 9+ môn Tiếng Anh',
        },
      }),
    });
    assert(updRes.status === 200 && updRes.json.success, 'PATCH /api/auth/profile succeeds (HTTP 200)');
    assert(updRes.json.data?.user.fullName === 'Trần Gia Bảo', 'Profile fullName updated to "Trần Gia Bảo"');
    assert(updRes.json.data?.user.isCustomName === true, 'isCustomName flag set to true');
    assert(
      updRes.json.data?.user.profile.className === '11A2' &&
        updRes.json.data?.user.profile.school === 'THPT Chu Văn An' &&
        updRes.json.data?.user.profile.grade === 11,
      'Extended profile fields (grade, className, school) saved'
    );

    // 4. Verify persistence via GET /api/auth/me
    const meRes = await api<{ user: { fullName: string; profile: { phone: string; bio: string } } }>(
      '/auth/me',
      token
    );
    assert(
      meRes.status === 200 &&
        meRes.json.data?.user.fullName === 'Trần Gia Bảo' &&
        meRes.json.data?.user.profile.phone === '0912345678',
      'GET /api/auth/me returns persisted profile from MongoDB'
    );

    // 5. Create temp published exam & start practice attempt with studentFullName
    const unit = await CurriculumUnit.create({
      teacherId: student._id,
      gradeCode: 'LOP_11',
      unitNumber: 99,
      title: `Verify Unit ${suffix}`,
    });
    unitId = unit._id.toString();

    const exam = await Exam.create({
      teacherId: student._id,
      gradeCode: 'LOP_11',
      unitId: unit._id,
      code: `VERIFY-${suffix}`,
      title: 'Verify Name Gate Exam',
      subtitle: 'Test',
      durationMinutes: 15,
      status: 'PUBLISHED',
      sections: [
        {
          id: 'A',
          code: 'A',
          shortTitle: 'Quiz',
          title: 'Quiz',
          instruction: 'Choose A',
          accentHex: '#2F63E0',
          accentTextHex: '#FFFFFF',
          questionIds: [1],
        },
      ],
      questions: [
        {
          id: 1,
          sectionId: 'A',
          type: 'MULTIPLE_CHOICE',
          prompt: 'Hello ___',
          options: [
            { id: 'A', text: 'world' },
            { id: 'B', text: 'word' },
          ],
          correctOptionId: 'A',
          points: 1,
          explanation: 'Hello world',
          verified: true,
        },
      ],
    });
    examId = exam._id.toString();

    const startRes = await api<{ attempt: { id: string; studentFullName: string } }>(
      '/attempts/start',
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          examId,
          studentFullName: 'Nguyễn Minh Anh (Thi thật)',
        }),
      }
    );
    assert(startRes.status === 200 && startRes.json.success, 'POST /api/attempts/start accepts studentFullName');
    assert(
      startRes.json.data?.attempt.studentFullName === 'Nguyễn Minh Anh (Thi thật)',
      'Attempt stores studentFullName'
    );
    attemptId = startRes.json.data?.attempt.id ?? '';

    // 6. Submit and check result student name
    const subRes = await api<{ attempt: { student: { fullName: string } | null; score10: number } }>(
      `/attempts/${attemptId}/submit`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          answers: [{ questionId: 1, selectedOptionIds: ['A'] }],
        }),
      }
    );
    assert(
      subRes.status === 200 &&
        subRes.json.data?.attempt.student?.fullName === 'Nguyễn Minh Anh (Thi thật)' &&
        subRes.json.data?.attempt.score10 === 10,
      'Submitted attempt result preserves confirmed studentFullName & grades 10/10'
    );

    console.log('\nALL 7/7 PROFILE & STUDENT NAME GATE CHECKS PASSED!');
  } finally {
    if (attemptId) await Attempt.deleteOne({ _id: attemptId }).catch(() => {});
    if (examId) await Exam.deleteOne({ _id: examId }).catch(() => {});
    if (unitId) await CurriculumUnit.deleteOne({ _id: unitId }).catch(() => {});
    if (studentId) await User.deleteOne({ _id: studentId }).catch(() => {});
  }
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
