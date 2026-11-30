import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { Assignment } from '../src/models/Assignment.js';
import { Attempt } from '../src/models/Attempt.js';
import { Classroom } from '../src/models/Class.js';
import { ClassMember } from '../src/models/ClassMember.js';
import { Exam, type IExamQuestion, type IExamSection } from '../src/models/Exam.js';
import { PersonalWord } from '../src/models/PersonalWord.js';
import { TeacherInvite } from '../src/models/TeacherInvite.js';
import { CurriculumUnit } from '../src/models/Unit.js';
import { User } from '../src/models/User.js';
import { VocabSet, type IVocabWord } from '../src/models/VocabSet.js';
import { createAssignment } from '../src/services/assignment.service.js';
import { seedGs11Unit4ForTeacher } from '../src/services/exam.service.js';
import { gradeQuestionsOnServer } from '../src/services/grading.service.js';
import type { GradeLevelCode } from '../src/config/grades.js';

const TARGET_TEACHER_EMAIL = (process.argv[2] || 'trankimthang0207@gmail.com').trim().toLowerCase();

const DEMO_STUDENTS = [
  {
    googleId: 'seed-student-minh-anh-01',
    email: 'minhanh.student.demo@johnie.edu.vn',
    fullName: 'Nguyễn Minh Anh',
    grade: 11,
    className: '11A1',
    school: 'THPT Chuyên Johnie',
    targetBand: 'IELTS 7.0',
  },
  {
    googleId: 'seed-student-gia-bao-02',
    email: 'giabao.student.demo@johnie.edu.vn',
    fullName: 'Trần Gia Bảo',
    grade: 11,
    className: '11A1',
    school: 'THPT Chuyên Johnie',
    targetBand: 'THPT QG 9.0+',
  },
  {
    googleId: 'seed-student-thao-vy-03',
    email: 'thaovy.student.demo@johnie.edu.vn',
    fullName: 'Lê Thảo Vy',
    grade: 11,
    className: '11A1',
    school: 'THPT Chuyên Johnie',
    targetBand: 'IELTS 6.5',
  },
];

const MINI_EXAM_U5_SECTIONS: IExamSection[] = [
  {
    id: 'A',
    code: 'A',
    shortTitle: 'Vocab & Grammar',
    title: 'Section A · Vocabulary & Environment Expressions',
    instruction: 'Chọn đáp án đúng nhất A, B, C hoặc D cho mỗi câu hỏi sau.',
    accentHex: '#2F63E0',
    accentTextHex: '#FFFFFF',
    questionIds: [1, 2, 3, 4, 5, 6],
  },
  {
    id: 'B',
    code: 'B',
    shortTitle: 'Short Reading',
    title: 'Section B · Short Reading on Green Energy',
    instruction: 'Đọc đoạn văn ngắn và chọn đáp án đúng cho câu 7 đến câu 10.',
    accentHex: '#118259',
    accentTextHex: '#FFFFFF',
    passage: {
      title: 'Solar Microgrids in Southeast Asia',
      tagline: 'GREEN TRANSITION · UNIT 5 MINI CHECK',
      style: 'editorial',
      paragraphs: [
        'Switching from fossil fuels to renewable energy is one of the fastest ways to cut greenhouse gas emissions. Across Southeast Asia, rural villages are now installing small solar microgrids that store electricity in modern batteries.',
        'These systems not only reduce carbon footprints but also protect local communities from extreme heatwaves and power blackouts. When young citizens adopt sustainable habits early, cities can mitigate climate risks much more effectively.',
      ],
      source: 'Johnie English Reading Lab',
    },
    questionIds: [7, 8, 9, 10],
  },
];

const MINI_EXAM_U5_QUESTIONS: IExamQuestion[] = [
  {
    id: 1,
    sectionId: 'A',
    type: 'MULTIPLE_CHOICE',
    skill: 'VOCAB_GRAMMAR',
    tag: 'Unit 5 · Vocabulary',
    prompt: 'Factories must reduce carbon _______ to slow down global warming.',
    options: [
      { id: 'A', text: 'emissions' },
      { id: 'B', text: 'celebrations' },
      { id: 'C', text: 'ingredients' },
      { id: 'D', text: 'passengers' },
    ],
    correctOptionId: 'A',
    explanation: '"Carbon emissions" nghĩa là lượng khí thải carbon — cụm từ chuẩn của chủ đề Global Warming.',
    points: 1,
    verified: true,
  },
  {
    id: 2,
    sectionId: 'A',
    type: 'MULTIPLE_CHOICE',
    skill: 'VOCAB_GRAMMAR',
    tag: 'Unit 5 · Vocabulary',
    prompt: 'Solar and wind power are clean, _______ sources of energy.',
    options: [
      { id: 'A', text: 'disposable' },
      { id: 'B', text: 'renewable' },
      { id: 'C', text: 'fragile' },
      { id: 'D', text: 'outdated' },
    ],
    correctOptionId: 'B',
    explanation: '"Renewable energy" = năng lượng tái tạo (mặt trời, gió, thủy điện).',
    points: 1,
    verified: true,
  },
  {
    id: 3,
    sectionId: 'A',
    type: 'MULTIPLE_CHOICE',
    skill: 'VOCAB_GRAMMAR',
    tag: 'Unit 5 · Collocation',
    prompt: 'Large-scale _______ destroys wildlife habitats and increases CO₂ in the air.',
    options: [
      { id: 'A', text: 'deforestation' },
      { id: 'B', text: 'decoration' },
      { id: 'C', text: 'dedication' },
      { id: 'D', text: 'destination' },
    ],
    correctOptionId: 'A',
    explanation: '"Deforestation" = nạn phá rừng, trực tiếp phá hủy môi trường sống của động vật hoang dã.',
    points: 1,
    verified: true,
  },
  {
    id: 4,
    sectionId: 'A',
    type: 'MULTIPLE_CHOICE',
    skill: 'VOCAB_GRAMMAR',
    tag: 'Unit 5 · Grammar (Participle)',
    prompt: '_______ by rising sea levels, many coastal towns are building stronger sea walls.',
    options: [
      { id: 'A', text: 'Threatening' },
      { id: 'B', text: 'Threatened' },
      { id: 'C', text: 'To threaten' },
      { id: 'D', text: 'Threaten' },
    ],
    correctOptionId: 'B',
    explanation: 'Mệnh đề phân từ mang nghĩa bị động ("bị đe dọa bởi mực nước biển dâng") dùng Past Participle: "Threatened".',
    points: 1,
    verified: true,
  },
  {
    id: 5,
    sectionId: 'A',
    type: 'MULTIPLE_CHOICE',
    skill: 'VOCAB_GRAMMAR',
    tag: 'Unit 5 · Verb',
    prompt: 'Planting urban trees helps _______ the urban heat island effect.',
    options: [
      { id: 'A', text: 'worsen' },
      { id: 'B', text: 'ignore' },
      { id: 'C', text: 'mitigate' },
      { id: 'D', text: 'abandon' },
    ],
    correctOptionId: 'C',
    explanation: '"Mitigate" = giảm nhẹ, làm dịu tác động tiêu cực.',
    points: 1,
    verified: true,
  },
  {
    id: 6,
    sectionId: 'A',
    type: 'MULTIPLE_CHOICE',
    skill: 'VOCAB_GRAMMAR',
    tag: 'Unit 5 · Vocabulary',
    prompt: 'A severe _______ lasted six months and damaged thousands of rice fields.',
    options: [
      { id: 'A', text: 'drought' },
      { id: 'B', text: 'breeze' },
      { id: 'C', text: 'harbor' },
      { id: 'D', text: 'glacier' },
    ],
    correctOptionId: 'A',
    explanation: '"Drought" = hạn hán kéo dài, gây thiệt hại cho mùa màng.',
    points: 1,
    verified: true,
  },
  {
    id: 7,
    sectionId: 'B',
    type: 'READING_COMPREHENSION',
    skill: 'READING',
    tag: 'Main Idea',
    prompt: 'What is the main topic of the passage?',
    options: [
      { id: 'A', text: 'How solar microgrids help Southeast Asian communities tackle climate challenges' },
      { id: 'B', text: 'Why fossil fuels are cheaper for rural schools' },
      { id: 'C', text: 'The history of battery factories in Europe' },
      { id: 'D', text: 'Reasons to stop using electricity in villages' },
    ],
    correctOptionId: 'A',
    explanation: 'Đoạn văn nói về lợi ích của lưới điện mặt trời nhỏ (solar microgrids) tại Đông Nam Á trong việc giảm khí thải và chống mất điện.',
    points: 1,
    verified: true,
  },
  {
    id: 8,
    sectionId: 'B',
    type: 'READING_COMPREHENSION',
    skill: 'READING',
    tag: 'Detail',
    prompt: 'Where do rural villages store electricity from their solar microgrids?',
    options: [
      { id: 'A', text: 'In underground coal tanks' },
      { id: 'B', text: 'In modern batteries' },
      { id: 'C', text: 'In wind turbines' },
      { id: 'D', text: 'In river dams' },
    ],
    correctOptionId: 'B',
    explanation: 'Câu 2 đoạn 1 nêu rõ: "store electricity in modern batteries".',
    points: 1,
    verified: true,
  },
  {
    id: 9,
    sectionId: 'B',
    type: 'READING_COMPREHENSION',
    skill: 'READING',
    tag: 'Detail',
    prompt: 'Besides lowering carbon footprints, what benefit do solar microgrids provide?',
    options: [
      { id: 'A', text: 'Protecting communities from power blackouts during heatwaves' },
      { id: 'B', text: 'Increasing fuel exports to other continents' },
      { id: 'C', text: 'Making winter snow melt faster' },
      { id: 'D', text: 'Replacing all schools with online classes' },
    ],
    correctOptionId: 'A',
    explanation: 'Đoạn 2 nêu: "protect local communities from extreme heatwaves and power blackouts".',
    points: 1,
    verified: true,
  },
  {
    id: 10,
    sectionId: 'B',
    type: 'READING_COMPREHENSION',
    skill: 'READING',
    tag: 'Vocabulary in Context',
    prompt: 'The word "mitigate" in paragraph 2 is closest in meaning to _______.',
    options: [
      { id: 'A', text: 'multiply' },
      { id: 'B', text: 'reduce' },
      { id: 'C', text: 'celebrate' },
      { id: 'D', text: 'delay' },
    ],
    correctOptionId: 'B',
    explanation: '"Mitigate climate risks" = giảm thiểu rủi ro khí hậu, gần nghĩa nhất với "reduce".',
    points: 1,
    verified: true,
  },
];

