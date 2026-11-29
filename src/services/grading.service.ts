import type { IExamQuestion, IExamSection, OptionId } from '../models/Exam.js';
import type { IQuestionGrade, IStudentAnswer } from '../models/Attempt.js';

export interface SanitizedQuestion {
  id: number;
  sectionId: string;
  type: IExamQuestion['type'];
  skill: IExamQuestion['skill'];
  tag: string;
  prompt: string;
  arrangementContext?: IExamQuestion['arrangementContext'];
  options: IExamQuestion['options'];
  points: number;
}

export interface SanitizedExamPayload {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  gradeLabel: string;
  unitTitle: string;
  sourceFile: string;
  durationMinutes: number;
  sections: IExamSection[];
  questions: SanitizedQuestion[];
}

/**
 * Strips ALL confidential answer keys and explanations before sending an active exam to a student.
 */
export function sanitizeQuestionsForStudent(questions: IExamQuestion[]): SanitizedQuestion[] {
  return questions.map((q) => ({
    id: q.id,
    sectionId: q.sectionId,
    type: q.type,
    skill: q.skill,
    tag: q.tag,
    prompt: q.prompt,
    arrangementContext: q.arrangementContext,
    options: q.options,
    points: q.points ?? 1,
  }));
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function formatCorrectAnswerLabel(q: IExamQuestion): string {
  if (q.type === 'FILL_IN_BLANK') {
    return (q.acceptedAnswers ?? []).join(' / ') || '(Đáp án mở)';
  }
  if (q.type === 'MULTIPLE_SELECT') {
    return (q.correctOptionIds ?? []).join(', ');
  }
  if (q.type === 'ESSAY_WRITING') {
    return '(Giáo viên chấm thủ công)';
  }
  const opt = q.options.find((o) => o.id === q.correctOptionId);
  return opt ? `${opt.id}. ${opt.text}` : String(q.correctOptionId ?? '');
}

export function formatStudentAnswerLabel(q: IExamQuestion, ans?: IStudentAnswer): string {
  if (!ans) return '(Chưa trả lời)';
  if (q.type === 'FILL_IN_BLANK' || q.type === 'ESSAY_WRITING') {
    return ans.textAnswer?.trim() || '(Chưa trả lời)';
  }
  if (q.type === 'MULTIPLE_SELECT') {
    const ids = ans.selectedOptionIds ?? [];
    return ids.length > 0 ? ids.join(', ') : '(Chưa trả lời)';
  }
  const id = ans.selectedOptionIds?.[0] as OptionId | undefined;
  if (!id) return '(Chưa trả lời)';
  const opt = q.options.find((o) => o.id === id);
  return opt ? `${opt.id}. ${opt.text}` : id;
}

export function gradeQuestionsOnServer(
  questions: IExamQuestion[],
  answers: IStudentAnswer[]
): {
  grading: IQuestionGrade[];
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  earnedPoints: number;
  maxPoints: number;
  score10: number;
  needsManualGrading: boolean;
} {
  const answerMap = new Map<number, IStudentAnswer>();
  answers.forEach((a) => answerMap.set(a.questionId, a));

  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;
  let earnedPoints = 0;
  let maxPoints = 0;
  let needsManualGrading = false;

  const grading: IQuestionGrade[] = questions.map((q) => {
    const pts = q.points || 1;
    maxPoints += pts;
    const ans = answerMap.get(q.id);

    if (q.type === 'ESSAY_WRITING') {
      const hasText = Boolean(ans?.textAnswer && ans.textAnswer.trim().length > 0);
      if (!hasText) unansweredCount++;
      needsManualGrading = true;
      return {
        questionId: q.id,
        isCorrect: null,
        earnedPoints: 0,
        maxPoints: pts,
        needsManualGrading: true,
        teacherComment: '',
      };
    }

    if (q.type === 'FILL_IN_BLANK') {
      const raw = ans?.textAnswer?.trim() ?? '';
      if (!raw) {
        unansweredCount++;
        return {
          questionId: q.id,
          isCorrect: false,
          earnedPoints: 0,
          maxPoints: pts,
          needsManualGrading: false,
        };
      }
      const norm = normalizeText(raw);
      const accepted = (q.acceptedAnswers ?? []).map(normalizeText);
      const ok = accepted.includes(norm);
      if (ok) {
        correctCount++;
        earnedPoints += pts;
      } else {
        wrongCount++;
      }
      return {
        questionId: q.id,
        isCorrect: ok,
        earnedPoints: ok ? pts : 0,
        maxPoints: pts,
        needsManualGrading: false,
      };
    }

    if (q.type === 'MULTIPLE_SELECT') {
      const chosen = [...new Set(ans?.selectedOptionIds ?? [])].sort();
      if (chosen.length === 0) {
        unansweredCount++;
        return {
          questionId: q.id,
          isCorrect: false,
          earnedPoints: 0,
          maxPoints: pts,
          needsManualGrading: false,
        };
      }
      const expected = [...new Set(q.correctOptionIds ?? (q.correctOptionId ? [q.correctOptionId] : []))].sort();
      const ok =
        chosen.length === expected.length && chosen.every((v, idx) => v === expected[idx]);
      if (ok) {
        correctCount++;
        earnedPoints += pts;
      } else {
        wrongCount++;
      }
      return {
        questionId: q.id,
        isCorrect: ok,
        earnedPoints: ok ? pts : 0,
        maxPoints: pts,
        needsManualGrading: false,
      };
    }

    // Standard single-choice (MULTIPLE_CHOICE, CLOZE_CHOICE, SENTENCE_ARRANGEMENT, PASSAGE_COMPLETION, READING_COMPREHENSION, TRUE_FALSE)
    const chosenId = ans?.selectedOptionIds?.[0];
    if (!chosenId) {
      unansweredCount++;
      return {
        questionId: q.id,
        isCorrect: false,
        earnedPoints: 0,
        maxPoints: pts,
        needsManualGrading: false,
      };
    }
    const ok = chosenId === q.correctOptionId;
    if (ok) {
      correctCount++;
      earnedPoints += pts;
    } else {
      wrongCount++;
    }
    return {
      questionId: q.id,
      isCorrect: ok,
      earnedPoints: ok ? pts : 0,
      maxPoints: pts,
      needsManualGrading: false,
    };
  });

  const score10 = maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 1000) / 100 : 0;

  return {
    grading,
    correctCount,
    wrongCount,
    unansweredCount,
    earnedPoints: Math.round(earnedPoints * 100) / 100,
    maxPoints: Math.round(maxPoints * 100) / 100,
    score10,
    needsManualGrading,
  };
}
