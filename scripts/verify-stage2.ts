import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { User } from '../src/models/User.js';
import { Classroom } from '../src/models/Class.js';
import { ClassMember } from '../src/models/ClassMember.js';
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
      googleId: `test_ta_${suffix}`,
      email: `ta_${suffix}@test.local`,
      fullName: 'Teacher A',
      role: 'TEACHER',
    }),
    User.create({
      googleId: `test_tb_${suffix}`,
      email: `tb_${suffix}@test.local`,
      fullName: 'Teacher B',
      role: 'TEACHER',
    }),
    User.create({
      googleId: `test_st_${suffix}`,
      email: `st_${suffix}@test.local`,
      fullName: 'Student S',
      role: 'STUDENT',
    }),
  ]);

  let createdClassId: string | null = null;
  try {
    const tokA = signAccessToken(teacherA);
    const tokB = signAccessToken(teacherB);
    const tokS = signAccessToken(studentS);

    // 1. Unauthenticated -> 401
    const r0 = await fetch(`${API}/classes`);
    assert(r0.status === 401, 'Unauthenticated GET /classes -> 401');

    // 2. Student cannot create class -> 403
    const r1 = await fetch(`${API}/classes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ name: 'Hack Class', gradeLabel: 'Lớp 11' }),
    });
    assert(r1.status === 403, 'Student POST /classes -> 403 FORBIDDEN_ROLE');

    // 3. Teacher A creates class -> 201
    const r2 = await fetch(`${API}/classes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({
        name: 'Tiếng Anh 11A',
        gradeLabel: 'Lớp 11',
        description: 'Global Success Unit 4',
      }),
    });
    const d2 = (await r2.json()) as { data: { classroom: { id: string; joinCode: string } } };
    assert(
      r2.status === 201 && d2.data.classroom.joinCode.length === 6,
      `Teacher A POST /classes -> 201 with 6-char joinCode (${d2.data.classroom.joinCode})`
    );
    createdClassId = d2.data.classroom.id;
    const code = d2.data.classroom.joinCode;

    // 4. Teacher B cannot inspect Teacher A class -> 403
    const r3 = await fetch(`${API}/classes/${createdClassId}/students`, {
      headers: { Authorization: `Bearer ${tokB}` },
    });
    assert(r3.status === 403, 'Teacher B GET Teacher A students -> 403 FORBIDDEN_RESOURCE');

    // 5. Student S joins by joinCode (lowercase) -> 200
    const r4 = await fetch(`${API}/classes/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ joinCode: code.toLowerCase() }),
    });
    const d4 = (await r4.json()) as { data: { classroom: { studentCount: number } } };
    assert(
      r4.status === 200 && d4.data.classroom.studentCount === 1,
      'Student S POST /classes/join -> 200 (case-insensitive)'
    );

    // 6. Duplicate join -> 409
    const r5 = await fetch(`${API}/classes/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ joinCode: code }),
    });
    assert(r5.status === 409, 'Student S duplicate join -> 409 ALREADY_JOINED');

    // 7. Teacher A fetches students -> includes Student S
    const r6 = await fetch(`${API}/classes/${createdClassId}/students`, {
      headers: { Authorization: `Bearer ${tokA}` },
    });
    const d6 = (await r6.json()) as { data: { students: { email: string }[] } };
    assert(
      r6.status === 200 &&
        d6.data.students.length === 1 &&
        d6.data.students[0].email === studentS.email,
      'Teacher A GET students -> 1 student matched'
    );

    // 8. Student S lists joined classes -> sees Teacher A class
    const r7 = await fetch(`${API}/classes`, {
      headers: { Authorization: `Bearer ${tokS}` },
    });
    const d7 = (await r7.json()) as { data: { classes: { id: string }[] } };
    assert(
      r7.status === 200 &&
        d7.data.classes.length === 1 &&
        d7.data.classes[0].id === createdClassId,
      'Student S GET /classes -> sees joined class'
    );

    // 9. Teacher A regenerates code -> new code
    const r8 = await fetch(`${API}/classes/${createdClassId}/regenerate-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    const d8 = (await r8.json()) as { data: { classroom: { joinCode: string } } };
    assert(
      r8.status === 200 && d8.data.classroom.joinCode !== code,
      `Teacher A regenerate-code -> new code (${d8.data.classroom.joinCode})`
    );

    // 10. Teacher A removes student -> 200
    const r9 = await fetch(`${API}/classes/${createdClassId}/students/${studentS._id.toString()}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    assert(r9.status === 200, 'Teacher A DELETE student -> 200');

    // 11. Teacher A deletes class -> 200
    const r10 = await fetch(`${API}/classes/${createdClassId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokA}` },
    });
    assert(r10.status === 200, 'Teacher A DELETE class -> 200');
    createdClassId = null;

    console.log('\n🎉 ALL 11 LIVE MONGODB CLASSROOM & RBAC TESTS PASSED!');
  } finally {
    if (createdClassId) {
      await ClassMember.deleteMany({ classId: createdClassId });
      await Classroom.deleteOne({ _id: createdClassId });
    }
    await User.deleteMany({ _id: { $in: [teacherA._id, teacherB._id, studentS._id] } });
    await disconnectDatabase();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