interface SeedVocabSetSpec {
  gradeCode: GradeLevelCode;
  unitNumber: number;
  title: string;
  description: string;
  words: IVocabWord[];
}

const DEMO_VOCAB_SETS: SeedVocabSetSpec[] = [
  {
    gradeCode: 'LOP_11',
    unitNumber: 4,
    title: 'Unit 4 · ASEAN & Regional Integration (12 từ cốt lõi)',
    description: 'Bộ từ vựng trọng tâm Global Success 11 Unit 4 — dùng luyện Flashcard SRS, Bắn Thiên Thạch và Đấu Boss.',
    words: [
      {
        id: 'u4_cooperation',
        term: 'cooperation',
        partOfSpeech: 'n',
        ipa: '/kəʊˌɒp.əˈreɪ.ʃən/',
        meaningVi: 'sự hợp tác',
        definitionEn: 'Working together with others to achieve a shared goal.',
        example: 'Regional cooperation helps ASEAN nations grow faster and stay peaceful.',
        exampleVi: 'Sự hợp tác khu vực giúp các quốc gia ASEAN phát triển nhanh hơn và giữ gìn hòa bình.',
        collocations: ['close cooperation', 'international cooperation', 'economic cooperation'],
        wordFamily: ['cooperate (v)', 'cooperative (adj)'],
        synonyms: ['collaboration', 'partnership'],
        level: 'B1',
      },
      {
        id: 'u4_heritage',
        term: 'heritage',
        partOfSpeech: 'n',
        ipa: '/ˈher.ɪ.tɪdʒ/',
        meaningVi: 'di sản văn hóa',
        definitionEn: 'Traditions, monuments, and values passed down from past generations.',
        example: 'Hoi An Ancient Town is a famous cultural heritage site in Vietnam.',
        exampleVi: 'Phố cổ Hội An là một di sản văn hóa nổi tiếng tại Việt Nam.',
        collocations: ['cultural heritage', 'world heritage site', 'preserve heritage'],
        wordFamily: ['inherit (v)', 'inheritance (n)'],
        synonyms: ['legacy', 'tradition'],
        level: 'B2',
      },
      {
        id: 'u4_representative',
        term: 'representative',
        partOfSpeech: 'n',
        ipa: '/ˌrep.rɪˈzen.tə.tɪv/',
        meaningVi: 'người đại diện',
        definitionEn: 'Someone chosen to speak or act on behalf of a group or country.',
        example: 'Each student representative shared an idea for the ASEAN Youth Forum.',
        exampleVi: 'Mỗi đại diện học sinh đã chia sẻ một ý tưởng cho Diễn đàn Thanh niên ASEAN.',
        collocations: ['youth representative', 'official representative'],
        wordFamily: ['represent (v)', 'representation (n)'],
        synonyms: ['delegate', 'spokesperson'],
        level: 'B2',
      },
      {
        id: 'u4_prosperity',
        term: 'prosperity',
        partOfSpeech: 'n',
        ipa: '/prɒsˈper.ə.ti/',
        meaningVi: 'sự thịnh vượng',
        definitionEn: 'The state of being successful, especially financially and economically.',
        example: 'Open trade brings long-term prosperity to the entire region.',
        exampleVi: 'Thương mại cởi mở mang lại sự thịnh vượng lâu dài cho toàn khu vực.',
        collocations: ['shared prosperity', 'economic prosperity'],
        wordFamily: ['prosper (v)', 'prosperous (adj)'],
        synonyms: ['wealth', 'affluence'],
        level: 'B2',
      },
      {
        id: 'u4_solidarity',
        term: 'solidarity',
        partOfSpeech: 'n',
        ipa: '/ˌsɒl.ɪˈdær.ə.ti/',
        meaningVi: 'tình đoàn kết',
        definitionEn: 'Unity and mutual support among people or countries with shared interests.',
        example: 'ASEAN solidarity was clear when neighbors sent aid after the storm.',
        exampleVi: 'Tình đoàn kết ASEAN thể hiện rõ khi các nước láng giềng gửi viện trợ sau bão.',
        collocations: ['show solidarity', 'regional solidarity', 'in solidarity with'],
        wordFamily: ['solid (adj)', 'solidify (v)'],
        synonyms: ['unity', 'harmony'],
        level: 'B2',
      },
      {
        id: 'u4_initiative',
        term: 'initiative',
        partOfSpeech: 'n',
        ipa: '/ɪˈnɪʃ.ə.tɪv/',
        meaningVi: 'sáng kiến',
        definitionEn: 'A new plan or action designed to solve a problem or improve a situation.',
        example: 'Our school launched a green initiative to cut plastic waste.',
        exampleVi: 'Trường chúng tôi phát động một sáng kiến xanh để giảm rác thải nhựa.',
        collocations: ['launch an initiative', 'take the initiative', 'youth initiative'],
        wordFamily: ['initiate (v)', 'initial (adj)'],
        synonyms: ['campaign', 'proposal'],
        level: 'B2',
      },
      {
        id: 'u4_volunteer',
        term: 'volunteer',
        partOfSpeech: 'n/v',
        ipa: '/ˌvɒl.ənˈtɪər/',
        meaningVi: 'tình nguyện viên / tình nguyện',
        definitionEn: 'A person who freely offers to take part in a task without pay.',
        example: 'Many students volunteer to teach English to children in remote villages.',
        exampleVi: 'Nhiều học sinh tình nguyện dạy tiếng Anh cho trẻ em ở vùng sâu vùng xa.',
        collocations: ['volunteer work', 'community volunteer'],
        wordFamily: ['voluntary (adj)', 'volunteering (n)'],
        synonyms: ['helper', 'offer'],
        level: 'B1',
      },
      {
        id: 'u4_scholarship',
        term: 'scholarship',
        partOfSpeech: 'n',
        ipa: '/ˈskɒl.ə.ʃɪp/',
        meaningVi: 'học bổng',
        definitionEn: 'Financial aid awarded to a student to support their education.',
        example: 'She won a full ASEAN scholarship to study computer science in Singapore.',
        exampleVi: 'Cô ấy giành học bổng toàn phần ASEAN để học khoa học máy tính tại Singapore.',
        collocations: ['win a scholarship', 'full scholarship', 'apply for a scholarship'],
        wordFamily: ['scholar (n)', 'scholarly (adj)'],
        synonyms: ['grant', 'fellowship'],
        level: 'B1',
      },
      {
        id: 'u4_sustainable',
        term: 'sustainable',
        partOfSpeech: 'adj',
        ipa: '/səˈsteɪ.nə.bəl/',
        meaningVi: 'bền vững',
        definitionEn: 'Able to continue over time without harming the environment or resources.',
        example: 'Eco-tourism promotes sustainable growth for coastal communities.',
        exampleVi: 'Du lịch sinh thái thúc đẩy sự tăng trưởng bền vững cho cộng đồng ven biển.',
        collocations: ['sustainable development', 'sustainable energy'],
        wordFamily: ['sustain (v)', 'sustainability (n)'],
        synonyms: ['eco-friendly', 'viable'],
        level: 'B2',
      },
      {
        id: 'u4_diplomatic',
        term: 'diplomatic',
        partOfSpeech: 'adj',
        ipa: '/ˌdɪp.ləˈmæt.ɪk/',
        meaningVi: 'thuộc ngoại giao / khéo léo',
        definitionEn: 'Relating to managing relations between countries peacefully.',
        example: 'Vietnam maintains strong diplomatic ties with all ten ASEAN members.',
        exampleVi: 'Việt Nam duy trì quan hệ ngoại giao bền chặt với tất cả các nước ASEAN.',
        collocations: ['diplomatic relations', 'diplomatic ties', 'diplomatic mission'],
        wordFamily: ['diplomacy (n)', 'diplomat (n)'],
        synonyms: ['tactful', 'political'],
        level: 'B2',
      },
      {
        id: 'u4_integration',
        term: 'integration',
        partOfSpeech: 'n',
        ipa: '/ˌɪn.tɪˈɡreɪ.ʃən/',
        meaningVi: 'sự hội nhập',
        definitionEn: 'The process of bringing separate groups or economies closer together.',
        example: 'Economic integration creates more job opportunities for young graduates.',
        exampleVi: 'Hội nhập kinh tế tạo thêm nhiều cơ hội việc làm cho sinh viên mới ra trường.',
        collocations: ['regional integration', 'economic integration'],
        wordFamily: ['integrate (v)', 'integrated (adj)'],
        synonyms: ['unification', 'inclusion'],
        level: 'B2',
      },
      {
        id: 'u4_preservation',
        term: 'preservation',
        partOfSpeech: 'n',
        ipa: '/ˌprez.əˈveɪ.ʃən/',
        meaningVi: 'sự bảo tồn',
        definitionEn: 'The act of keeping something valuable safe from damage or loss.',
        example: 'The preservation of folk music requires support from younger generations.',
        exampleVi: 'Việc bảo tồn âm nhạc dân gian đòi hỏi sự chung tay của thế hệ trẻ.',
        collocations: ['cultural preservation', 'historic preservation'],
        wordFamily: ['preserve (v)', 'preservative (n)'],
        synonyms: ['conservation', 'protection'],
        level: 'B2',
      },
    ],
  },
  {
    gradeCode: 'LOP_11',
    unitNumber: 5,
    title: 'Unit 5 · Global Warming & Green Energy (10 từ)',
    description: 'Từ vựng môi trường, biến đổi khí hậu & năng lượng sạch cho Global Success 11 Unit 5.',
    words: [
      {
        id: 'u5_emission',
        term: 'emission',
        partOfSpeech: 'n',
        ipa: '/iˈmɪʃ.ən/',
        meaningVi: 'khí thải / sự phát thải',
        definitionEn: 'Gas, heat, or light sent out into the air.',
        example: 'Electric buses dramatically lower carbon emission levels in big cities.',
        exampleVi: 'Xe buýt điện giúp giảm mạnh lượng khí thải carbon ở các thành phố lớn.',
        collocations: ['carbon emission', 'greenhouse gas emissions', 'zero emission'],
        wordFamily: ['emit (v)'],
        synonyms: ['discharge', 'release'],
        level: 'B2',
      },
      {
        id: 'u5_renewable',
        term: 'renewable',
        partOfSpeech: 'adj',
        ipa: '/rɪˈnjuː.ə.bəl/',
        meaningVi: 'có thể tái tạo',
        definitionEn: 'Naturally replenished and never running out when used.',
        example: 'Wind and sunlight are our most abundant renewable energy sources.',
        exampleVi: 'Gió và ánh nắng mặt trời là những nguồn năng lượng tái tạo dồi dào nhất.',
        collocations: ['renewable energy', 'renewable resources'],
        wordFamily: ['renew (v)', 'renewal (n)'],
        synonyms: ['sustainable', 'clean'],
        level: 'B1',
      },
      {
        id: 'u5_deforestation',
        term: 'deforestation',
        partOfSpeech: 'n',
        ipa: '/ˌdiː.fɒr.ɪˈsteɪ.ʃən/',
        meaningVi: 'nạn phá rừng',
        definitionEn: 'The clearing or cutting down of large areas of forest.',
        example: 'Strict laws are needed to stop illegal deforestation in tropical zones.',
        exampleVi: 'Cần luật nghiêm khắc để ngăn chặn nạn phá rừng trái phép ở vùng nhiệt đới.',
        collocations: ['stop deforestation', 'rate of deforestation'],
        wordFamily: ['forest (n)', 'reforestation (n)'],
        synonyms: ['logging', 'forest clearing'],
        level: 'B2',
      },
      {
        id: 'u5_atmosphere',
        term: 'atmosphere',
        partOfSpeech: 'n',
        ipa: '/ˈæt.mə.sfɪər/',
        meaningVi: 'bầu khí quyển',
        definitionEn: 'The layer of gases surrounding the Earth or another planet.',
        example: 'Greenhouse gases trap heat inside the Earth’s atmosphere.',
        exampleVi: 'Khí nhà kính giữ nhiệt bên trong bầu khí quyển Trái Đất.',
        collocations: ['upper atmosphere', 'pollute the atmosphere'],
        wordFamily: ['atmospheric (adj)'],
        synonyms: ['air', 'sky'],
        level: 'B1',
      },
      {
        id: 'u5_consequence',
        term: 'consequence',
        partOfSpeech: 'n',
        ipa: '/ˈkɒn.sɪ.kwəns/',
        meaningVi: 'hậu quả',
        definitionEn: 'A result or effect of an action or condition.',
        example: 'Rising sea levels are a direct consequence of melting ice caps.',
        exampleVi: 'Mực nước biển dâng là hậu quả trực tiếp của băng tan ở hai cực.',
        collocations: ['serious consequence', 'face the consequences'],
        wordFamily: ['consequent (adj)', 'consequently (adv)'],
        synonyms: ['outcome', 'result'],
        level: 'B1',
      },
      {
        id: 'u5_ecosystem',
        term: 'ecosystem',
        partOfSpeech: 'n',
        ipa: '/ˈiː.kəʊˌsɪs.təm/',
        meaningVi: 'hệ sinh thái',
        definitionEn: 'All living organisms and the physical environment interacting together.',
        example: 'Coral reefs support a rich marine ecosystem.',
        exampleVi: 'Rạn san hô nuôi dưỡng một hệ sinh thái biển phong phú.',
        collocations: ['marine ecosystem', 'fragile ecosystem', 'protect the ecosystem'],
        wordFamily: ['ecology (n)', 'ecological (adj)'],
        synonyms: ['habitat', 'biome'],
        level: 'B2',
      },
      {
        id: 'u5_drought',
        term: 'drought',
        partOfSpeech: 'n',
        ipa: '/draʊt/',
        meaningVi: 'hạn hán',
        definitionEn: 'A long period with little or no rainfall.',
        example: 'Farmers stored rainwater to prepare for the dry season drought.',
        exampleVi: 'Nông dân trữ nước mưa để chuẩn bị cho đợt hạn hán mùa khô.',
        collocations: ['severe drought', 'prolonged drought'],
        wordFamily: ['dry (adj)'],
        synonyms: ['dry spell', 'water shortage'],
        level: 'B1',
      },
      {
        id: 'u5_carbon_footprint',
        term: 'carbon footprint',
        partOfSpeech: 'n',
        ipa: '/ˌkɑː.bən ˈfʊt.prɪnt/',
        meaningVi: 'dấu chân carbon',
        definitionEn: 'The total amount of greenhouse gases caused by a person or activity.',
        example: 'Cycling to school is an easy way to shrink your carbon footprint.',
        exampleVi: 'Đạp xe đến trường là cách đơn giản để thu nhỏ dấu chân carbon của bạn.',
        collocations: ['reduce carbon footprint', 'low carbon footprint'],
        wordFamily: ['carbon (n)'],
        synonyms: ['emissions impact'],
        level: 'B2',
      },
      {
        id: 'u5_mitigate',
        term: 'mitigate',
        partOfSpeech: 'v',
        ipa: '/ˈmɪt.ɪ.ɡeɪt/',
        meaningVi: 'giảm thiểu / làm dịu bớt',
        definitionEn: 'To make something harmful, unpleasant, or bad less severe.',
        example: 'Coastal mangrove forests help mitigate storm damage.',
        exampleVi: 'Rừng ngập mặn ven biển giúp giảm thiểu thiệt hại do bão.',
        collocations: ['mitigate climate change', 'mitigate risks'],
        wordFamily: ['mitigation (n)'],
        synonyms: ['alleviate', 'lessen'],
        level: 'C1',
      },
      {
        id: 'u5_biodiversity',
        term: 'biodiversity',
        partOfSpeech: 'n',
        ipa: '/ˌbaɪ.əʊ.daɪˈvɜː.sə.ti/',
        meaningVi: 'đa dạng sinh học',
        definitionEn: 'The variety of plant and animal life in a habitat or on Earth.',
        example: 'National parks play a vital role in protecting tropical biodiversity.',
        exampleVi: 'Các vườn quốc gia đóng vai trò sống còn trong bảo vệ đa dạng sinh học nhiệt đới.',
        collocations: ['rich biodiversity', 'loss of biodiversity'],
        wordFamily: ['diverse (adj)', 'diversity (n)'],
        synonyms: ['ecological variety'],
        level: 'B2',
      },
    ],
  },
  {
    gradeCode: 'IELTS_60',
    unitNumber: 1,
    title: 'Space Mission & Cosmic Exploration (12 từ chủ đề Vũ Trụ)',
    description: 'Bộ từ vựng chủ đề Phi hành gia & Không gian — cực kỳ hợp để test game Bắn Thiên Thạch và Đấu Trùm Boss!',
    words: [
      {
        id: 'sp_astronaut',
        term: 'astronaut',
        partOfSpeech: 'n',
        ipa: '/ˈæs.trə.nɔːt/',
        meaningVi: 'phi hành gia',
        definitionEn: 'A person trained to travel and work in spacecraft.',
        example: 'The astronaut floated effortlessly inside the space station.',
        exampleVi: 'Phi hành gia lơ lửng nhẹ nhàng bên trong trạm vũ trụ.',
        collocations: ['astronaut training', 'fellow astronaut'],
        wordFamily: ['astronomy (n)', 'astronomer (n)'],
        synonyms: ['cosmonaut', 'spacefarer'],
        level: 'A2',
      },
      {
        id: 'sp_orbit',
        term: 'orbit',
        partOfSpeech: 'n/v',
        ipa: '/ˈɔː.bɪt/',
        meaningVi: 'quỹ đạo / quay quanh quỹ đạo',
        definitionEn: 'The curved path of a spacecraft or planet around a star or planet.',
        example: 'The weather satellite entered a stable orbit around the Earth.',
        exampleVi: 'Vệ tinh thời tiết đã đi vào quỹ đạo ổn định quanh Trái Đất.',
        collocations: ['in orbit', 'enter orbit', 'orbital path'],
        wordFamily: ['orbital (adj)'],
        synonyms: ['trajectory', 'revolve'],
        level: 'B1',
      },
      {
        id: 'sp_gravity',
        term: 'gravity',
        partOfSpeech: 'n',
        ipa: '/ˈɡræv.ə.ti/',
        meaningVi: 'trọng lực',
        definitionEn: 'The natural force that pulls objects toward the center of a planet.',
        example: 'Without gravity, water droplets form floating spheres in space.',
        exampleVi: 'Khi không có trọng lực, giọt nước tạo thành những quả cầu lơ lửng ngoài không gian.',
        collocations: ['zero gravity', 'pull of gravity'],
        wordFamily: ['gravitational (adj)'],
        synonyms: ['gravitational pull'],
        level: 'B1',
      },
      {
        id: 'sp_meteor',
        term: 'meteor',
        partOfSpeech: 'n',
        ipa: '/ˈmiː.ti.ɔːr/',
        meaningVi: 'thiên thạch / sao băng',
        definitionEn: 'A piece of rock from space that burns brightly as it enters the atmosphere.',
        example: 'We watched a glowing meteor streak across the midnight sky.',
        exampleVi: 'Chúng tôi ngắm một ngôi sao băng rực sáng xẹt ngang bầu trời nửa đêm.',
        collocations: ['meteor shower', 'burning meteor'],
        wordFamily: ['meteorite (n)'],
        synonyms: ['shooting star', 'asteroid'],
        level: 'B1',
      },
      {
        id: 'sp_constellation',
        term: 'constellation',
        partOfSpeech: 'n',
        ipa: '/ˌkɒn.stəˈleɪ.ʃən/',
        meaningVi: 'chòm sao',
        definitionEn: 'A recognizable group of stars forming a pattern in the night sky.',
        example: 'Ancient sailors navigated oceans using each bright constellation.',
        exampleVi: 'Các thủy thủ cổ đại định hướng đại dương nhờ từng chòm sao sáng.',
        collocations: ['star constellation', 'Orion constellation'],
        wordFamily: ['stellar (adj)'],
        synonyms: ['star cluster', 'asterism'],
        level: 'B2',
      },
      {
        id: 'sp_satellite',
        term: 'satellite',
        partOfSpeech: 'n',
        ipa: '/ˈsæt.əl.aɪt/',
        meaningVi: 'vệ tinh',
        definitionEn: 'An object or spacecraft placed in orbit to collect data or relay signals.',
        example: 'GPS navigation relies on signals from a network of satellites.',
        exampleVi: 'Định vị GPS dựa vào tín hiệu từ một mạng lưới các vệ tinh.',
        collocations: ['communications satellite', 'satellite imagery'],
        wordFamily: ['satellite (adj)'],
        synonyms: ['orbiter', 'probe'],
        level: 'B1',
      },
      {
        id: 'sp_launch',
        term: 'launch',
        partOfSpeech: 'v/n',
        ipa: '/lɔːntʃ/',
        meaningVi: 'phóng tên lửa / khởi động',
        definitionEn: 'To send a rocket or spacecraft off into space.',
        example: 'Engineers counted down ten seconds before the rocket launch.',
        exampleVi: 'Các kỹ sư đếm ngược mười giây trước khi phóng tên lửa.',
        collocations: ['rocket launch', 'launch pad', 'launch a mission'],
        wordFamily: ['launcher (n)'],
        synonyms: ['blast off', 'liftoff'],
        level: 'B1',
      },
      {
        id: 'sp_telescope',
        term: 'telescope',
        partOfSpeech: 'n',
        ipa: '/ˈtel.ɪ.skəʊp/',
        meaningVi: 'kính thiên văn',
        definitionEn: 'An optical instrument used to observe distant stars and planets.',
        example: 'The space telescope captured sharp photos of distant galaxies.',
        exampleVi: 'Kính thiên văn không gian đã chụp được những bức ảnh sắc nét về các thiên hà xa xôi.',
        collocations: ['space telescope', 'look through a telescope'],
        wordFamily: ['telescopic (adj)'],
        synonyms: ['observatory lens'],
        level: 'A2',
      },
      {
        id: 'sp_galaxy',
        term: 'galaxy',
        partOfSpeech: 'n',
        ipa: '/ˈɡæl.ək.si/',
        meaningVi: 'thiên hà',
        definitionEn: 'A massive system of billions of stars, dust, and gas held by gravity.',
        example: 'Our solar system belongs to the Milky Way galaxy.',
        exampleVi: 'Hệ Mặt Trời của chúng ta thuộc thiên hà Ngân Hà.',
        collocations: ['spiral galaxy', 'distant galaxy'],
        wordFamily: ['galactic (adj)'],
        synonyms: ['star system', 'cosmos'],
        level: 'B1',
      },
      {
        id: 'sp_expedition',
        term: 'expedition',
        partOfSpeech: 'n',
        ipa: '/ˌek.spəˈdɪʃ.ən/',
        meaningVi: 'chuyến thám hiểm',
        definitionEn: 'An organized journey with a scientific or exploratory purpose.',
        example: 'The lunar expedition tested solar rovers across dusty craters.',
        exampleVi: 'Chuyến thám hiểm Mặt Trăng đã thử nghiệm xe tự hành năng lượng mặt trời qua các hố bụi.',
        collocations: ['scientific expedition', 'space expedition'],
        wordFamily: ['expeditionary (adj)'],
        synonyms: ['mission', 'voyage'],
        level: 'B2',
      },
      {
        id: 'sp_lunar',
        term: 'lunar',
        partOfSpeech: 'adj',
        ipa: '/ˈluː.nər/',
        meaningVi: 'thuộc về Mặt Trăng',
        definitionEn: 'Relating to or determined by the Moon.',
        example: 'Astronauts collected lunar rock samples for laboratory analysis.',
        exampleVi: 'Các phi hành gia đã thu thập mẫu đá Mặt Trăng để phân tích trong phòng thí nghiệm.',
        collocations: ['lunar surface', 'lunar module', 'lunar eclipse'],
        wordFamily: ['moon (n)'],
        synonyms: ['moon-related'],
        level: 'B2',
      },
      {
        id: 'sp_module',
        term: 'module',
        partOfSpeech: 'n',
        ipa: '/ˈmɒd.juːl/',
        meaningVi: 'khoang tàu / mô-đun',
        definitionEn: 'A self-contained unit or compartment of a spacecraft.',
        example: 'The crew docked their supply module safely at dawn.',
        exampleVi: 'Phi hành đoàn đã ghép nối khoang tiếp tế an toàn vào lúc bình minh.',
        collocations: ['command module', 'docking module'],
        wordFamily: ['modular (adj)'],
        synonyms: ['compartment', 'capsule'],
        level: 'B2',
      },
    ],
  },
  {
    gradeCode: 'LOP_12',
    unitNumber: 1,
    title: 'Unit 1 · Inspiring Life Stories (10 từ B1–B2)',
    description: 'Bộ từ vựng Global Success 12 Unit 1 về nghị lực, khát vọng và những nhân vật truyền cảm hứng.',
    words: [
      {
        id: 'u12_ambitious',
        term: 'ambitious',
        partOfSpeech: 'adj',
        ipa: '/æmˈbɪʃ.əs/',
        meaningVi: 'giàu tham vọng / đầy khát vọng',
        definitionEn: 'Having a strong desire and determination to achieve big goals.',
        example: 'She was an ambitious young scientist determined to cure rare diseases.',
        exampleVi: 'Cô là một nhà khoa học trẻ đầy khát vọng quyết tâm chữa trị các bệnh hiếm gặp.',
        collocations: ['ambitious goal', 'ambitious project'],
        wordFamily: ['ambition (n)', 'ambitiously (adv)'],
        synonyms: ['driven', 'determined'],
        level: 'B1',
      },
      {
        id: 'u12_perseverance',
        term: 'perseverance',
        partOfSpeech: 'n',
        ipa: '/ˌpɜː.sɪˈvɪə.rəns/',
        meaningVi: 'sự kiên trì bền bỉ',
        definitionEn: 'Continued effort to do or achieve something despite difficulties.',
        example: 'Through years of perseverance, he finally passed the medical exam.',
        exampleVi: 'Nhờ nhiều năm kiên trì bền bỉ, cuối cùng anh ấy đã đỗ kỳ thi y khoa.',
        collocations: ['show perseverance', 'sheer perseverance'],
        wordFamily: ['persevere (v)'],
        synonyms: ['persistence', 'grit'],
        level: 'B2',
      },
      {
        id: 'u12_breakthrough',
        term: 'breakthrough',
        partOfSpeech: 'n',
        ipa: '/ˈbreɪk.θruː/',
        meaningVi: 'bước đột phá',
        definitionEn: 'A sudden, important discovery or achievement after hard work.',
        example: 'The team announced a major medical breakthrough in vaccine design.',
        exampleVi: 'Nhóm nghiên cứu công bố một bước đột phá y học lớn trong thiết kế vắc-xin.',
        collocations: ['major breakthrough', 'scientific breakthrough'],
        wordFamily: ['break through (phr v)'],
        synonyms: ['milestone', 'advance'],
        level: 'B2',
      },
      {
        id: 'u12_admire',
        term: 'admire',
        partOfSpeech: 'v',
        ipa: '/ədˈmaɪər/',
        meaningVi: 'ngưỡng mộ',
        definitionEn: 'To respect and approve of someone for their qualities or achievements.',
        example: 'Students deeply admire teachers who inspire curiosity every day.',
        exampleVi: 'Học sinh vô cùng ngưỡng mộ những thầy cô truyền cảm hứng tò mò mỗi ngày.',
        collocations: ['deeply admire', 'admire courage'],
        wordFamily: ['admiration (n)', 'admirable (adj)'],
        synonyms: ['respect', 'look up to'],
        level: 'B1',
      },
      {
        id: 'u12_dedication',
        term: 'dedication',
        partOfSpeech: 'n',
        ipa: '/ˌded.ɪˈkeɪ.ʃən/',
        meaningVi: 'sự cống hiến / tận tâm',
        definitionEn: 'Hard work and loyal commitment to a task or purpose.',
        example: 'Her dedication to community libraries changed thousands of young lives.',
        exampleVi: 'Sự tận tâm của bà với các thư viện cộng đồng đã thay đổi hàng nghìn cuộc đời trẻ.',
        collocations: ['lifelong dedication', 'dedication to work'],
        wordFamily: ['dedicate (v)', 'dedicated (adj)'],
        synonyms: ['devotion', 'commitment'],
        level: 'B2',
      },
      {
        id: 'u12_resilient',
        term: 'resilient',
        partOfSpeech: 'adj',
        ipa: '/rɪˈzɪl.jənt/',
        meaningVi: 'kiên cường / mau phục hồi',
        definitionEn: 'Able to recover quickly from setbacks or difficult challenges.',
        example: 'Resilient learners treat every mistake as a helpful clue.',
        exampleVi: 'Những người học kiên cường coi mỗi lỗi sai là một gợi ý hữu ích.',
        collocations: ['resilient spirit', 'stay resilient'],
        wordFamily: ['resilience (n)'],
        synonyms: ['tough', 'adaptable'],
        level: 'B2',
      },
      {
        id: 'u12_legacy',
        term: 'legacy',
        partOfSpeech: 'n',
        ipa: '/ˈleɡ.ə.si/',
        meaningVi: 'di sản để lại',
        definitionEn: 'Something lasting and valuable handed down by someone from the past.',
        example: 'The inventor left behind a lasting legacy of clean technology.',
        exampleVi: 'Nhà phát minh đã để lại một di sản lâu dài về công nghệ sạch.',
        collocations: ['lasting legacy', 'leave a legacy'],
        wordFamily: ['legacy (n)'],
        synonyms: ['heritage', 'imprint'],
        level: 'B2',
      },
      {
        id: 'u12_accomplish',
        term: 'accomplish',
        partOfSpeech: 'v',
        ipa: '/əˈkʌm.plɪʃ/',
        meaningVi: 'hoàn thành / đạt được',
        definitionEn: 'To succeed in completing something worthwhile.',
        example: 'With steady daily practice, you can accomplish fluent English.',
        exampleVi: 'Với việc luyện tập đều đặn mỗi ngày, bạn có thể đạt được tiếng Anh lưu loát.',
        collocations: ['accomplish a mission', 'accomplish goals'],
        wordFamily: ['accomplishment (n)', 'accomplished (adj)'],
        synonyms: ['achieve', 'fulfill'],
        level: 'B2',
      },
      {
        id: 'u12_humble',
        term: 'humble',
        partOfSpeech: 'adj',
        ipa: '/ˈhʌm.bəl/',
        meaningVi: 'khiêm tốn',
        definitionEn: 'Modest and not proud or arrogant despite great success.',
        example: 'Even after winning gold medals, the athlete remained warm and humble.',
        exampleVi: 'Ngay cả sau khi giành huy chương vàng, vận động viên vẫn ấm áp và khiêm tốn.',
        collocations: ['humble beginnings', 'stay humble'],
        wordFamily: ['humility (n)', 'humbly (adv)'],
        synonyms: ['modest', 'down-to-earth'],
        level: 'B2',
      },
      {
        id: 'u12_pioneer',
        term: 'pioneer',
        partOfSpeech: 'n',
        ipa: '/ˌpaɪəˈnɪər/',
        meaningVi: 'người tiên phong',
        definitionEn: 'One of the first people to explore or develop a new field.',
        example: 'Marie Curie was a fearless pioneer in physics and chemistry.',
        exampleVi: 'Marie Curie là một người tiên phong quả cảm trong vật lý và hóa học.',
        collocations: ['early pioneer', 'pioneer in technology'],
        wordFamily: ['pioneering (adj)'],
        synonyms: ['trailblazer', 'innovator'],
        level: 'B2',
      },
    ],
  },
];

