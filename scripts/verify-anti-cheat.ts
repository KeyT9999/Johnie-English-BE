import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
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

let passedCount = 0;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
  passedCount++;
  console.log(`  PASS [${passedCount}]: ${msg}`);
}

interface ApiResponse<T> {
  status: number;
  json: {
    success: boolean;
    data?: T;
    error?: { code: string; message: string };
  };
}

async function run(): Promise<void> {
  await connectDatabase();
  const app = createApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const port = (server.address() as AddressInfo).port;
  const apiBase = `http://127.0.0.1:${port}/api`;

  async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<ApiResponse<T>> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${apiBase}${path}`, { ...init, headers });
    const json = (await res.json()) as ApiResponse<T>['json'];
    return { status: res.status, json };
  }

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const createdUserIds: string[] = [];
  const createdAssignmentIds: string[] = [];
  let classId = '';
  let unitId = '';
  let examId = '';

  try {
    console.log('=== Setting up temporary test fixtures ===');
    const teacher = await User.create({
      googleId: `g-ac-teacher-${suffix}`,
      email: `ac-teacher-${suffix}@example.com`,
      fullName: 'Giáo Viên Kiểm Thử',
      role: 'TEACHER',
      status: 'ACTIVE',
    });
    createdUserIds.push(teacher._id.toString());

    const [student1, student2, student3] = await Promise.all([
      User.create({
        googleId: `g-ac-s1-${suffix}`,
        email: `ac-s1-${suffix}@example.com`,
        fullName: 'Nguyễn Minh Khôi',
        role: 'STUDENT',
        status: 'ACTIVE',
      }),
      User.create({
        googleId: `g-ac-s2-${suffix}`,
        email: `ac-s2-${suffix}@example.com`,
        fullName: 'Trần Bảo Ngọc',
        role: 'STUDENT',
        status: 'ACTIVE',
      }),
      User.create({
        googleId: `g-ac-s3-${suffix}`,
        email: `ac-s3-${suffix}@example.com`,
        fullName: 'Lê Hoàng Nam',
        role: 'STUDENT',
        status: 'ACTIVE',
      }),
    ]);
    createdUserIds.push(student1._id.toString(), student2._id.toString(), student3._id.toString());

    const teacherToken = signAccessToken(teacher);
    const s1Token = signAccessToken(student1);
    const s2Token = signAccessToken(student2);
    const s3Token = signAccessToken(student3);

    const classroom = await Classroom.create({
      teacherId: teacher._id,
      name: `Lớp Verify Anti-Cheat ${suffix}`,
      gradeLevel: 'Lớp 11',
      joinCode: `AC${String(Date.now()).slice(-6)}`,
      status: 'ACTIVE',
    });
    classId = classroom._id.toString();

    await ClassMember.insertMany([
      { classId: classroom._id, studentId: student1._id },
      { classId: classroom._id, studentId: student2._id },
      { classId: classroom._id, studentId: student3._id },
    ]);

    const unit = await CurriculumUnit.create({
      teacherId: teacher._id,
      gradeCode: 'LOP_11',
      unitNumber: 88,
      title: `Unit Anti-Cheat ${suffix}`,
    });
    unitId = unit._id.toString();

    const questions = Array.from({ length: 10 }, (_, idx) => {
      const id = idx + 1;
      return {
        id,
        sectionId: 'A',
        type: 'MULTIPLE_CHOICE' as const,
        skill: 'VOCAB_GRAMMAR' as const,
        tag: 'Grammar',
        prompt: `Question ${id}: Choose option A`,
        options: [
          { id: 'A' as const, text: `Correct ${id}` },
          { id: 'B' as const, text: `Wrong B ${id}` },
          { id: 'C' as const, text: `Wrong C ${id}` },
          { id: 'D' as const, text: `Wrong D ${id}` },
        ],
        correctOptionId: 'A' as const,
        points: 1,
        explanation: `Option A is correct for Q${id}`,
        verified: true,
      };
    });

    const exam = await Exam.create({
      teacherId: teacher._id,
      gradeCode: 'LOP_11',
      unitId: unit._id,
      code: `AC-EXAM-${suffix}`,
      title: 'Anti-Cheat E2E Test Exam',
      subtitle: '10 MCQ Questions',
      durationMinutes: 30,
      status: 'PUBLISHED',
      sections: [
        {
          id: 'A',
          code: 'A',
          shortTitle: 'Grammar',
          title: 'Multiple Choice',
          instruction: 'Choose the best answer',
          accentHex: '#2F63E0',
          accentTextHex: '#FFFFFF',
          questionIds: questions.map((q) => q.id),
        },
      ],
      questions,
    });
    examId = exam._id.toString();

    // ==================== SUITE A: 3-TIER CONFIG & PATCH & LEGACY FALLBACK ====================
    console.log('\n=== Suite A: RELAXED / MONITORED / STRICT Config Persistence ===');

    const relaxedRes = await api<{
      assignment: {
        id: string;
        antiCheatConfig: {
          mode: string;
          requireFullscreen: boolean;
          maxViolations: number;
          shuffleOptions: boolean;
          shuffleQuestions: boolean;
          blockCopyPaste: boolean;
          enableWatermark: boolean;
        };
      };
    }>('/assignments', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        classId,
        examId,
        title: 'Assignment RELAXED',
        antiCheatConfig: { mode: 'RELAXED' },
      }),
    });
    assert(relaxedRes.status === 201 && relaxedRes.json.success, 'Create RELAXED assignment succeeds (201)');
    const relaxedId = relaxedRes.json.data!.assignment.id;
    createdAssignmentIds.push(relaxedId);
    assert(
      relaxedRes.json.data!.assignment.antiCheatConfig.mode === 'RELAXED' &&
        relaxedRes.json.data!.assignment.antiCheatConfig.requireFullscreen === false &&
        relaxedRes.json.data!.assignment.antiCheatConfig.blockCopyPaste === false &&
        relaxedRes.json.data!.assignment.antiCheatConfig.enableWatermark === false,
      'RELAXED assignment disables lockdown defaults cleanly'
    );

    const monitoredRes = await api<{
      assignment: {
        id: string;
        antiCheatConfig: {
          mode: string;
          requireFullscreen: boolean;
          maxViolations: number;
          shuffleOptions: boolean;
          shuffleQuestions: boolean;
          blockCopyPaste: boolean;
          enableWatermark: boolean;
        };
      };
    }>('/assignments', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        classId,
        examId,
        title: 'Assignment MONITORED (default)',
      }),
    });
    assert(monitoredRes.status === 201 && monitoredRes.json.success, 'Create default MONITORED assignment succeeds (201)');
    const monitoredId = monitoredRes.json.data!.assignment.id;
    createdAssignmentIds.push(monitoredId);
    assert(
      monitoredRes.json.data!.assignment.antiCheatConfig.mode === 'MONITORED' &&
        monitoredRes.json.data!.assignment.antiCheatConfig.requireFullscreen === true &&
        monitoredRes.json.data!.assignment.antiCheatConfig.maxViolations === 3 &&
        monitoredRes.json.data!.assignment.antiCheatConfig.shuffleOptions === true &&
        monitoredRes.json.data!.assignment.antiCheatConfig.shuffleQuestions === false &&
        monitoredRes.json.data!.assignment.antiCheatConfig.blockCopyPaste === true &&
        monitoredRes.json.data!.assignment.antiCheatConfig.enableWatermark === true,
      'Default assignment applies exact MONITORED antiCheatConfig defaults'
    );

    const strictRes = await api<{
      assignment: {
        id: string;
        antiCheatConfig: {
          mode: string;
          requireFullscreen: boolean;
          maxViolations: number;
          shuffleOptions: boolean;
          shuffleQuestions: boolean;
          blockCopyPaste: boolean;
          enableWatermark: boolean;
        };
      };
    }>('/assignments', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        classId,
        examId,
        title: 'Assignment STRICT',
        antiCheatConfig: {
          mode: 'STRICT',
          requireFullscreen: true,
          maxViolations: 2,
          shuffleOptions: true,
          shuffleQuestions: true,
          blockCopyPaste: true,
          enableWatermark: true,
        },
      }),
    });
    assert(strictRes.status === 201 && strictRes.json.success, 'Create STRICT assignment succeeds (201)');
    const strictId = strictRes.json.data!.assignment.id;
    createdAssignmentIds.push(strictId);
    assert(
      strictRes.json.data!.assignment.antiCheatConfig.mode === 'STRICT' &&
        strictRes.json.data!.assignment.antiCheatConfig.maxViolations === 2 &&
        strictRes.json.data!.assignment.antiCheatConfig.shuffleQuestions === true,
      'STRICT assignment persists custom maxViolations=2 and shuffleQuestions=true'
    );

    // PATCH /api/assignments/:id
    const patchRes = await api<{
      assignment: {
        id: string;
        antiCheatConfig: { mode: string; maxViolations: number };
      };
    }>(`/assignments/${strictId}`, teacherToken, {
      method: 'PATCH',
      body: JSON.stringify({ antiCheatConfig: { maxViolations: 4 } }),
    });
    assert(
      patchRes.status === 200 &&
        patchRes.json.data?.assignment.antiCheatConfig.mode === 'STRICT' &&
        patchRes.json.data?.assignment.antiCheatConfig.maxViolations === 4,
      'PATCH /api/assignments/:id updates antiCheatConfig.maxViolations cleanly'
    );
    // Restore maxViolations back to 2 for Suite D
    await api(`/assignments/${strictId}`, teacherToken, {
      method: 'PATCH',
      body: JSON.stringify({ antiCheatConfig: { maxViolations: 2 } }),
    });

    // Zod validation rejects bad config
    const badConfigRes = await api('/assignments', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        classId,
        examId,
        title: 'Bad Config',
        antiCheatConfig: { mode: 'STRICT', maxViolations: 99 },
      }),
    });
    assert(badConfigRes.status === 400, 'Zod rejects antiCheatConfig.maxViolations=99 (HTTP 400)');

    // Legacy fallback: unset antiCheatConfig in DB and read back via Student GET /assignments
    await Assignment.collection.updateOne(
      { _id: (await Assignment.findById(monitoredId))!._id },
      { $unset: { antiCheatConfig: 1 } }
    );
    const studentListRes = await api<{
      assignments: { id: string; antiCheatConfig: { mode: string; maxViolations: number } }[];
    }>('/assignments', s1Token);
    const legacyMonitored = studentListRes.json.data?.assignments.find((a) => a.id === monitoredId);
    assert(
      Boolean(legacyMonitored) &&
        legacyMonitored!.antiCheatConfig.mode === 'MONITORED' &&
        legacyMonitored!.antiCheatConfig.maxViolations === 3,
      'Legacy assignment without antiCheatConfig gracefully falls back to MONITORED defaults'
    );

    // ==================== SUITE B: PRACTICE & RELAXED RESUME DEFAULTS ====================
    console.log('\n=== Suite B: Practice & RELAXED Mode Defaults & Silent Resume ===');
    const practiceStartRes = await api<{
      attempt: {
        id: string;
        sessionToken: string;
        proctoring: { violationCount: number; trustLevel: string; logs: unknown[] };
      };
      antiCheatConfig: { mode: string; requireFullscreen: boolean };
    }>('/attempts/start', s1Token, {
      method: 'POST',
      body: JSON.stringify({ examId }),
    });
    assert(
      practiceStartRes.status === 200 &&
        practiceStartRes.json.data?.antiCheatConfig.mode === 'RELAXED' &&
        practiceStartRes.json.data?.antiCheatConfig.requireFullscreen === false &&
        (practiceStartRes.json.data?.attempt.sessionToken.length ?? 0) === 32 &&
        practiceStartRes.json.data?.attempt.proctoring.trustLevel === 'HIGH',
      'Practice attempt defaults to RELAXED mode and issues 32-char sessionToken'
    );

    const practiceResumeRes = await api<{
      attempt: {
        id: string;
        sessionToken: string;
        proctoring: { violationCount: number; trustLevel: string; logs: unknown[] };
      };
    }>('/attempts/start', s1Token, {
      method: 'POST',
      body: JSON.stringify({ examId }),
    });
    assert(
      practiceResumeRes.status === 200 &&
        practiceResumeRes.json.data?.attempt.id === practiceStartRes.json.data?.attempt.id &&
        practiceResumeRes.json.data?.attempt.sessionToken !== practiceStartRes.json.data?.attempt.sessionToken &&
        practiceResumeRes.json.data?.attempt.proctoring.violationCount === 0 &&
        practiceResumeRes.json.data?.attempt.proctoring.trustLevel === 'HIGH' &&
        practiceResumeRes.json.data?.attempt.proctoring.logs.length === 0,
      'Resuming Practice (RELAXED) attempt rotates token silently with trustLevel=HIGH and 0 violations'
    );

    const relaxedStartRes = await api<{
      attempt: { id: string; sessionToken: string };
      antiCheatConfig: { mode: string };
    }>('/attempts/start', s1Token, {
      method: 'POST',
      body: JSON.stringify({ assignmentId: relaxedId }),
    });
    const relaxedResumeRes = await api<{
      attempt: {
        id: string;
        sessionToken: string;
        proctoring: { violationCount: number; trustLevel: string; logs: unknown[] };
      };
    }>('/attempts/start', s1Token, {
      method: 'POST',
      body: JSON.stringify({ assignmentId: relaxedId }),
    });
    assert(
      relaxedStartRes.status === 200 &&
        relaxedResumeRes.status === 200 &&
        relaxedResumeRes.json.data?.attempt.id === relaxedStartRes.json.data?.attempt.id &&
        relaxedResumeRes.json.data?.attempt.sessionToken !== relaxedStartRes.json.data?.attempt.sessionToken &&
        relaxedResumeRes.json.data?.attempt.proctoring.violationCount === 0 &&
        relaxedResumeRes.json.data?.attempt.proctoring.trustLevel === 'HIGH' &&
        relaxedResumeRes.json.data?.attempt.proctoring.logs.length === 0,
      'Resuming RELAXED assignment rotates token silently with trustLevel=HIGH and 0 violations'
    );

    // ==================== SUITE C: MONITORED VIOLATIONS + AWAY TIME + TRUST TRANSITIONS ====================
    console.log('\n=== Suite C: MONITORED Violations, Away Seconds & TrustLevel Transitions ===');
    const mStartRes = await api<{
      attempt: {
        id: string;
        sessionToken: string;
        proctoring: { violationCount: number; totalAwaySeconds: number; trustLevel: string };
      };
      antiCheatConfig: { mode: string; maxViolations: number };
    }>('/attempts/start', s1Token, {
      method: 'POST',
      body: JSON.stringify({ assignmentId: monitoredId, studentFullName: 'Nguyễn Minh Khôi' }),
    });
    assert(
      mStartRes.status === 200 &&
        mStartRes.json.data?.antiCheatConfig.mode === 'MONITORED' &&
        mStartRes.json.data?.attempt.proctoring.trustLevel === 'HIGH',
      'Student 1 starts MONITORED attempt with trustLevel=HIGH'
    );
    const mAttemptId = mStartRes.json.data!.attempt.id;
    const mToken = mStartRes.json.data!.attempt.sessionToken;

    // Violation 1: TAB_SWITCH (7s) -> MEDIUM
    const v1 = await api<{
      violationCount: number;
      maxViolations: number;
      totalAwaySeconds: number;
      trustLevel: string;
      autoSubmitted: boolean;
    }>(`/attempts/${mAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        type: 'TAB_SWITCH',
        durationSeconds: 7,
        questionId: 2,
        sessionToken: mToken,
      }),
    });
    assert(
      v1.status === 200 &&
        v1.json.data?.violationCount === 1 &&
        v1.json.data?.totalAwaySeconds === 7 &&
        v1.json.data?.trustLevel === 'MEDIUM' &&
        v1.json.data?.autoSubmitted === false,
      'Violation #1 transitions trustLevel HIGH -> MEDIUM and records 7s away'
    );

    // Violation 2: FULLSCREEN_EXIT (5s) -> MEDIUM
    const v2 = await api<{
      violationCount: number;
      totalAwaySeconds: number;
      trustLevel: string;
      autoSubmitted: boolean;
    }>(`/attempts/${mAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        type: 'FULLSCREEN_EXIT',
        durationSeconds: 5,
        questionId: 3,
        sessionToken: mToken,
      }),
    });
    assert(
      v2.status === 200 &&
        v2.json.data?.violationCount === 2 &&
        v2.json.data?.totalAwaySeconds === 12 &&
        v2.json.data?.trustLevel === 'MEDIUM' &&
        v2.json.data?.autoSubmitted === false,
      'Violation #2 stays MEDIUM and accumulates totalAwaySeconds=12'
    );

    // Violation 3: PASTE_ATTEMPT -> LOW (no auto-submit in MONITORED)
    const v3 = await api<{
      violationCount: number;
      totalAwaySeconds: number;
      trustLevel: string;
      autoSubmitted: boolean;
    }>(`/attempts/${mAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        type: 'PASTE_ATTEMPT',
        message: 'Cố dán đoạn văn vào câu 4',
        questionId: 4,
        sessionToken: mToken,
      }),
    });
    assert(
      v3.status === 200 &&
        v3.json.data?.violationCount === 3 &&
        v3.json.data?.trustLevel === 'LOW' &&
        v3.json.data?.autoSubmitted === false,
      'Violation #3 transitions trustLevel MEDIUM -> LOW without auto-submit in MONITORED mode'
    );

    // Violation 4: COPY_ATTEMPT -> increments violationCount
    const v4 = await api<{
      violationCount: number;
      trustLevel: string;
      autoSubmitted: boolean;
    }>(`/attempts/${mAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        type: 'COPY_ATTEMPT',
        questionId: 5,
        sessionToken: mToken,
      }),
    });
    assert(
      v4.status === 200 && v4.json.data?.violationCount === 4 && v4.json.data?.autoSubmitted === false,
      'Violation #4 (COPY_ATTEMPT) increments violationCount to 4'
    );

    // Non-owner student rejected with 403
    const forbiddenV = await api(`/attempts/${mAttemptId}/violation`, s2Token, {
      method: 'POST',
      body: JSON.stringify({ type: 'TAB_SWITCH' }),
    });
    assert(forbiddenV.status === 403, 'Non-owner student cannot report violations on another attempt (403)');

    // Backdate startedAt by 120s so normal submit does not trigger Speed Anomaly
    await Attempt.updateOne(
      { _id: mAttemptId },
      { $set: { startedAt: new Date(Date.now() - 120_000) } }
    );

    const mSubmitRes = await api<{
      attempt: {
        score10: number;
        proctoring: {
          violationCount: number;
          totalAwaySeconds: number;
          trustLevel: string;
          autoSubmittedByViolation: boolean;
          logs: { type: string }[];
        };
      };
      antiCheatConfig: { mode: string };
    }>(`/attempts/${mAttemptId}/submit`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        answers: questions.map((q) => ({ questionId: q.id, selectedOptionIds: ['A'] })),
        sessionToken: mToken,
      }),
    });
    assert(
      mSubmitRes.status === 200 &&
        mSubmitRes.json.data?.attempt.score10 === 10 &&
        mSubmitRes.json.data?.attempt.proctoring.violationCount === 4 &&
        mSubmitRes.json.data?.attempt.proctoring.totalAwaySeconds === 12 &&
        mSubmitRes.json.data?.attempt.proctoring.trustLevel === 'LOW' &&
        mSubmitRes.json.data?.attempt.proctoring.autoSubmittedByViolation === false &&
        mSubmitRes.json.data?.attempt.proctoring.logs.length === 4 &&
        mSubmitRes.json.data?.antiCheatConfig.mode === 'MONITORED',
      'Submitted MONITORED result includes complete proctoring summary and antiCheatConfig'
    );

    // Reporting violation after submission fails with 400
    const postSubmitV = await api(`/attempts/${mAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({ type: 'TAB_SWITCH', sessionToken: mToken }),
    });
    assert(postSubmitV.status === 400, 'Violation endpoint rejects already-submitted attempts (400)');

    // ==================== SUITE D: STRICT MODE AUTO-SUBMIT ====================
    console.log('\n=== Suite D: STRICT Mode Auto-Submit at maxViolations ===');
    const stStartRes = await api<{
      attempt: { id: string; sessionToken: string };
      antiCheatConfig: { mode: string; maxViolations: number };
    }>('/attempts/start', s1Token, {
      method: 'POST',
      body: JSON.stringify({ assignmentId: strictId }),
    });
    assert(
      stStartRes.status === 200 &&
        stStartRes.json.data?.antiCheatConfig.mode === 'STRICT' &&
        stStartRes.json.data?.antiCheatConfig.maxViolations === 2,
      'Student 1 starts STRICT assignment (maxViolations=2)'
    );
    const stAttemptId = stStartRes.json.data!.attempt.id;
    const stToken = stStartRes.json.data!.attempt.sessionToken;

    // Autosave 5 correct answers (expect 5.0/10 on auto-submit)
    const stSaveRes = await api('/attempts/' + stAttemptId + '/answers', s1Token, {
      method: 'PUT',
      body: JSON.stringify({
        answers: questions.slice(0, 5).map((q) => ({ questionId: q.id, selectedOptionIds: ['A'] })),
        sessionToken: stToken,
      }),
    });
    assert(stSaveRes.status === 200, 'Autosave with valid sessionToken succeeds (200)');

    // Violation #1 in STRICT mode (below max=2)
    const stV1 = await api<{
      violationCount: number;
      maxViolations: number;
      trustLevel: string;
      autoSubmitted: boolean;
      result?: unknown;
    }>(`/attempts/${stAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        type: 'WINDOW_BLUR',
        durationSeconds: 4,
        questionId: 1,
        sessionToken: stToken,
      }),
    });
    assert(
      stV1.status === 200 &&
        stV1.json.data?.violationCount === 1 &&
        stV1.json.data?.autoSubmitted === false &&
        stV1.json.data?.result === undefined,
      'STRICT violation #1 (< maxViolations) warns without auto-submitting'
    );

    // Violation #2 in STRICT mode (reaches max=2) -> IMMEDIATE SERVER AUTO-SUBMIT!
    const stV2 = await api<{
      violationCount: number;
      maxViolations: number;
      totalAwaySeconds: number;
      trustLevel: string;
      autoSubmitted: boolean;
      result?: {
        attempt: {
          status: string;
          score10: number;
          correctCount: number;
          proctoring: {
            violationCount: number;
            trustLevel: string;
            autoSubmittedByViolation: boolean;
            logs: { type: string }[];
          };
        };
      };
    }>(`/attempts/${stAttemptId}/violation`, s1Token, {
      method: 'POST',
      body: JSON.stringify({
        type: 'DEVTOOLS_SHORTCUT',
        questionId: 2,
        sessionToken: stToken,
      }),
    });
    assert(
      stV2.status === 200 &&
        stV2.json.data?.autoSubmitted === true &&
        stV2.json.data?.violationCount === 2 &&
        stV2.json.data?.totalAwaySeconds === 4 &&
        stV2.json.data?.trustLevel === 'LOW' &&
        stV2.json.data?.result?.attempt.status === 'GRADED' &&
        stV2.json.data?.result?.attempt.score10 === 5 &&
        stV2.json.data?.result?.attempt.proctoring.autoSubmittedByViolation === true &&
        stV2.json.data?.result?.attempt.proctoring.logs.length === 2,
      'STRICT violation #2 triggers immediate server grading, autoSubmitted=true, score=5/10, trustLevel=LOW'
    );

    // ==================== SUITE E: SINGLE-SESSION LOCK & 409 CONFLICT ====================
    console.log('\n=== Suite E: Single-Session Lock & 409 EXAM_SESSION_CONFLICT ===');
    const tab1Start = await api<{
      attempt: { id: string; sessionToken: string; proctoring: { trustLevel: string } };
    }>('/attempts/start', s2Token, {
      method: 'POST',
      body: JSON.stringify({ assignmentId: monitoredId, studentFullName: 'Trần Bảo Ngọc' }),
    });
    const s2AttemptId = tab1Start.json.data!.attempt.id;
    const tokenTab1 = tab1Start.json.data!.attempt.sessionToken;
    assert(Boolean(tokenTab1) && tab1Start.json.data!.attempt.proctoring.trustLevel === 'HIGH', 'Tab 1 starts attempt with fresh token1');

    // Tab 2 resumes same IN_PROGRESS attempt -> rotates token and logs MULTI_SESSION
    const tab2Start = await api<{
      attempt: {
        id: string;
        sessionToken: string;
        proctoring: { trustLevel: string; logs: { type: string; message: string }[] };
      };
    }>('/attempts/start', s2Token, {
      method: 'POST',
      body: JSON.stringify({ assignmentId: monitoredId }),
    });
    const tokenTab2 = tab2Start.json.data!.attempt.sessionToken;
    assert(
      tab2Start.status === 200 &&
        tab2Start.json.data!.attempt.id === s2AttemptId &&
        tokenTab2 !== tokenTab1 &&
        tab2Start.json.data!.attempt.proctoring.trustLevel === 'LOW' &&
        tab2Start.json.data!.attempt.proctoring.logs.some((l) => l.type === 'MULTI_SESSION'),
      'Tab 2 resume rotates sessionToken, appends MULTI_SESSION log, and sets trustLevel=LOW'
    );

    // Tab 1 autosave with stale token -> 409 EXAM_SESSION_CONFLICT
    const staleAutosave = await api(`/attempts/${s2AttemptId}/answers`, s2Token, {
      method: 'PUT',
      body: JSON.stringify({
        answers: [{ questionId: 1, selectedOptionIds: ['A'] }],
        sessionToken: tokenTab1,
      }),
    });
    assert(
      staleAutosave.status === 409 && staleAutosave.json.error?.code === 'EXAM_SESSION_CONFLICT',
      'Stale Tab 1 autosave rejected with HTTP 409 EXAM_SESSION_CONFLICT'
    );

    // Tab 1 violation with stale token -> 409 EXAM_SESSION_CONFLICT
    const staleViolation = await api(`/attempts/${s2AttemptId}/violation`, s2Token, {
      method: 'POST',
      body: JSON.stringify({ type: 'SPLIT_SCREEN', sessionToken: tokenTab1 }),
    });
    assert(
      staleViolation.status === 409 && staleViolation.json.error?.code === 'EXAM_SESSION_CONFLICT',
      'Stale Tab 1 violation rejected with HTTP 409 EXAM_SESSION_CONFLICT'
    );

    // Tab 1 submit with stale token -> 409 EXAM_SESSION_CONFLICT
    const staleSubmit = await api(`/attempts/${s2AttemptId}/submit`, s2Token, {
      method: 'POST',
      body: JSON.stringify({
        answers: [{ questionId: 1, selectedOptionIds: ['A'] }],
        sessionToken: tokenTab1,
      }),
    });
    assert(
      staleSubmit.status === 409 && staleSubmit.json.error?.code === 'EXAM_SESSION_CONFLICT',
      'Stale Tab 1 submit rejected with HTTP 409 EXAM_SESSION_CONFLICT'
    );

    // Backdate startedAt to avoid speed anomaly on Tab 2 submit
    await Attempt.updateOne(
      { _id: s2AttemptId },
      { $set: { startedAt: new Date(Date.now() - 120_000) } }
    );

    // Tab 2 autosave & submit with fresh token2 -> 200 OK
    const freshSave = await api(`/attempts/${s2AttemptId}/answers`, s2Token, {
      method: 'PUT',
      body: JSON.stringify({
        answers: [{ questionId: 1, selectedOptionIds: ['A'] }],
        sessionToken: tokenTab2,
      }),
    });
    assert(freshSave.status === 200, 'Tab 2 autosave with rotated sessionToken succeeds (200)');

    const freshSubmit = await api<{
      attempt: { proctoring: { trustLevel: string; logs: { type: string }[] } };
    }>(`/attempts/${s2AttemptId}/submit`, s2Token, {
      method: 'POST',
      body: JSON.stringify({
        answers: [{ questionId: 1, selectedOptionIds: ['A'] }],
        sessionToken: tokenTab2,
      }),
    });
    assert(
      freshSubmit.status === 200 &&
        freshSubmit.json.data?.attempt.proctoring.trustLevel === 'LOW' &&
        freshSubmit.json.data?.attempt.proctoring.logs.filter((l) => l.type === 'MULTI_SESSION').length === 1,
      'Tab 2 submit succeeds and 10s dedup prevents MULTI_SESSION log spam'
    );

    // ==================== SUITE F: SPEED ANOMALY DETECTION ====================
    console.log('\n=== Suite F: Speed Anomaly Detection on Submit ===');
    const s3Start = await api<{ attempt: { id: string; sessionToken: string } }>(
      '/attempts/start',
      s3Token,
      {
        method: 'POST',
        body: JSON.stringify({ assignmentId: monitoredId, studentFullName: 'Lê Hoàng Nam' }),
      }
    );
    const s3AttemptId = s3Start.json.data!.attempt.id;
    const s3SessionToken = s3Start.json.data!.attempt.sessionToken;

    // Immediately submit 8/10 answers (~1s elapsed < 10*1.5 = 15s)
    const speedSubmit = await api<{
      attempt: {
        timeSpentSeconds: number;
        proctoring: {
          trustLevel: string;
          violationCount: number;
          logs: { type: string; message: string }[];
        };
      };
    }>(`/attempts/${s3AttemptId}/submit`, s3Token, {
      method: 'POST',
      body: JSON.stringify({
        answers: questions.slice(0, 8).map((q) => ({ questionId: q.id, selectedOptionIds: ['A'] })),
        sessionToken: s3SessionToken,
      }),
    });
    assert(
      speedSubmit.status === 200 &&
        speedSubmit.json.data?.attempt.proctoring.trustLevel === 'LOW' &&
        speedSubmit.json.data?.attempt.proctoring.logs.some(
          (l) =>
            l.type === 'SPEED_ANOMALY' &&
            l.message.includes('Hoàn thành bài thi nhanh bất thường')
        ),
      'Instant submit of 8/10 questions flags SPEED_ANOMALY and sets trustLevel=LOW'
    );

    // ==================== SUITE G: TEACHER REPORT & CSV PROCTORING DATA ====================
    console.log('\n=== Suite G: Teacher Assignment Report & CSV Proctoring Data ===');
    const monReportRes = await api<{
      assignment: { antiCheatConfig: { mode: string } };
      summary: { totalStudents: number; submittedCount: number; flaggedCount: number };
      rows: {
        studentId: string;
        proctoring: {
          violationCount: number;
          totalAwaySeconds: number;
          trustLevel: string;
          autoSubmittedByViolation: boolean;
          logs: { type: string }[];
        } | null;
      }[];
    }>(`/assignments/${monitoredId}/report`, teacherToken);
    assert(
      monReportRes.status === 200 &&
        monReportRes.json.data?.assignment.antiCheatConfig.mode === 'MONITORED' &&
        monReportRes.json.data?.summary.totalStudents === 3 &&
        monReportRes.json.data?.summary.submittedCount === 3 &&
        monReportRes.json.data?.summary.flaggedCount === 3,
      'Teacher MONITORED report includes antiCheatConfig and summary.flaggedCount=3'
    );
    const s1Row = monReportRes.json.data!.rows.find((r) => r.studentId === student1._id.toString());
    const s3Row = monReportRes.json.data!.rows.find((r) => r.studentId === student3._id.toString());
    assert(
      s1Row?.proctoring?.violationCount === 4 &&
        s1Row?.proctoring?.totalAwaySeconds === 12 &&
        s1Row?.proctoring?.trustLevel === 'LOW',
      'Teacher report row for Student 1 exposes exact violationCount=4, totalAwaySeconds=12, trustLevel=LOW'
    );
    assert(
      s3Row?.proctoring?.trustLevel === 'LOW' &&
        Boolean(s3Row?.proctoring?.logs.some((l) => l.type === 'SPEED_ANOMALY')),
      'Teacher report row for Student 3 exposes SPEED_ANOMALY log'
    );

    const strictReportRes = await api<{
      assignment: { antiCheatConfig: { mode: string; maxViolations: number } };
      summary: { flaggedCount: number };
      rows: {
        studentId: string;
        status: string;
        proctoring: { autoSubmittedByViolation: boolean; trustLevel: string } | null;
      }[];
    }>(`/assignments/${strictId}/report`, teacherToken);
    const strictS1 = strictReportRes.json.data?.rows.find((r) => r.studentId === student1._id.toString());
    const strictS2 = strictReportRes.json.data?.rows.find((r) => r.studentId === student2._id.toString());
    assert(
      strictReportRes.status === 200 &&
        strictReportRes.json.data?.assignment.antiCheatConfig.mode === 'STRICT' &&
        strictReportRes.json.data?.summary.flaggedCount === 1 &&
        strictS1?.proctoring?.autoSubmittedByViolation === true &&
        strictS2?.status === 'NOT_STARTED' &&
        strictS2?.proctoring === null,
      'Teacher STRICT report shows autoSubmittedByViolation=true for Student 1 and proctoring=null for NOT_STARTED students'
    );

    // CSV export check
    const csvRes = await fetch(`${apiBase}/assignments/${strictId}/export`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    const csvText = await csvRes.text();
    assert(
      csvRes.status === 200 &&
        csvText.includes('Độ tin cậy') &&
        csvText.includes('Tự động thu bài') &&
        csvText.includes('Cảnh báo'),
      'CSV export includes Vietnamese proctoring trust & auto-submit columns'
    );

    console.log(`\nALL ${passedCount}/${passedCount} ANTI-CHEAT & PROCTORING BACKEND CHECKS PASSED!`);
  } finally {
    console.log('\n=== Cleaning up temporary test documents ===');
    if (createdAssignmentIds.length > 0) {
      await Attempt.deleteMany({ assignmentId: { $in: createdAssignmentIds } }).catch(() => {});
      await Assignment.deleteMany({ _id: { $in: createdAssignmentIds } }).catch(() => {});
    }
    if (examId) {
      await Attempt.deleteMany({ examId }).catch(() => {});
      await MistakeNote.deleteMany({ examId }).catch(() => {});
      await Exam.deleteOne({ _id: examId }).catch(() => {});
    }
    if (unitId) {
      await CurriculumUnit.deleteOne({ _id: unitId }).catch(() => {});
    }
    if (classId) {
      await ClassMember.deleteMany({ classId }).catch(() => {});
      await Classroom.deleteOne({ _id: classId }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await Notification.deleteMany({ userId: { $in: createdUserIds } }).catch(() => {});
      await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectDatabase().catch(() => {});
  }
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nVERIFICATION FAILED:', err);
    process.exit(1);
  });
