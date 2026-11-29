import { env } from '../src/config/env.js';
import { parseExamTextWithAi } from '../src/services/aiExamParser.service.js';

async function checkProviders() {
  const tests = [
    { name: `DeepSeek (${env.DEEPSEEK_MODEL})`, url: `${env.DEEPSEEK_API_BASE.replace(/\/+$/, '')}/chat/completions`, key: env.DEEPSEEK_API_KEY, model: env.DEEPSEEK_MODEL },
    { name: 'DeepSeek (deepseek-chat)', url: `${env.DEEPSEEK_API_BASE.replace(/\/+$/, '')}/chat/completions`, key: env.DEEPSEEK_API_KEY, model: 'deepseek-chat' },
    { name: `SiliconFlow (${env.SILICONFLOW_MODEL})`, url: `${env.SILICONFLOW_API_BASE.replace(/\/+$/, '')}/chat/completions`, key: env.SILICONFLOW_API_KEY, model: env.SILICONFLOW_MODEL },
    { name: `Xkiro (${env.XKIRO_MODEL})`, url: `${env.XKIRO_API_BASE.replace(/\/+$/, '')}/chat/completions`, key: env.XKIRO_API_KEY, model: env.XKIRO_MODEL },
  ];

  console.log('=== 1. Checking AI Provider Connectivity ===');
  for (const t of tests) {
    if (!t.key) {
      console.log(`  [SKIP] ${t.name}: no key`);
      continue;
    }
    const start = Date.now();
    try {
      const r = await fetch(t.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.key}` },
        body: JSON.stringify({
          model: t.model,
          messages: [{ role: 'user', content: 'Reply JSON {"ok":true}' }],
          max_tokens: 25,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const txt = await r.text();
      console.log(`  [${r.ok ? 'OK' : 'FAIL'}] ${t.name} -> HTTP ${r.status} (${Date.now() - start}ms) ${r.ok ? '' : txt.slice(0, 120)}`);
    } catch (err) {
      console.log(`  [ERR] ${t.name} (${Date.now() - start}ms):`, err instanceof Error ? err.message : err);
    }
  }
}

async function testHardNonStandardExam() {
  console.log('\n=== 2. Testing AI Parser on Non-Standard Word Worksheet (No A/B/C/D, No Answer Key) ===');
  const hardDocText = `
PHIẾU BÀI TẬP TIẾNG ANH LỚP 8 - UNIT 2: LIFE IN THE COUNTRYSIDE
Thời gian: 20 phút

I. Chia dạng đúng của động từ trong ngoặc (Verb Form):
1. Look! The farmers (harvest) ________ the rice in the paddy field now.
2. People in the countryside usually live (peaceful) ________ than those in the city.
3. My brother enjoys (herd) ________ buffaloes with his friends in the summer.

II. Chọn đáp án đúng nhất:
- In Vietnam, harvest time is the ________ time of the year.
  a/ busy   b/ busier   c/ busiest   d/ more busy
- Life in the city is more ________ than life in the countryside.
  a/ convenient   b/ conveniently   c/ convenience   d/ inconvenience

III. Viết đoạn văn ngắn:
Write a short paragraph (80-100 words) about what you like most about living in the countryside.
`;

  const start = Date.now();
  const result = await parseExamTextWithAi({
    rawText: hardDocText,
    originalName: 'Phieu_Bai_Tap_Lop8_Unit2.docx',
    fileTypeLabel: 'Word (.docx)',
  });

  console.log(`  Provider used: ${result.providerLabel} (${Date.now() - start}ms)`);
  console.log(`  Title: ${result.title} | Duration: ${result.durationMinutes}m | Sections: ${result.sections.length} | Questions: ${result.questions.length}`);
  for (const q of result.questions) {
    const ans =
      q.type === 'FILL_IN_BLANK'
        ? `accepted=[${(q.acceptedAnswers ?? []).join(', ')}]`
        : q.type === 'ESSAY_WRITING'
          ? '(GV chấm tay)'
          : `correct=${q.correctOptionId}`;
    console.log(`    Q${q.id} [${q.sectionId} · ${q.type}] ${q.prompt.slice(0, 65)}... -> ${ans}`);
    console.log(`       Giải thích: ${q.explanation}`);
  }

  if (result.questions.length < 6) {
    throw new Error(`Expected 6 questions, got ${result.questions.length}`);
  }
  console.log('\nALL AI PARSER VERIFICATION CHECKS PASSED!');
}

async function main() {
  await checkProviders();
  await testHardNonStandardExam();
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
