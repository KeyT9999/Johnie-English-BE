import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { User } from '../src/models/User.js';
import { CurriculumUnit } from '../src/models/Unit.js';
import { Exam } from '../src/models/Exam.js';
import { signAccessToken } from '../src/services/auth.service.js';

const API = 'http://localhost:4000/api';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`PASS: ${msg}`);
}

async function run() {
  await connectDatabase();
  const suffix = Date.now();
  const [teacherA, teacherB, studentS] = await Promise.all([
    User.create({
      googleId: `ex_ta_${suffix}`,
      email: `ex_ta_${suffix}@test.local`,
      fullName: 'Exam Teacher A',
      role: 'TEACHER',
    }),
    User.create({
      googleId: `ex_tb_${suffix}`,
      email: `ex_tb_${suffix}@test.local`,
      fullName: 'Exam Teacher B',
      role: 'TEACHER',
    }),
    User.create({
      googleId: `ex_st_${suffix}`,
      email: `ex_st_${suffix}@test.local`,
      fullName: 'Exam Student S',
      role: 'STUDENT',
    }),
  ]);

  try {
    const tokA = signAccessToken(teacherA);
    const tokB = signAccessToken(teacherB);
    const tokS = signAccessToken(studentS);

    // 1. Tree returns all 15 grade levels (LOP_1..LOP_12, CAMBRIDGE, IELTS_60, IELTS_70)
    const rTree = await fetch(`${API}/exams/tree`, {
      headers: { Authorization: `Bearer ${tokA}` },
    });
    const dTree = (await rTree.json()) as { data: { grades: { code: string }[] } };
    assert(
      rTree.status === 200 && dTree.data.grades.length === 15,
      `GET /exams/tree returns 15 grade levels (Tiểu học 1–5, Lớp 6–12, Cambridge, IELTS 6.0+, 7.0+)`
    );

    // 2. Student cannot create Unit -> 403
    const rStudentUnit = await fetch(`${API}/exams/units`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ gradeCode: 'LOP_1', title: 'Unit 1: Hello' }),
    });
    assert(rStudentUnit.status === 403, 'Student POST /exams/units -> 403 FORBIDDEN_ROLE');

    // 3. Teacher A creates Unit in LOP_1 (Tiểu học) -> 201
    const rUnit = await fetch(`${API}/exams/units`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ gradeCode: 'LOP_1', unitNumber: 1, title: 'Hello & Colors' }),
    });
    const dUnit = (await rUnit.json()) as { data: { unit: { id: string; gradeLabel: string } } };
    assert(
      rUnit.status === 201 && dUnit.data.unit.gradeLabel === 'Lớp 1',
      'Teacher A creates Unit 1 under Lớp 1 (Tiểu học) -> 201'
    );
    const unitId = dUnit.data.unit.id;

    // 4. Teacher A creates DRAFT Exam inside Lớp 1 -> Unit 1 -> 201
    const rExam = await fetch(`${API}/exams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({
        gradeCode: 'LOP_1',
        unitId,
        title: 'Đề luyện tập số 01 - Colors',
        durationMinutes: 20,
        status: 'DRAFT',
        sections: [
          {
            id: 'A',
            code: 'A',
            shortTitle: 'Vocabulary',
            title: 'Section A · Vocabulary',
            instruction: 'Choose the best answer.',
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
            skill: 'VOCAB_GRAMMAR',
            tag: 'Colors',
            prompt: 'The sky is ______.',
            options: [
              { id: 'A', text: 'blue' },
              { id: 'B', text: 'cat' },
              { id: 'C', text: 'book' },
              { id: 'D', text: 'chair' },
            ],
            correctOptionId: 'A',
            explanation: 'Blue nghĩa là màu xanh dương.',
            points: 1,
            verified: true,
          },
        ],
      }),
    });
    const dExam = (await rExam.json()) as { data: { exam: { id: string; status: string } } };
    assert(
      rExam.status === 201 && dExam.data.exam.status === 'DRAFT',
      'Teacher A creates DRAFT exam in Lớp 1 -> Unit 1 -> 201'
    );
    const examId = dExam.data.exam.id;

    // 5. Student cannot open DRAFT exam -> 403
    const rDraftStudent = await fetch(`${API}/exams/${examId}`, {
      headers: { Authorization: `Bearer ${tokS}` },
    });
    assert(rDraftStudent.status === 403, 'Student GET DRAFT exam -> 403 EXAM_NOT_PUBLISHED');

    // 6. Teacher B cannot edit Teacher A exam -> 403
    const rOtherTeacher = await fetch(`${API}/exams/${examId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB}` },
      body: JSON.stringify({ status: 'PUBLISHED' }),
    });
    assert(rOtherTeacher.status === 403, 'Teacher B PUT Teacher A exam -> 403 FORBIDDEN_RESOURCE');

    // 7. Teacher A publishes exam -> Student can now fetch it (200)
    const rPub = await fetch(`${API}/exams/${examId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ status: 'PUBLISHED' }),
    });
    assert(rPub.status === 200, 'Teacher A publishes exam -> 200');

    const rPubStudent = await fetch(`${API}/exams/${examId}`, {
      headers: { Authorization: `Bearer ${tokS}` },
    });
    assert(rPubStudent.status === 200, 'Student GET PUBLISHED exam -> 200');

    // 8. Seed GS 11 Unit 4 (40 questions) idempotently -> 201 then 200
    const rSeed1 = await fetch(`${API}/exams/seed-sample`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    const dSeed1 = (await rSeed1.json()) as {
      data: { created: boolean; exam: { questions: unknown[] } };
    };
    assert(
      rSeed1.status === 201 && dSeed1.data.created && dSeed1.data.exam.questions.length === 40,
      'POST /exams/seed-sample seeds 40 real GS 11 Unit 4 questions into MongoDB'
    );

    const rSeed2 = await fetch(`${API}/exams/seed-sample`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    const dSeed2 = (await rSeed2.json()) as { data: { created: boolean } };
    assert(rSeed2.status === 200 && !dSeed2.data.created, 'POST /exams/seed-sample is idempotent');

    // 9. Delete exam & unit cleanly
    const rDelExam = await fetch(`${API}/exams/${examId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    assert(rDelExam.status === 200, 'Teacher A DELETE exam -> 200');

    const rDelUnit = await fetch(`${API}/exams/units/${unitId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    assert(rDelUnit.status === 200, 'Teacher A DELETE unit -> 200');

    console.log('\n🎉 ALL 11 GRADE -> UNIT -> EXAM MONGODB TESTS PASSED!');
  } finally {
    await Exam.deleteMany({ teacherId: { $in: [teacherA._id, teacherB._id] } });
    await CurriculumUnit.deleteMany({ teacherId: { $in: [teacherA._id, teacherB._id] } });
    await User.deleteMany({ _id: { $in: [teacherA._id, teacherB._id, studentS._id] } });
    await disconnectDatabase();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