const DEMO_PERSONAL_WORDS = [
  {
    term: 'curiosity',
    partOfSpeech: 'n',
    ipa: '/ˌkjʊə.riˈɒs.ə.ti/',
    meaningVi: 'sự tò mò ham học hỏi',
    definitionEn: 'A strong desire to know or learn something new.',
    example: 'Curiosity drives scientists to explore distant planets.',
    exampleVi: 'Sự tò mò thúc đẩy các nhà khoa học khám phá những hành tinh xa xôi.',
    collocations: ['natural curiosity', 'spark curiosity'],
    wordFamily: ['curious (adj)'],
    synonyms: ['inquisitiveness', 'wonder'],
    level: 'B1' as const,
  },
  {
    term: 'momentum',
    partOfSpeech: 'n',
    ipa: '/məˈmen.təm/',
    meaningVi: 'đà tiến triển / động lực',
    definitionEn: 'The strength or speed gained as a process keeps moving forward.',
    example: 'Daily 10-minute drills build unstoppable learning momentum.',
    exampleVi: 'Luyện tập 10 phút mỗi ngày tạo ra đà học tập không thể ngăn cản.',
    collocations: ['gain momentum', 'keep momentum'],
    wordFamily: ['momentous (adj)'],
    synonyms: ['drive', 'impetus'],
    level: 'B2' as const,
  },
  {
    term: 'catalyst',
    partOfSpeech: 'n',
    ipa: '/ˈkæt.əl.ɪst/',
    meaningVi: 'chất xúc tác / động lực thúc đẩy',
    definitionEn: 'A person or event that quickly sparks significant change.',
    example: 'Interactive games became a catalyst for faster vocabulary recall.',
    exampleVi: 'Các trò chơi tương tác trở thành chất xúc tác giúp nhớ từ vựng nhanh hơn.',
    collocations: ['act as a catalyst', 'catalyst for change'],
    wordFamily: ['catalyze (v)'],
    synonyms: ['spark', 'trigger'],
    level: 'C1' as const,
  },
  {
    term: 'eloquent',
    partOfSpeech: 'adj',
    ipa: '/ˈel.ə.kwənt/',
    meaningVi: 'hùng biện / diễn đạt trôi chảy',
    definitionEn: 'Fluent, expressive, and persuasive in speaking or writing.',
    example: 'She delivered an eloquent speech at the student leadership summit.',
    exampleVi: 'Cô ấy có một bài phát biểu hùng hồn tại hội nghị lãnh đạo học sinh.',
    collocations: ['eloquent speaker', 'eloquent speech'],
    wordFamily: ['eloquence (n)', 'eloquently (adv)'],
    synonyms: ['articulate', 'expressive'],
    level: 'C1' as const,
  },
  {
    term: 'versatile',
    partOfSpeech: 'adj',
    ipa: '/ˈvɜː.sə.taɪl/',
    meaningVi: 'đa năng / linh hoạt',
    definitionEn: 'Able to adapt or be used effectively for many different tasks.',
    example: 'Flashcards are a versatile tool for mastering both spelling and IPA.',
    exampleVi: 'Thẻ ghi nhớ là công cụ đa năng để làm chủ cả chính tả lẫn phiên âm IPA.',
    collocations: ['versatile skill', 'versatile tool'],
    wordFamily: ['versatility (n)'],
    synonyms: ['flexible', 'adaptable'],
    level: 'B2' as const,
  },
  {
    term: 'milestone',
    partOfSpeech: 'n',
    ipa: '/ˈmaɪl.stəʊn/',
    meaningVi: 'cột mốc quan trọng',
    definitionEn: 'A significant stage or turning point in development.',
    example: 'Mastering 500 academic words is an exciting milestone for Grade 11.',
    exampleVi: 'Thành thạo 500 từ học thuật là một cột mốc đáng nhớ cho học sinh lớp 11.',
    collocations: ['reach a milestone', 'major milestone'],
    wordFamily: ['milestone (n)'],
    synonyms: ['landmark', 'turning point'],
    level: 'B2' as const,
  },
];

