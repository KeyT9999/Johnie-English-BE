import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { GRADE_LEVELS, getGradeMeta, type GradeLevelCode } from '../config/grades.js';
import { Classroom } from '../models/Class.js';
import { ClassMember } from '../models/ClassMember.js';
import { Exam } from '../models/Exam.js';
import { PersonalWord, type IPersonalWord } from '../models/PersonalWord.js';
import { CurriculumUnit, type ICurriculumUnit } from '../models/Unit.js';
import { User, type UserRole } from '../models/User.js';
import { VocabProgress, type IVocabProgress, type VocabMastery } from '../models/VocabProgress.js';
import {
  VocabSet,
  type CefrLevel,
  type IVocabSet,
  type IVocabWord,
  type VocabSetStatus,
} from '../models/VocabSet.js';
import { HttpError } from '../middlewares/error.middleware.js';
import {
  extractVocabFromExamTextWithAi,
  generateVocabSetWithAi,
  lookupSingleWordWithAi,
} from './aiVocab.service.js';

export type SrsRating = 'AGAIN' | 'HARD' | 'GOOD' | 'EASY';

export interface VocabProgressItemDto {
  wordId: string;
  box: number;
  mastery: VocabMastery;
  correctStreak: number;
  wrongCount: number;
  reviewCount: number;
  nextReviewAt: string;
  isDue: boolean;
}

export interface VocabSetSummaryDto {
  id: string;
  teacherId: string;
  teacherName?: string;
  gradeCode: GradeLevelCode;
  gradeLabel: string;
  unitId: string;
  unitTitle: string;
  unitNumber: number;
  title: string;
  description: string;
  status: VocabSetStatus;
  wordCount: number;
  previewTerms: string[];
  progress?: {
    masteredCount: number;
    learningCount: number;
    dueCount: number;
    percentMastered: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface VocabSetDetailDto extends VocabSetSummaryDto {
  words: IVocabWord[];
  wordProgress?: Record<string, VocabProgressItemDto>;
}

export interface PersonalWordDto {
  id: string;
  term: string;
  partOfSpeech: string;
  ipa: string;
  meaningVi: string;
  definitionEn: string;
  example: string;
  exampleVi: string;
  collocations: string[];
  wordFamily: string[];
  synonyms: string[];
  level: CefrLevel;
  sourceLabel: string;
  mastered: boolean;
  createdAt: string;
}

function assertObjectId(id: string, label = 'ID'): Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new HttpError(400, `${label} không hợp lệ.`, 'INVALID_OBJECT_ID');
  }
  return new Types.ObjectId(id);
}

