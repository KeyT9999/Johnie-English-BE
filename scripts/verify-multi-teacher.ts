import { connectDatabase } from '../src/config/database.js';
import { Classroom } from '../src/models/Class.js';
import { ClassMember } from '../src/models/ClassMember.js';
import { Exam } from '../src/models/Exam.js';
import { TeacherInvite } from '../src/models/TeacherInvite.js';
import { CurriculumUnit } from '../src/models/Unit.js';
import { User } from '../src/models/User.js';
import { signAccessToken } from '../src/services/auth.service.js';
import { isTeacherEmail } from '../src/services/teacher.service.js';

const API_BASE = 'http://localhost:4000/api';

async function api<T>(path: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const json = await res.json();
  return {
    status: res.status,
    json: json as { success: boolean; data?: T; error?: { code: string; message: string } },
  };
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  PASS: ${msg}`);
}

async function run() {
  await connectDatabase();
  const sfx = Date.now();
  const emailA = `teacher-a-${sfx}@example.com`;
  const emailB = `teacher-b-${sfx}@example.com`;
  const emailExistingStu = `existing-stu-${sfx}@example.com`;
  const emailStudentOfA = `student-of-a-${sfx}@example.com`;

  const createdUserIds: string[] = [];
  const createdClassIds: string[] = [];
  const createdUnitIds: string[] = [];
  const createdExamIds: string[] = [];

  try {
    const teacherA = await User.create({
      googleId: `g-ta-${sfx}`,
      email: emailA,
      fullName: 'Teacher A',
      role: 'TEACHER',
      status: 'ACTIVE',
    });
    createdUserIds.push(teacherA._id.toString());
    const tokenA = signAccessToken(teacherA);

    const existingStu = await User.create({
      googleId: `g-es-${sfx}`,
      email: emailExistingStu,
      fullName: 'Existing Student Promoted',
      role: 'STUDENT',
      status: 'ACTIVE',
    });
    createdUserIds.push(existingStu._id.toString());

    const studentOfA = await User.create({
      googleId: `g-sa-${sfx}`,
      email: emailStudentOfA,
      fullName: 'Student Of Teacher A',
      role: 'STUDENT',
      status: 'ACTIVE',
    });
    createdUserIds.push(studentOfA._id.toString());
    const tokenStuA = signAccessToken(studentOfA);

    // 1. Student cannot add teachers
    const stuTry = await api('/teachers', tokenStuA, {
      method: 'POST',
      body: JSON.stringify({ email: emailB }),
    });
    assert(stuTry.status === 403, 'Student blocked from POST /api/teachers (403)');

    // 2. Teacher A adds Teacher B by email only (before Teacher B ever logs in)
    const addB = await api<{ teacher: { email: string; status: string }; upgradedExistingUser: boolean }>(
      '/teachers',
      tokenA,
      {
        method: 'POST',
        body: JSON.stringify({ email: emailB }),
      }
    );
    assert(addB.status === 201 && addB.json.data?.teacher.status === 'PENDING', 'Teacher A adds Teacher B email -> PENDING');
    assert((await isTeacherEmail(emailB)) === true, 'isTeacherEmail(emailB) === true (Google login auto-assigns TEACHER)');

    // 3. Teacher A adds an existing STUDENT email -> immediately upgraded to TEACHER
    const addExisting = await api<{ upgradedExistingUser: boolean; teacher: { status: string } }>(
      '/teachers',
      tokenA,
      {
        method: 'POST',
        body: JSON.stringify({ email: emailExistingStu }),
      }
    );
    assert(
      addExisting.status === 201 &&
        addExisting.json.data?.upgradedExistingUser === true &&
        addExisting.json.data?.teacher.status === 'ACTIVE',
      'Adding existing STUDENT email immediately promotes them to ACTIVE TEACHER'
    );

    // 4. Simulate Teacher B logging in via Google (now a TEACHER user)
    const teacherB = await User.create({
      googleId: `g-tb-${sfx}`,
      email: emailB,
      fullName: 'Teacher B',
      role: (await isTeacherEmail(emailB)) ? 'TEACHER' : 'STUDENT',
      status: 'ACTIVE',
    });
    createdUserIds.push(teacherB._id.toString());
    assert(teacherB.role === 'TEACHER', 'Teacher B receives TEACHER role on first login');
    const tokenB = signAccessToken(teacherB);

    // 5. Both Teacher A and Teacher B create their OWN Unit 1 in LOP_11 + their OWN published Exam
    const uARes = await api<{ unit: { id: string } }>('/exams/units', tokenA, {
      method: 'POST',
      body: JSON.stringify({ gradeCode: 'LOP_11', unitNumber: 1, title: 'Unit 1 Private A' }),
    });
    const uBRes = await api<{ unit: { id: string } }>('/exams/units', tokenB, {
      method: 'POST',
      body: JSON.stringify({ gradeCode: 'LOP_11', unitNumber: 1, title: 'Unit 1 Private B' }),
    });
    assert(uARes.status === 201 && uBRes.status === 201, 'Both Teacher A and Teacher B independently create LOP_11 Unit 1');
    const unitAId = uARes.json.data!.unit.id;
    const unitBId = uBRes.json.data!.unit.id;
    createdUnitIds.push(unitAId, unitBId);

    const makeExamBody = (unitId: string, title: string) => ({
      gradeCode: 'LOP_11',
      unitId,
      title,
      durationMinutes: 20,
      status: 'PUBLISHED',
      sections: [
        {
          id: 'A',
          code: 'A',
          shortTitle: 'Part A',
          title: 'Section A',
          instruction: 'Choose A',
          questionIds: [1],
        },
      ],
      questions: [
        {
          id: 1,
          sectionId: 'A',
          type: 'MULTIPLE_CHOICE',
          prompt: `Question in ${title}`,
          options: [
            { id: 'A', text: 'Opt A' },
            { id: 'B', text: 'Opt B' },
          ],
          correctOptionId: 'A',
          explanation: 'Test',
          points: 1,
        },
      ],
    });

    const exARes = await api<{ exam: { id: string } }>('/exams', tokenA, {
      method: 'POST',
      body: JSON.stringify(makeExamBody(unitAId, 'Exam Private A')),
    });
    const exBRes = await api<{ exam: { id: string } }>('/exams', tokenB, {
      method: 'POST',
      body: JSON.stringify(makeExamBody(unitBId, 'Exam Private B')),
    });
    assert(exARes.status === 201 && exBRes.status === 201, 'Both Teacher A and Teacher B create their own published exams');
    const examAId = exARes.json.data!.exam.id;
    const examBId = exBRes.json.data!.exam.id;
    createdExamIds.push(examAId, examBId);

    // 6. Strict Teacher-to-Teacher Isolation Checks
    const treeA = await api<{ units: { id: string }[]; exams: { id: string }[] }>('/exams/tree', tokenA);
    const treeB = await api<{ units: { id: string }[]; exams: { id: string }[] }>('/exams/tree', tokenB);
    assert(
      treeA.json.data!.units.some((u) => u.id === unitAId) &&
        !treeA.json.data!.units.some((u) => u.id === unitBId) &&
        !treeA.json.data!.exams.some((e) => e.id === examBId),
      'Teacher A sees ONLY own Units/Exams (ZERO visibility into Teacher B)'
    );
    assert(
      treeB.json.data!.units.some((u) => u.id === unitBId) &&
        !treeB.json.data!.units.some((u) => u.id === unitAId) &&
        !treeB.json.data!.exams.some((e) => e.id === examAId),
      'Teacher B sees ONLY own Units/Exams (ZERO visibility into Teacher A)'
    );

    const crossGet = await api(`/exams/${examAId}`, tokenB);
    assert(crossGet.status === 403, 'Teacher B blocked from GET /api/exams/:examAId (403)');

    const crossStart = await api('/attempts/start', tokenB, {
      method: 'POST',
      body: JSON.stringify({ examId: examAId }),
    });
    assert(crossStart.status === 403, 'Teacher B blocked from starting Teacher A exam (403)');

    // 7. Student enrolled ONLY in Teacher A's class sees ONLY Teacher A's exams
    const clsARes = await api<{ classroom: { id: string; joinCode: string } }>('/classes', tokenA, {
      method: 'POST',
      body: JSON.stringify({ name: '11A Teacher A', gradeLabel: 'Lớp 11' }),
    });
    createdClassIds.push(clsARes.json.data!.classroom.id);

    await api('/classes/join', tokenStuA, {
      method: 'POST',
      body: JSON.stringify({ joinCode: clsARes.json.data!.classroom.joinCode }),
    });

    const treeStuA = await api<{ exams: { id: string; teacherName?: string }[] }>('/exams/tree', tokenStuA);
    assert(
      treeStuA.json.data!.exams.some((e) => e.id === examAId) &&
        !treeStuA.json.data!.exams.some((e) => e.id === examBId),
      'Student of Teacher A sees ONLY Teacher A exams (NOT Teacher B exams)'
    );

    const stuStartB = await api('/attempts/start', tokenStuA, {
      method: 'POST',
      body: JSON.stringify({ examId: examBId }),
    });
    assert(stuStartB.status === 403, 'Student of Teacher A blocked from starting Teacher B exam (403)');

    // 8. Teacher A lists & removes Teacher B
    const listRes = await api<{ teachers: { email: string; unitCount: number; examCount: number }[] }>(
      '/teachers',
      tokenA
    );
    const rowB = listRes.json.data!.teachers.find((t) => t.email === emailB);
    assert(
      Boolean(rowB) && rowB!.unitCount === 1 && rowB!.examCount === 1,
      'GET /api/teachers lists Teacher B with accurate unitCount=1 & examCount=1'
    );

    const delB = await api(`/teachers/${encodeURIComponent(emailB)}`, tokenA, { method: 'DELETE' });
    assert(delB.status === 200 && (await isTeacherEmail(emailB)) === false, 'DELETE /api/teachers/:email revokes teacher access');

    console.log('\nALL 12/12 MULTI-TEACHER & PER-TEACHER ISOLATION CHECKS PASSED!');
  } finally {
    await TeacherInvite.deleteMany({ email: { $in: [emailB, emailExistingStu] } }).catch(() => {});
    if (createdExamIds.length) await Exam.deleteMany({ _id: { $in: createdExamIds } }).catch(() => {});
    if (createdUnitIds.length) await CurriculumUnit.deleteMany({ _id: { $in: createdUnitIds } }).catch(() => {});
    if (createdClassIds.length) {
      await ClassMember.deleteMany({ classId: { $in: createdClassIds } }).catch(() => {});
      await Classroom.deleteMany({ _id: { $in: createdClassIds } }).catch(() => {});
    }
    if (createdUserIds.length) await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
  }
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
