import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { Assignment } from '../src/models/Assignment.js';
import { Attempt } from '../src/models/Attempt.js';
import { Classroom } from '../src/models/Class.js';
import { ClassMember } from '../src/models/ClassMember.js';
import { Exam } from '../src/models/Exam.js';
import { MistakeNote } from '../src/models/Mistake.js';
import { Notification } from '../src/models/Notification.js';
import { CurriculumUnit } from '../src/models/Unit.js';
import { User } from '../src/models/User.js';
import { signAccessToken } from '../src/services/auth.service.js';

const API = 'http://localhost:4000/api';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`PASS: ${msg}`);
}

async function run() {
  await connectDatabase();
  const suffix = Date.now();
  const [teacher, student] = await Promise.all([
    User.create({
      googleId: `lms_t_${suffix}`,
      email: `lms_t_${suffix}@test.local`,
      fullName: 'Test Teacher',
      role: 'TEACHER',
    }),
    User.create({
      googleId: `lms_s_${suffix}`,
      email: `lms_s_${suffix}@test.local`,
      fullName: 'Test Student',
      role: 'STUDENT',
    }),
  ]);

  try {
    const tokT = signAccessToken(teacher);
    const tokS = signAccessToken(student);

    // 1. REAL PDF Upload & Parse with GS 11 - U4 - ADVANCED 02.pdf
    const pdfPath = path.resolve(process.cwd(), '..', 'GS 11 - U4 - ADVANCED 02.pdf');
    const pdfBytes = await fs.readFile(pdfPath);
    const formData = new FormData();
    formData.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'GS 11 - U4 - ADVANCED 02.pdf');

    const rPdf = await fetch(`${API}/exams/import-pdf`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokT}` },
      body: formData,
    });
    const dPdf = (await rPdf.json()) as {
      data: { draft: { sourcePages: number; sections: unknown[]; questions: unknown[] } };
    };
    assert(
      rPdf.status === 200 &&
        dPdf.data.draft.sourcePages === 8 &&
        dPdf.data.draft.questions.length === 40,
      `POST /exams/import-pdf extracted ${dPdf.data.draft.sourcePages} pages & ${dPdf.data.draft.questions.length} questions from real PDF`
    );

    // 2. Teacher creates Class & Student joins
    const rCls = await fetch(`${API}/classes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokT}` },
      body: JSON.stringify({ name: 'Lớp 11A1 Full Test', gradeLabel: 'Lớp 11' }),
    });
    const dCls = (await rCls.json()) as { data: { classroom: { id: string; joinCode: string } } };
    const classId = dCls.data.classroom.id;

    const rJoin = await fetch(`${API}/classes/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ joinCode: dCls.data.classroom.joinCode }),
    });
    assert(rJoin.status === 200, 'Student joined class');

    // 3. Teacher creates Unit & Multi-Type Exam (MC + MultiSelect + FillInBlank + TrueFalse + Essay)
    const rUnit = await fetch(`${API}/exams/units`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokT}` },
      body: JSON.stringify({ gradeCode: 'IELTS_60', unitNumber: 1, title: 'Mixed Question Types' }),
    });
    const dUnit = (await rUnit.json()) as { data: { unit: { id: string } } };

    const rExam = await fetch(`${API}/exams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokT}` },
      body: JSON.stringify({
        gradeCode: 'IELTS_60',
        unitId: dUnit.data.unit.id,
        title: 'Mixed Skill Evaluation',
        durationMinutes: 30,
        status: 'PUBLISHED',
        sections: [
          {
            id: 'A',
            code: 'A',
            shortTitle: 'Mixed',
            title: 'Section A · All Types',
            instruction: 'Answer all 5 questions.',
            accentHex: '#2F63E0',
            accentTextHex: '#FFFFFF',
            questionIds: [1, 2, 3, 4, 5],
          },
        ],
        questions: [
          {
            id: 1,
            sectionId: 'A',
            type: 'MULTIPLE_CHOICE',
            skill: 'VOCAB_GRAMMAR',
            tag: 'MC',
            prompt: 'Vietnam joined ASEAN in ____.',
            options: [
              { id: 'A', text: '1995' },
              { id: 'B', text: '1984' },
              { id: 'C', text: '1999' },
              { id: 'D', text: '1967' },
            ],
            correctOptionId: 'A',
            explanation: 'Vietnam joined ASEAN on 28 July 1995.',
            points: 1,
            verified: true,
          },
          {
            id: 2,
            sectionId: 'A',
            type: 'MULTIPLE_SELECT',
            skill: 'VOCAB_GRAMMAR',
            tag: 'Multi',
            prompt: 'Select TWO ASEAN founding countries:',
            options: [
              { id: 'A', text: 'Thailand' },
              { id: 'B', text: 'Singapore' },
              { id: 'C', text: 'Vietnam' },
              { id: 'D', text: 'Cambodia' },
            ],
            correctOptionIds: ['A', 'B'],
            explanation: 'Thailand & Singapore were founding members in 1967.',
            points: 2,
            verified: true,
          },
          {
            id: 3,
            sectionId: 'A',
            type: 'TRUE_FALSE',
            skill: 'READING',
            tag: 'TF',
            prompt: 'Brunei joined ASEAN after 1990.',
            options: [
              { id: 'A', text: 'True' },
              { id: 'B', text: 'False' },
            ],
            correctOptionId: 'B',
            explanation: 'Brunei joined in 1984.',
            points: 1,
            verified: true,
          },
          {
            id: 4,
            sectionId: 'A',
            type: 'FILL_IN_BLANK',
            skill: 'VOCAB_GRAMMAR',
            tag: 'Fill',
            prompt: 'She ______ (go) to school every day.',
            options: [],
            acceptedAnswers: ['goes'],
            explanation: 'Present simple 3rd person singular.',
            points: 1,
            verified: true,
          },
          {
            id: 5,
            sectionId: 'A',
            type: 'ESSAY_WRITING',
            skill: 'WRITING',
            tag: 'Essay',
            prompt: 'Write 2 sentences about ASEAN youth cooperation.',
            options: [],
            explanation: 'Teacher rubric',
            points: 5,
            verified: true,
          },
        ],
      }),
    });
    const dExam = (await rExam.json()) as { data: { exam: { id: string } } };
    assert(rExam.status === 201, 'Teacher created 5-type polymorphic exam');

    // 4. Teacher assigns Exam to Class -> Student gets real Notification
    const rAssign = await fetch(`${API}/assignments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokT}` },
      body: JSON.stringify({
        classId,
        examId: dExam.data.exam.id,
        durationMinutes: 30,
        maxAttempts: 1,
        showAnswersAfterSubmit: true,
      }),
    });
    const dAssign = (await rAssign.json()) as { data: { assignment: { id: string } } };
    assert(rAssign.status === 201, 'Teacher assigned exam to class');
    const assignmentId = dAssign.data.assignment.id;

    const rNotif1 = await fetch(`${API}/dashboard/notifications`, {
      headers: { Authorization: `Bearer ${tokS}` },
    });
    const dNotif1 = (await rNotif1.json()) as { data: { unreadCount: number } };
    assert(dNotif1.data.unreadCount >= 1, 'Student received NEW_ASSIGNMENT notification in MongoDB');

    // 5. Student starts Attempt -> VERIFY ZERO ANSWER LEAKAGE!
    const rStart = await fetch(`${API}/attempts/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ assignmentId }),
    });
    const dStart = (await rStart.json()) as {
      data: { attempt: { id: string }; exam: { questions: Record<string, unknown>[] } };
    };
    assert(rStart.status === 200, 'Student started server-tracked attempt');
    const leaked = dStart.data.exam.questions.some(
      (q) => 'correctOptionId' in q || 'correctOptionIds' in q || 'acceptedAnswers' in q || 'explanation' in q
    );
    assert(!leaked, 'SECURITY PASS: zero answer keys or explanations leaked during active exam');
    const attemptId = dStart.data.attempt.id;

    // 6. Autosave & Submit (Q1 right, Q2 right, Q3 WRONG, Q4 right with uppercase " GOES ", Q5 essay)
    const answers = [
      { questionId: 1, selectedOptionIds: ['A'] },
      { questionId: 2, selectedOptionIds: ['B', 'A'] },
      { questionId: 3, selectedOptionIds: ['A'] }, // wrong -> goes to Mistake Notebook
      { questionId: 4, textAnswer: ' GOES ' }, // case-insensitive right
      { questionId: 5, textAnswer: 'ASEAN youth unite through cultural exchange and education.' },
    ];
    const rSave = await fetch(`${API}/attempts/${attemptId}/answers`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ answers, flaggedQuestionIds: [3] }),
    });
    assert(rSave.status === 200, 'Autosaved answers to MongoDB');

    const rSub = await fetch(`${API}/attempts/${attemptId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokS}` },
      body: JSON.stringify({ answers, flaggedQuestionIds: [3] }),
    });
    const dSub = (await rSub.json()) as {
      data: {
        attempt: {
          correctCount: number;
          wrongCount: number;
          earnedPoints: number;
          maxPoints: number;
          needsManualGrading: boolean;
          status: string;
        };
      };
    };
    assert(
      rSub.status === 200 &&
        dSub.data.attempt.correctCount === 3 &&
        dSub.data.attempt.wrongCount === 1 &&
        dSub.data.attempt.earnedPoints === 4 &&
        dSub.data.attempt.needsManualGrading === true &&
        dSub.data.attempt.status === 'SUBMITTED',
      'Server auto-graded MC + MultiSelect + TF + FillInBlank (4/10 pts) & flagged Essay for manual grading'
    );

    // 7. Teacher grades Essay (+4.5/5 pts) -> Total becomes 8.5/10!
    const rGrade = await fetch(`${API}/attempts/${attemptId}/grade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokT}` },
      body: JSON.stringify({
        questionGrades: [{ questionId: 5, earnedPoints: 4.5, teacherComment: 'Good ideas!' }],
        teacherFeedback: 'Bài làm xuất sắc!',
      }),
    });
    const dGrade = (await rGrade.json()) as {
      data: { attempt: { score10: number; status: string; needsManualGrading: boolean } };
    };
    assert(
      rGrade.status === 200 &&
        dGrade.data.attempt.score10 === 8.5 &&
        dGrade.data.attempt.status === 'GRADED' &&
        !dGrade.data.attempt.needsManualGrading,
      'Teacher manual grading updated score to 8.50/10 & status GRADED'
    );

    // 8. Teacher Gradebook & Excel CSV export
    const rRep = await fetch(`${API}/assignments/${assignmentId}/report`, {
      headers: { Authorization: `Bearer ${tokT}` },
    });
    const dRep = (await rRep.json()) as {
      data: { summary: { submittedCount: number; averageScore10: number } };
    };
    assert(
      rRep.status === 200 &&
        dRep.data.summary.submittedCount === 1 &&
        dRep.data.summary.averageScore10 === 8.5,
      'Teacher Assignment Gradebook report accurate (1 submitted, avg 8.5/10)'
    );

    const rCsv = await fetch(`${API}/assignments/${assignmentId}/export`, {
      headers: { Authorization: `Bearer ${tokT}` },
    });
    const csvText = await rCsv.text();
    assert(
      rCsv.status === 200 && csvText.includes('Test Student') && csvText.includes('8.50'),
      'Excel CSV export includes UTF-8 student row & 8.50 score'
    );

    // 9. Student Dashboard verifies real History, Mistake Notebook (Q3), and Leaderboard
    const rStuDash = await fetch(`${API}/dashboard/student`, {
      headers: { Authorization: `Bearer ${tokS}` },
    });
    const dStuDash = (await rStuDash.json()) as {
      data: {
        history: unknown[];
        mistakes: { questionId: number }[];
        leaderboard: { studentId: string }[];
      };
    };
    assert(
      rStuDash.status === 200 &&
        dStuDash.data.history.length === 1 &&
        dStuDash.data.mistakes.some((m) => m.questionId === 3) &&
        dStuDash.data.leaderboard.some((l) => l.studentId === student._id.toString()),
      'Student Dashboard returned real History, Mistake Notebook (Q3), and Leaderboard'
    );

    // 10. Teacher Dashboard verifies live stats
    const rTeaDash = await fetch(`${API}/dashboard/teacher`, {
      headers: { Authorization: `Bearer ${tokT}` },
    });
    const dTeaDash = (await rTeaDash.json()) as {
      data: { stats: { classCount: number; examCount: number; submissionCount: number } };
    };
    assert(
      rTeaDash.status === 200 &&
        dTeaDash.data.stats.classCount === 1 &&
        dTeaDash.data.stats.examCount === 1 &&
        dTeaDash.data.stats.submissionCount === 1,
      'Teacher Dashboard returned live MongoDB metrics'
    );

    console.log('\n🎉 ALL 12 FULL-STACK LMS END-TO-END TESTS PASSED!');
  } finally {
    await Promise.all([
      Attempt.deleteMany({ studentId: student._id }),
      Assignment.deleteMany({ teacherId: teacher._id }),
      MistakeNote.deleteMany({ studentId: student._id }),
      Notification.deleteMany({ userId: { $in: [teacher._id, student._id] } }),
      ClassMember.deleteMany({ studentId: student._id }),
      Classroom.deleteMany({ teacherId: teacher._id }),
      Exam.deleteMany({ teacherId: teacher._id }),
      CurriculumUnit.deleteMany({ teacherId: teacher._id }),
      User.deleteMany({ _id: { $in: [teacher._id, student._id] } }),
    ]);
    await disconnectDatabase();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