function normalizeWordsInput(words: Partial<IVocabWord>[]): IVocabWord[] {
  return words
    .map((w) => ({
      id: w.id?.trim() || `w_${crypto.randomBytes(4).toString('hex')}`,
      term: (w.term ?? '').trim().slice(0, 120),
      partOfSpeech: (w.partOfSpeech ?? 'n').trim().slice(0, 30) || 'n',
      ipa: (w.ipa ?? '').trim().slice(0, 100),
      meaningVi: (w.meaningVi ?? '').trim().slice(0, 220),
      definitionEn: (w.definitionEn ?? '').trim().slice(0, 280),
      example: (w.example ?? '').trim().slice(0, 360),
      exampleVi: (w.exampleVi ?? '').trim().slice(0, 360),
      collocations: (w.collocations ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
      wordFamily: (w.wordFamily ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
      synonyms: (w.synonyms ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
      level: (['A1', 'A2', 'B1', 'B2', 'C1'].includes(w.level ?? '')
        ? w.level
        : 'B1') as CefrLevel,
    }))
    .filter((w) => w.term.length > 0 && w.meaningVi.length > 0);
}

function toSummaryDto(
  set: IVocabSet,
  unit?: ICurriculumUnit | null,
  teacherName?: string,
  progress?: VocabSetSummaryDto['progress']
): VocabSetSummaryDto {
  const meta = getGradeMeta(set.gradeCode);
  return {
    id: set._id.toString(),
    teacherId: set.teacherId.toString(),
    ...(teacherName ? { teacherName } : {}),
    gradeCode: set.gradeCode,
    gradeLabel: meta?.label ?? set.gradeCode,
    unitId: set.unitId.toString(),
    unitTitle: unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unit',
    unitNumber: unit?.unitNumber ?? 1,
    title: set.title,
    description: set.description,
    status: set.status,
    wordCount: set.words.length,
    previewTerms: set.words.slice(0, 5).map((w) => w.term),
    ...(progress ? { progress } : {}),
    createdAt: set.createdAt.toISOString(),
    updatedAt: set.updatedAt.toISOString(),
  };
}

function toProgressDto(doc: IVocabProgress): VocabProgressItemDto {
  return {
    wordId: doc.wordId,
    box: doc.box,
    mastery: doc.mastery,
    correctStreak: doc.correctStreak,
    wrongCount: doc.wrongCount,
    reviewCount: doc.reviewCount,
    nextReviewAt: doc.nextReviewAt.toISOString(),
    isDue: doc.nextReviewAt.getTime() <= Date.now(),
  };
}

function toPersonalWordDto(doc: IPersonalWord): PersonalWordDto {
  return {
    id: doc._id.toString(),
    term: doc.term,
    partOfSpeech: doc.partOfSpeech,
    ipa: doc.ipa,
    meaningVi: doc.meaningVi,
    definitionEn: doc.definitionEn,
    example: doc.example,
    exampleVi: doc.exampleVi,
    collocations: doc.collocations,
    wordFamily: doc.wordFamily,
    synonyms: doc.synonyms,
    level: doc.level,
    sourceLabel: doc.sourceLabel,
    mastered: doc.mastered,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function getVocabLibraryTree(viewer: { userId: string; role: UserRole }) {
  const userOid = assertObjectId(viewer.userId, 'Mã người dùng');

  if (viewer.role === 'TEACHER') {
    const [units, sets, exams] = await Promise.all([
      CurriculumUnit.find({ teacherId: userOid }).sort({ gradeCode: 1, unitNumber: 1 }),
      VocabSet.find({ teacherId: userOid }).sort({ createdAt: -1 }),
      Exam.find({ teacherId: userOid }).select('title unitId gradeCode questions').sort({ createdAt: -1 }),
    ]);

    const unitMap = new Map(units.map((u) => [u._id.toString(), u]));
    const countByUnit = new Map<string, number>();
    sets.forEach((s) => {
      const uid = s.unitId.toString();
      countByUnit.set(uid, (countByUnit.get(uid) ?? 0) + 1);
    });

    return {
      grades: GRADE_LEVELS,
      units: units.map((u) => ({
        id: u._id.toString(),
        gradeCode: u.gradeCode,
        gradeLabel: getGradeMeta(u.gradeCode)?.label ?? u.gradeCode,
        unitNumber: u.unitNumber,
        title: u.title,
        description: u.description,
        setCount: countByUnit.get(u._id.toString()) ?? 0,
      })),
      sets: sets.map((s) => toSummaryDto(s, unitMap.get(s.unitId.toString()))),
      availableExams: exams.map((e) => ({
        id: e._id.toString(),
        unitId: e.unitId.toString(),
        gradeCode: e.gradeCode,
        title: e.title,
        questionCount: e.questions.length,
      })),
    };
  }

  // STUDENT: strictly PUBLISHED vocab sets from teachers of classes this student has joined
  const [memberships, personalCount] = await Promise.all([
    ClassMember.find({ studentId: userOid }).select('classId'),
    PersonalWord.countDocuments({ userId: userOid }),
  ]);

  if (memberships.length === 0) {
    return {
      grades: GRADE_LEVELS,
      units: [],
      sets: [],
      studentStats: {
        totalWords: 0,
        masteredCount: 0,
        learningCount: 0,
        dueCount: 0,
        personalWordCount: personalCount,
      },
    };
  }

  const classes = await Classroom.find({
    _id: { $in: memberships.map((m) => m.classId) },
    status: 'ACTIVE',
  }).select('teacherId');

  const teacherIds = [...new Set(classes.map((c) => c.teacherId.toString()))].map(
    (id) => new Types.ObjectId(id)
  );
  if (teacherIds.length === 0) {
    return {
      grades: GRADE_LEVELS,
      units: [],
      sets: [],
      studentStats: {
        totalWords: 0,
        masteredCount: 0,
        learningCount: 0,
        dueCount: 0,
        personalWordCount: personalCount,
      },
    };
  }

  const [sets, teacherDocs] = await Promise.all([
    VocabSet.find({ status: 'PUBLISHED', teacherId: { $in: teacherIds } }).sort({ createdAt: -1 }),
    User.find({ _id: { $in: teacherIds } }).select('fullName'),
  ]);

  const teacherNameMap = new Map(teacherDocs.map((t) => [t._id.toString(), t.fullName]));
  const unitIds = [...new Set(sets.map((s) => s.unitId.toString()))].map(
    (id) => new Types.ObjectId(id)
  );
  const setIds = sets.map((s) => s._id);

  const [units, progressDocs] = await Promise.all([
    unitIds.length > 0
      ? CurriculumUnit.find({ _id: { $in: unitIds } }).sort({ gradeCode: 1, unitNumber: 1 })
      : [],
    setIds.length > 0
      ? VocabProgress.find({ studentId: userOid, vocabSetId: { $in: setIds } })
      : [],
  ]);

  const unitMap = new Map(units.map((u) => [u._id.toString(), u]));
  const progressBySet = new Map<string, IVocabProgress[]>();
  progressDocs.forEach((p) => {
    const sid = p.vocabSetId.toString();
    const list = progressBySet.get(sid) ?? [];
    list.push(p);
    progressBySet.set(sid, list);
  });

  const now = Date.now();
  let totalWords = 0;
  let totalMastered = 0;
  let totalLearning = 0;
  let totalDue = 0;

  const setDtos = sets.map((s) => {
    const sid = s._id.toString();
    const pList = progressBySet.get(sid) ?? [];
    const pMap = new Map(pList.map((p) => [p.wordId, p]));

    let masteredCount = 0;
    let learningCount = 0;
    let dueCount = 0;

    for (const w of s.words) {
      const p = pMap.get(w.id);
      if (!p) {
        dueCount++;
      } else {
        if (p.mastery === 'MASTERED') masteredCount++;
        else learningCount++;
        if (p.nextReviewAt.getTime() <= now) dueCount++;
      }
    }

    totalWords += s.words.length;
    totalMastered += masteredCount;
    totalLearning += learningCount;
    totalDue += dueCount;

    const percentMastered =
      s.words.length > 0 ? Math.round((masteredCount / s.words.length) * 100) : 0;

    return toSummaryDto(
      s,
      unitMap.get(s.unitId.toString()),
      teacherNameMap.get(s.teacherId.toString()),
      { masteredCount, learningCount, dueCount, percentMastered }
    );
  });

  const countByUnit = new Map<string, number>();
  sets.forEach((s) => {
    const uid = s.unitId.toString();
    countByUnit.set(uid, (countByUnit.get(uid) ?? 0) + 1);
  });

  return {
    grades: GRADE_LEVELS,
    units: units.map((u) => ({
      id: u._id.toString(),
      teacherName: teacherNameMap.get(u.teacherId.toString()),
      gradeCode: u.gradeCode,
      gradeLabel: getGradeMeta(u.gradeCode)?.label ?? u.gradeCode,
      unitNumber: u.unitNumber,
      title: u.title,
      description: u.description,
      setCount: countByUnit.get(u._id.toString()) ?? 0,
    })),
    sets: setDtos,
    studentStats: {
      totalWords,
      masteredCount: totalMastered,
      learningCount: totalLearning,
      dueCount: totalDue,
      personalWordCount: personalCount,
    },
  };
}

export async function getVocabSetById(
  setId: string,
  viewer: { userId: string; role: UserRole }
): Promise<VocabSetDetailDto> {
  const setOid = assertObjectId(setId, 'Mã bộ từ vựng');
  const set = await VocabSet.findById(setOid);
  if (!set) throw new HttpError(404, 'Không tìm thấy bộ từ vựng.', 'VOCAB_SET_NOT_FOUND');

  const isOwnerTeacher = viewer.role === 'TEACHER' && set.teacherId.toString() === viewer.userId;

  if (viewer.role === 'TEACHER' && !isOwnerTeacher) {
    throw new HttpError(
      403,
      'Bạn không có quyền truy cập bộ từ vựng của giáo viên khác.',
      'FORBIDDEN_RESOURCE'
    );
  }

  if (viewer.role === 'STUDENT') {
    if (set.status !== 'PUBLISHED') {
      throw new HttpError(403, 'Bộ từ vựng này đang ở chế độ bản nháp.', 'VOCAB_SET_DRAFT');
    }
    const studentOid = assertObjectId(viewer.userId, 'Mã học sinh');
    const teacherClasses = await Classroom.find({
      teacherId: set.teacherId,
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
        'Bạn cần tham gia lớp của giáo viên tạo bộ từ này để học.',
        'NOT_ENROLLED_WITH_TEACHER'
      );
    }
  }

  const [unit, teacherDoc, progressDocs] = await Promise.all([
    CurriculumUnit.findById(set.unitId),
    User.findById(set.teacherId).select('fullName'),
    VocabProgress.find({
      studentId: assertObjectId(viewer.userId),
      vocabSetId: set._id,
    }),
  ]);

  const wordProgress: Record<string, VocabProgressItemDto> = {};
  let masteredCount = 0;
  let learningCount = 0;
  let dueCount = 0;
  const now = Date.now();

  const pMap = new Map(progressDocs.map((p) => [p.wordId, p]));
  for (const w of set.words) {
    const p = pMap.get(w.id);
    if (p) {
      wordProgress[w.id] = toProgressDto(p);
      if (p.mastery === 'MASTERED') masteredCount++;
      else learningCount++;
      if (p.nextReviewAt.getTime() <= now) dueCount++;
    } else {
      dueCount++;
    }
  }

  const percentMastered =
    set.words.length > 0 ? Math.round((masteredCount / set.words.length) * 100) : 0;

  return {
    ...toSummaryDto(set, unit, teacherDoc?.fullName, {
      masteredCount,
      learningCount,
      dueCount,
      percentMastered,
    }),
    words: set.words,
    wordProgress,
  };
}

export async function createVocabSet(params: {
  teacherId: string;
  unitId: string;
  title: string;
  description?: string;
  status?: VocabSetStatus;
  words: Partial<IVocabWord>[];
}): Promise<VocabSetDetailDto> {
  const teacherOid = assertObjectId(params.teacherId, 'Mã giáo viên');
  const unitOid = assertObjectId(params.unitId, 'Mã Unit');

  const unit = await CurriculumUnit.findById(unitOid);
  if (!unit) throw new HttpError(404, 'Không tìm thấy Unit đã chọn.', 'UNIT_NOT_FOUND');
  if (unit.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không thể tạo bộ từ vào Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  const normalizedWords = normalizeWordsInput(params.words);
  if (normalizedWords.length === 0) {
    throw new HttpError(400, 'Bộ từ vựng cần có ít nhất 1 từ hợp lệ (có từ và nghĩa tiếng Việt).', 'EMPTY_VOCAB');
  }

  const created = await VocabSet.create({
    teacherId: teacherOid,
    gradeCode: unit.gradeCode,
    unitId: unit._id,
    title: params.title.trim(),
    description: (params.description ?? '').trim(),
    status: params.status ?? 'PUBLISHED',
    words: normalizedWords,
  });

  return {
    ...toSummaryDto(created, unit),
    words: created.words,
  };
}

export async function updateVocabSet(params: {
  teacherId: string;
  setId: string;
  unitId?: string;
  title?: string;
  description?: string;
  status?: VocabSetStatus;
  words?: Partial<IVocabWord>[];
}): Promise<VocabSetDetailDto> {
  const set = await VocabSet.findById(assertObjectId(params.setId, 'Mã bộ từ vựng'));
  if (!set) throw new HttpError(404, 'Không tìm thấy bộ từ vựng.', 'VOCAB_SET_NOT_FOUND');
  if (set.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền sửa bộ từ vựng của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  let unit = await CurriculumUnit.findById(set.unitId);
  if (params.unitId && params.unitId !== set.unitId.toString()) {
    const nextUnit = await CurriculumUnit.findById(assertObjectId(params.unitId, 'Mã Unit'));
    if (!nextUnit) throw new HttpError(404, 'Không tìm thấy Unit đích.', 'UNIT_NOT_FOUND');
    if (nextUnit.teacherId.toString() !== params.teacherId) {
      throw new HttpError(403, 'Không thể chuyển bộ từ sang Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
    }
    set.unitId = nextUnit._id;
    set.gradeCode = nextUnit.gradeCode;
    unit = nextUnit;
  }

  if (params.title !== undefined) set.title = params.title.trim();
  if (params.description !== undefined) set.description = params.description.trim();
  if (params.status !== undefined) set.status = params.status;
  if (params.words !== undefined) {
    const normalized = normalizeWordsInput(params.words);
    if (normalized.length === 0) {
      throw new HttpError(400, 'Bộ từ vựng cần ít nhất 1 từ hợp lệ.', 'EMPTY_VOCAB');
    }
    set.words = normalized;
  }

  await set.save();
  return {
    ...toSummaryDto(set, unit),
    words: set.words,
  };
}

export async function deleteVocabSet(params: { teacherId: string; setId: string }): Promise<void> {
  const set = await VocabSet.findById(assertObjectId(params.setId, 'Mã bộ từ vựng'));
  if (!set) throw new HttpError(404, 'Không tìm thấy bộ từ vựng.', 'VOCAB_SET_NOT_FOUND');
  if (set.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền xóa bộ từ vựng của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  await Promise.all([
    VocabProgress.deleteMany({ vocabSetId: set._id }),
    VocabSet.deleteOne({ _id: set._id }),
  ]);
}

export async function recordVocabReview(params: {
  studentId: string;
  setId: string;
  items: { wordId: string; rating: SrsRating }[];
}): Promise<{ updated: Record<string, VocabProgressItemDto>; xpEarned: number }> {
  const studentOid = assertObjectId(params.studentId, 'Mã người dùng');
  const setOid = assertObjectId(params.setId, 'Mã bộ từ vựng');

  const set = await VocabSet.findById(setOid);
  if (!set) throw new HttpError(404, 'Không tìm thấy bộ từ vựng.', 'VOCAB_SET_NOT_FOUND');

  const wordMap = new Map(set.words.map((w) => [w.id, w]));
  const updated: Record<string, VocabProgressItemDto> = {};
  let xpEarned = 0;

  for (const item of params.items) {
    const word = wordMap.get(item.wordId);
    if (!word) continue;

    let doc = await VocabProgress.findOne({
      studentId: studentOid,
      vocabSetId: setOid,
      wordId: word.id,
    });

    if (!doc) {
      doc = new VocabProgress({
        studentId: studentOid,
        vocabSetId: setOid,
        wordId: word.id,
        term: word.term,
        box: 0,
        mastery: 'LEARNING',
        correctStreak: 0,
        wrongCount: 0,
        reviewCount: 0,
      });
    }

    const now = Date.now();
    doc.reviewCount += 1;
    doc.lastReviewedAt = new Date(now);
    doc.term = word.term;

    if (item.rating === 'AGAIN') {
      doc.box = 0;
      doc.correctStreak = 0;
      doc.wrongCount += 1;
      doc.mastery = 'LEARNING';
      doc.nextReviewAt = new Date(now + 10 * 60 * 1000); // 10 minutes
      xpEarned += 2;
    } else if (item.rating === 'HARD') {
      doc.box = Math.max(1, doc.box);
      doc.correctStreak += 1;
      doc.mastery = doc.box >= 3 ? 'MASTERED' : 'LEARNING';
      doc.nextReviewAt = new Date(now + 24 * 60 * 60 * 1000); // 1 day
      xpEarned += 5;
    } else if (item.rating === 'GOOD') {
      doc.box = Math.min(4, Math.max(2, doc.box + 1));
      doc.correctStreak += 1;
      doc.mastery = doc.box >= 3 ? 'MASTERED' : 'REVIEW';
      const days = doc.box >= 3 ? 7 : 3;
      doc.nextReviewAt = new Date(now + days * 24 * 60 * 60 * 1000);
      xpEarned += 10;
    } else {
      // EASY
      doc.box = Math.min(5, Math.max(3, doc.box + 2));
      doc.correctStreak += 1;
      doc.mastery = 'MASTERED';
      const days = doc.correctStreak >= 3 ? 14 : 7;
      doc.nextReviewAt = new Date(now + days * 24 * 60 * 60 * 1000);
      xpEarned += 15;
    }

    await doc.save();
    updated[word.id] = toProgressDto(doc);
  }

  return { updated, xpEarned };
}

export async function aiGenerateVocabDraft(params: {
  teacherId: string;
  unitId: string;
  mode: 'word_list' | 'topic';
  input: string;
  count?: number;
}) {
  const unit = await CurriculumUnit.findById(assertObjectId(params.unitId, 'Mã Unit'));
  if (!unit) throw new HttpError(404, 'Không tìm thấy Unit đã chọn.', 'UNIT_NOT_FOUND');
  if (unit.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền truy cập Unit của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  const gradeLabel = getGradeMeta(unit.gradeCode)?.label ?? unit.gradeCode;
  return generateVocabSetWithAi({
    mode: params.mode,
    input: params.input,
    gradeLabel,
    unitTitle: `Unit ${unit.unitNumber}: ${unit.title}`,
    count: params.count,
  });
}

export async function aiExtractVocabFromExam(params: {
  teacherId: string;
  examId: string;
  count?: number;
}) {
  const exam = await Exam.findById(assertObjectId(params.examId, 'Mã đề thi'));
  if (!exam) throw new HttpError(404, 'Không tìm thấy đề thi.', 'EXAM_NOT_FOUND');
  if (exam.teacherId.toString() !== params.teacherId) {
    throw new HttpError(403, 'Bạn không có quyền trích từ vựng từ đề của giáo viên khác.', 'FORBIDDEN_RESOURCE');
  }

  const unit = await CurriculumUnit.findById(exam.unitId);
  const gradeLabel = getGradeMeta(exam.gradeCode)?.label ?? exam.gradeCode;

  const textParts: string[] = [];
  for (const sec of exam.sections) {
    if (sec.passage?.paragraphs?.length) {
      textParts.push(sec.passage.title || '', ...sec.passage.paragraphs);
    }
  }
  for (const q of exam.questions) {
    textParts.push(q.prompt);
    if (q.options?.length) {
      textParts.push(q.options.map((o) => o.text).join(' | '));
    }
  }

  return extractVocabFromExamTextWithAi({
    examTitle: exam.title,
    gradeLabel,
    unitTitle: unit ? `Unit ${unit.unitNumber}: ${unit.title}` : 'Unit',
    examText: textParts.filter(Boolean).join('\n'),
    count: params.count,
  });
}

// ==================== PERSONAL WORDBOOK & AI DICTIONARY LOOKUP ====================

export async function listPersonalWords(userId: string): Promise<PersonalWordDto[]> {
  const docs = await PersonalWord.find({ userId: assertObjectId(userId) }).sort({
    mastered: 1,
    createdAt: -1,
  });
  return docs.map(toPersonalWordDto);
}

export async function savePersonalWord(
  userId: string,
  payload: Partial<IVocabWord> & { sourceLabel?: string }
): Promise<PersonalWordDto> {
  const userOid = assertObjectId(userId);
  const term = (payload.term ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  const meaningVi = (payload.meaningVi ?? '').trim().slice(0, 220);
  if (!term || !meaningVi) {
    throw new HttpError(400, 'Cần có từ tiếng Anh và nghĩa tiếng Việt.', 'INVALID_WORD');
  }

  const termLower = term.toLowerCase();
  const doc = await PersonalWord.findOneAndUpdate(
    { userId: userOid, termLower },
    {
      $set: {
        term,
        termLower,
        partOfSpeech: (payload.partOfSpeech ?? 'n').trim().slice(0, 30) || 'n',
        ipa: (payload.ipa ?? '').trim().slice(0, 100),
        meaningVi,
        definitionEn: (payload.definitionEn ?? '').trim().slice(0, 280),
        example: (payload.example ?? '').trim().slice(0, 360),
        exampleVi: (payload.exampleVi ?? '').trim().slice(0, 360),
        collocations: (payload.collocations ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
        wordFamily: (payload.wordFamily ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
        synonyms: (payload.synonyms ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 6),
        level: (['A1', 'A2', 'B1', 'B2', 'C1'].includes(payload.level ?? '')
          ? payload.level
          : 'B1') as CefrLevel,
        sourceLabel: (payload.sourceLabel ?? 'Sổ từ cá nhân').trim().slice(0, 120),
      },
      $setOnInsert: { mastered: false },
    },
    { upsert: true, new: true }
  );

  return toPersonalWordDto(doc);
}

export async function togglePersonalWordMastered(
  userId: string,
  wordId: string
): Promise<PersonalWordDto> {
  const doc = await PersonalWord.findOne({
    _id: assertObjectId(wordId, 'Mã từ vựng'),
    userId: assertObjectId(userId),
  });
  if (!doc) throw new HttpError(404, 'Không tìm thấy từ trong Sổ từ cá nhân.', 'WORD_NOT_FOUND');
  doc.mastered = !doc.mastered;
  await doc.save();
  return toPersonalWordDto(doc);
}

export async function deletePersonalWord(userId: string, wordId: string): Promise<void> {
  await PersonalWord.deleteOne({
    _id: assertObjectId(wordId, 'Mã từ vựng'),
    userId: assertObjectId(userId),
  });
}

export async function aiLookupWord(term: string, context?: string) {
  const cleaned = term.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 1 || cleaned.length > 80) {
    throw new HttpError(400, 'Vui lòng nhập từ hoặc cụm từ hợp lệ (1–80 ký tự).', 'INVALID_TERM');
  }
  return lookupSingleWordWithAi(cleaned, context);
}