async function main() {
  await connectDatabase();

  // 1. Ensure Teacher account + TeacherInvite whitelist
  let teacher = await User.findOne({ email: TARGET_TEACHER_EMAIL });
  let teacherCreated = false;
  if (!teacher) {
    teacher = await User.create({
      googleId: `seed-teacher-${TARGET_TEACHER_EMAIL}`,
      email: TARGET_TEACHER_EMAIL,
      fullName: 'Thầy Trần Kim Thắng',
      isCustomName: false,
      avatar: null,
      role: 'TEACHER',
      status: 'ACTIVE',
      profile: {
        school: 'Johnie English Academy',
        bio: 'Giáo viên Tiếng Anh THPT & IELTS',
      },
      lastLoginAt: new Date(),
    });
    teacherCreated = true;
  } else if (teacher.role !== 'TEACHER') {
    teacher.role = 'TEACHER';
    await teacher.save();
  }

  await TeacherInvite.updateOne(
    { email: TARGET_TEACHER_EMAIL },
    { $setOnInsert: { email: TARGET_TEACHER_EMAIL, addedBy: teacher._id } },
    { upsert: true }
  );

  // 2. Ensure 2 Classrooms with clean memorable Join Codes
  const classSpecs = [
    {
      joinCode: 'JE11A1',
      name: 'Lớp 11A1 — Global Success (Demo)',
      description: 'Lớp mẫu ôn thi Global Success 11, bài tập Unit 4–5 và đấu trường từ vựng.',
      gradeLabel: 'Lớp 11',
    },
    {
      joinCode: 'JEIELTS',
      name: 'Lớp IELTS Foundation 6.5+ (Demo)',
      description: 'Lớp mẫu luyện từ vựng học thuật, chủ đề Space & Technology.',
      gradeLabel: 'IELTS 6.0+',
    },
  ];

  const classes = [];
  for (const spec of classSpecs) {
    let cls = await Classroom.findOne({ teacherId: teacher._id, joinCode: spec.joinCode });
    if (!cls) {
      // Check if joinCode is taken by another teacher; if so append random suffix
      const conflict = await Classroom.findOne({ joinCode: spec.joinCode });
      const code = conflict ? `${spec.joinCode}${Math.floor(10 + Math.random() * 89)}` : spec.joinCode;
      cls = await Classroom.create({
        teacherId: teacher._id,
        name: spec.name,
        description: spec.description,
        gradeLabel: spec.gradeLabel,
        joinCode: code,
        status: 'ACTIVE',
      });
    }
    classes.push(cls);
  }
  const [class11A1, classIelts] = classes;

  // 3. Ensure 3 Demo Students enrolled in class11A1 (and 2 in classIelts)
  const students = [];
  for (const st of DEMO_STUDENTS) {
    let user = await User.findOne({ email: st.email });
    if (!user) {
      user = await User.create({
        googleId: st.googleId,
        email: st.email,
        fullName: st.fullName,
        isCustomName: true,
        role: 'STUDENT',
        status: 'ACTIVE',
        profile: {
          grade: st.grade,
          className: st.className,
          school: st.school,
          targetBand: st.targetBand,
        },
        lastLoginAt: new Date(),
      });
    }
    students.push(user);

    await ClassMember.updateOne(
      { classId: class11A1._id, studentId: user._id },
      { $setOnInsert: { classId: class11A1._id, studentId: user._id, joinedAt: new Date() } },
      { upsert: true }
    );
  }
  for (const st of students.slice(0, 2)) {
    await ClassMember.updateOne(
      { classId: classIelts._id, studentId: st._id },
      { $setOnInsert: { classId: classIelts._id, studentId: st._id, joinedAt: new Date() } },
      { upsert: true }
    );
  }

  // 4. Ensure 4 Curriculum Units
  const unitSpecs: {
    gradeCode: GradeLevelCode;
    unitNumber: number;
    title: string;
    description: string;
  }[] = [
    {
      gradeCode: 'LOP_11',
      unitNumber: 4,
      title: 'ASEAN and Vietnam',
      description: 'Global Success 11 · Hội nhập khu vực & văn hóa ASEAN',
    },
    {
      gradeCode: 'LOP_11',
      unitNumber: 5,
      title: 'Global Warming',
      description: 'Global Success 11 · Biến đổi khí hậu & năng lượng tái tạo',
    },
    {
      gradeCode: 'IELTS_60',
      unitNumber: 1,
      title: 'Space Exploration & Technology',
      description: 'IELTS 6.0+ · Chủ đề Vũ trụ, Phi hành gia & Khoa học hiện đại',
    },
    {
      gradeCode: 'LOP_12',
      unitNumber: 1,
      title: 'Life Stories We Admire',
      description: 'Global Success 12 · Những câu chuyện truyền cảm hứng',
    },
  ];

  const unitMap = new Map<string, typeof CurriculumUnit.prototype>();
  for (const u of unitSpecs) {
    let unit = await CurriculumUnit.findOne({
      teacherId: teacher._id,
      gradeCode: u.gradeCode,
      unitNumber: u.unitNumber,
    });
    if (!unit) {
      unit = await CurriculumUnit.create({
        teacherId: teacher._id,
        ...u,
      });
    }
    unitMap.set(`${u.gradeCode}#${u.unitNumber}`, unit);
  }

  // 5. Seed Exam 1 (Full 40q GS11 Unit 4) + Exam 2 (10q Quick Mini Check Unit 5)
  const gs11Seed = await seedGs11Unit4ForTeacher(teacher._id.toString());
  // Ensure clean UTF-8 title/subtitle on Exam 1
  await Exam.updateOne(
    { _id: gs11Seed.exam.id },
    {
      $set: {
        title: 'Global Success 11 · Unit 4: ASEAN and Vietnam (40 câu)',
        subtitle: 'Đề luyện tập nâng cao số 02 (Form Minh họa THPT 2025)',
      },
    }
  );

  const unit5 = unitMap.get('LOP_11#5')!;
  let examU5 = await Exam.findOne({
    teacherId: teacher._id,
    code: 'ENG11-U5-MINI10',
  });
  if (!examU5) {
    examU5 = await Exam.create({
      teacherId: teacher._id,
      gradeCode: 'LOP_11',
      unitId: unit5._id,
      code: 'ENG11-U5-MINI10',
      title: 'Global Success 11 · Unit 5: Mini Check (10 câu nhanh)',
      subtitle: 'Bài kiểm tra nhanh 15 phút về Global Warming & Green Energy',
      sourceFile: 'Demo Seed · Unit 5 Mini Check',
      sourcePages: 2,
      durationMinutes: 15,
      status: 'PUBLISHED',
      sections: MINI_EXAM_U5_SECTIONS,
      questions: MINI_EXAM_U5_QUESTIONS,
    });
  }

  // 6. Seed 2 Active Assignments for Lớp 11A1 (if not already assigned)
  const dueDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  let assignU5 = await Assignment.findOne({
    teacherId: teacher._id,
    classId: class11A1._id,
    examId: examU5._id,
  });
  if (!assignU5) {
    const created = await createAssignment({
      teacherId: teacher._id.toString(),
      classId: class11A1._id.toString(),
      examId: examU5._id.toString(),
      title: 'Bài kiểm tra nhanh Unit 5: Global Warming (10 câu)',
      instructions: 'Làm nhanh trong 15 phút, xem giải thích chi tiết ngay sau khi nộp bài.',
      durationMinutes: 15,
      dueAt: dueDate,
      maxAttempts: 5,
      showAnswersAfterSubmit: true,
    });
    assignU5 = await Assignment.findById(created.id);
  }

  let assignU4 = await Assignment.findOne({
    teacherId: teacher._id,
    classId: class11A1._id,
    examId: gs11Seed.exam.id,
  });
  if (!assignU4) {
    const created = await createAssignment({
      teacherId: teacher._id.toString(),
      classId: class11A1._id.toString(),
      examId: gs11Seed.exam.id,
      title: 'Đề chuẩn THPT 2025 · Unit 4: ASEAN and Vietnam (40 câu)',
      instructions: 'Hoàn thành trọn bộ 40 câu trong 50 phút.',
      durationMinutes: 50,
      dueAt: dueDate,
      maxAttempts: 3,
      showAnswersAfterSubmit: true,
    });
    assignU4 = await Assignment.findById(created.id);
  }

  // 7. Seed 2 Realistic Graded Attempts from Demo Students on Mini Check U5 so Teacher Analytics looks alive
  if (assignU5) {
    const studentAnswerPresets = [
      {
        student: students[0], // 9/10
        wrongIds: new Set([5]),
        spentSec: 412,
      },
      {
        student: students[1], // 7/10
        wrongIds: new Set([4, 5, 10]),
        spentSec: 538,
      },
    ];

    for (const preset of studentAnswerPresets) {
      const existingAttempt = await Attempt.findOne({
        assignmentId: assignU5._id,
        studentId: preset.student._id,
      });
      if (existingAttempt) continue;

      const answers = MINI_EXAM_U5_QUESTIONS.map((q) => {
        const wrongOpt = q.options.find((o) => o.id !== q.correctOptionId)?.id ?? 'D';
        return {
          questionId: q.id,
          selectedOptionIds: [preset.wrongIds.has(q.id) ? wrongOpt : (q.correctOptionId ?? 'A')],
        };
      });

      const graded = gradeQuestionsOnServer(MINI_EXAM_U5_QUESTIONS, answers);
      const startedAt = new Date(Date.now() - (preset.spentSec + 1800) * 1000);
      const submittedAt = new Date(startedAt.getTime() + preset.spentSec * 1000);

      await Attempt.create({
        studentId: preset.student._id,
        studentFullName: preset.student.fullName,
        assignmentId: assignU5._id,
        classId: class11A1._id,
        examId: examU5._id,
        examTitle: examU5.title,
        examCode: examU5.code,
        attemptNumber: 1,
        status: 'GRADED',
        startedAt,
        expiresAt: new Date(startedAt.getTime() + 15 * 60 * 1000),
        submittedAt,
        timeSpentSeconds: preset.spentSec,
        answers,
        flaggedQuestionIds: [],
        grading: graded.grading,
        correctCount: graded.correctCount,
        wrongCount: graded.wrongCount,
        unansweredCount: graded.unansweredCount,
        totalQuestions: graded.totalQuestions,
        earnedPoints: graded.earnedPoints,
        maxPoints: graded.maxPoints,
        score10: graded.score10,
        needsManualGrading: false,
        teacherFeedback: 'Làm bài rất tốt! Tiếp tục ôn lại phân từ bị động và cụm từ vựng Unit 5 nhé.',
        gradedAt: submittedAt,
      });
    }
  }

  // 8. Seed 4 Rich Published Vocabulary Sets (44 words total!)
  let vocabCreated = 0;
  let vocabUpdated = 0;
  for (const spec of DEMO_VOCAB_SETS) {
    const unit = unitMap.get(`${spec.gradeCode}#${spec.unitNumber}`);
    if (!unit) continue;

    const existing = await VocabSet.findOne({
      teacherId: teacher._id,
      unitId: unit._id,
      title: spec.title,
    });

    if (!existing) {
      await VocabSet.create({
        teacherId: teacher._id,
        gradeCode: spec.gradeCode,
        unitId: unit._id,
        title: spec.title,
        description: spec.description,
        status: 'PUBLISHED',
        words: spec.words,
      });
      vocabCreated++;
    } else {
      existing.description = spec.description;
      existing.status = 'PUBLISHED';
      existing.words = spec.words;
      await existing.save();
      vocabUpdated++;
    }
  }

  // 9. Seed 6 Personal Wordbook words for Teacher account
  let personalUpserted = 0;
  for (const w of DEMO_PERSONAL_WORDS) {
    await PersonalWord.updateOne(
      { userId: teacher._id, termLower: w.term.toLowerCase() },
      {
        $setOnInsert: {
          userId: teacher._id,
          term: w.term,
          termLower: w.term.toLowerCase(),
          partOfSpeech: w.partOfSpeech,
          ipa: w.ipa,
          meaningVi: w.meaningVi,
          definitionEn: w.definitionEn,
          example: w.example,
          exampleVi: w.exampleVi,
          collocations: w.collocations,
          wordFamily: w.wordFamily,
          synonyms: w.synonyms,
          level: w.level,
          sourceLabel: 'Sổ từ mẫu Johnie English',
          mastered: false,
        },
      },
      { upsert: true }
    );
    personalUpserted++;
  }

  // Final counts summary
  const [totalClasses, totalUnits, totalExams, totalAssignments, totalVocabSets, totalPersonal] =
    await Promise.all([
      Classroom.countDocuments({ teacherId: teacher._id }),
      CurriculumUnit.countDocuments({ teacherId: teacher._id }),
      Exam.countDocuments({ teacherId: teacher._id }),
      Assignment.countDocuments({ teacherId: teacher._id }),
      VocabSet.countDocuments({ teacherId: teacher._id }),
      PersonalWord.countDocuments({ userId: teacher._id }),
    ]);

  console.log('\n✅ SEED DỮ LIỆU MẪU THÀNH CÔNG CHO GIÁO VIÊN:');
  console.log(`   Email:        ${teacher.email} (${teacherCreated ? 'tạo mới' : 'đã có sẵn'}, role=${teacher.role})`);
  console.log(`   Teacher ID:   ${teacher._id.toString()}`);
  console.log(`   Lớp học:      ${totalClasses} lớp`);
  console.log(`     - ${class11A1.name}  | Mã vào lớp: ${class11A1.joinCode}`);
  console.log(`     - ${classIelts.name} | Mã vào lớp: ${classIelts.joinCode}`);
  console.log(`   Học sinh mẫu: ${students.length} tài khoản đã vào lớp ${class11A1.joinCode}`);
  console.log(`   Units:        ${totalUnits} units (Lớp 11, Lớp 12, IELTS 6.0+)`);
  console.log(`   Đề thi:       ${totalExams} đề (gồm 40 câu Unit 4 + 10 câu Mini Check Unit 5)`);
  console.log(`   Bài tập giao: ${totalAssignments} bài tập (có sẵn 2 bài nộp mẫu đã chấm điểm)`);
  console.log(`   Bộ Từ Vựng:   ${totalVocabSets} bộ (${vocabCreated} mới, ${vocabUpdated} cập nhật, tổng 44 từ có IPA + VD + Collocations)`);
  console.log(`   Sổ từ cá nhân:${totalPersonal} từ (${personalUpserted} từ mẫu đã đồng bộ)\n`);
}

let exitCode = 0;
try {
  await main();
} catch (err) {
  console.error('❌ Seed thất bại:', err);
  exitCode = 1;
} finally {
  await disconnectDatabase().catch(() => {});
}
process.exit(exitCode);
