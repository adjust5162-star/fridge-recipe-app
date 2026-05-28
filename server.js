import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey || !apiKey.startsWith('sk-or-v1-')) {
  console.error('오류: .env 파일에 유효한 OPENROUTER_API_KEY를 설정해 주세요.');
  process.exit(1);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const USERS_FILE = join(__dirname, 'data', 'users.json');

// ─── Express & Multer ─────────────────────────────────────────
const app = express();
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

const ALLOWED_MIMETYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    ALLOWED_MIMETYPES.has(file.mimetype)
      ? cb(null, true)
      : cb(Object.assign(new Error('JPG, PNG, WEBP 형식만 지원합니다.'), { code: 'INVALID_TYPE' }));
  },
});

// ─── 모델 목록 ────────────────────────────────────────────────
const VISION_MODELS = [
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'moonshotai/kimi-k2.6:free',
  'nvidia/nemotron-nano-12b-v2-vl:free',
];

const TEXT_MODELS = [
  'deepseek/deepseek-v4-flash:free',
  'openai/gpt-oss-120b:free',
  'meta-llama/llama-3.3-70b-instruct:free',
];

// ─── OpenRouter 호출 (fallback + timeout) ────────────────────
async function callModel(models, messages, timeoutMs = 30000) {
  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model, messages }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        console.warn(`[callModel] ${model} rate-limited, trying next`);
        continue;
      }
      if (!res.ok) {
        console.warn(`[callModel] ${model} failed: ${res.status}`);
        continue;
      }

      const data = await res.json();
      if (!data.choices?.[0]) {
        console.warn(`[callModel] ${model} returned empty choices`);
        continue;
      }

      return data.choices[0].message.content;
    } catch (err) {
      console.warn(`[callModel] ${model} error: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

// LLM 응답에서 JSON 추출 (마크다운 코드 블록 제거)
function extractJson(text) {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return JSON.parse((match ? match[1] : text).trim());
}

// ─── 파일 저장소 (쓰기 직렬화) ────────────────────────────────
let writeLock = false;
const lockQueue = [];

async function readUsers() {
  try { return JSON.parse(await readFile(USERS_FILE, 'utf8')); }
  catch { return { users: {} }; }
}

async function writeUsers(data) {
  if (writeLock) await new Promise(r => lockQueue.push(r));
  writeLock = true;
  try {
    await mkdir(join(__dirname, 'data'), { recursive: true });
    await writeFile(USERS_FILE, JSON.stringify(data, null, 2), 'utf8');
  } finally {
    // 대기자가 있으면 lock을 유지한 채로 다음 대기자에게 넘김
    if (lockQueue.length) lockQueue.shift()();
    else writeLock = false;
  }
}

// ─── 프롬프트 ─────────────────────────────────────────────────
const ANALYZE_PROMPT = `You are a food ingredient detector. Analyze this refrigerator or food image and extract all visible food ingredients.

Return ONLY a valid JSON object in this exact format, with no extra text or markdown:
{
  "ingredients": ["재료1", "재료2"],
  "confidence": "high",
  "raw_description": "이미지에 대한 간단한 설명"
}

Rules:
- List all ingredients in Korean
- Include only food items visible in the image
- confidence must be one of: high, medium, low
- raw_description must be in Korean
- Do not include any text outside the JSON object`;

const DIETARY_NOTES = {
  vegetarian:  '채식주의자용: 육류를 사용하지 마세요.',
  vegan:       '비건용: 동물성 식품(고기, 유제품, 달걀)을 사용하지 마세요.',
  gluten_free: '글루텐 프리: 밀, 보리, 호밀 등 글루텐 식품을 사용하지 마세요.',
  dairy_free:  '유제품 제한: 우유, 치즈, 버터 등 유제품을 사용하지 마세요.',
  no_peanut:   '견과류 알레르기: 땅콩 및 견과류를 사용하지 마세요.',
};

const RECIPE_PROMPT_TEMPLATE = `You are a professional chef assistant. Based on the available ingredients, suggest exactly 3 diverse recipes.

Available ingredients: {ingredients}
Servings: {servings}
Max cooking time: {max_time} minutes
Difficulty preference: {difficulty}
{dietary_note}
Return ONLY a valid JSON object with no extra text or markdown fences:
{
  "recipes": [
    {
      "id": "recipe_001",
      "name": "레시피 이름",
      "description": "한 줄 설명",
      "difficulty": "easy",
      "time": 15,
      "servings": 2,
      "ingredients": [{"name": "재료명", "amount": "양"}],
      "steps": ["1단계", "2단계", "3단계"],
      "tags": ["태그1", "태그2"]
    }
  ]
}

Rules:
- All text fields must be in Korean
- difficulty must be one of: easy, medium, hard
- Suggest diverse recipes: one quick/simple, one hearty, one creative
- You may assume basic pantry items are available (소금, 식용유, 간장, 후추, 설탕)
- Do not include any text outside the JSON object`;

// ─── Step 1: 이미지 → 재료 인식 ───────────────────────────────
app.post('/api/analyze', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '이미지 파일이 필요합니다.' });

  const dataUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  const makeMessages = (prompt) => [{
    role: 'user',
    content: [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: dataUrl } },
    ],
  }];

  let raw = await callModel(VISION_MODELS, makeMessages(ANALYZE_PROMPT));
  if (!raw) {
    return res.status(503).json({
      error: '모든 이미지 인식 모델이 일시적으로 사용 불가합니다.',
      retryAfter: 60,
      suggestion: '잠시 후 다시 시도하거나, 더 작은 이미지를 업로드해 보세요.',
    });
  }

  try {
    return res.json(extractJson(raw));
  } catch {
    // JSON 파싱 실패 시 1회 재시도 (더 엄격한 프롬프트)
    raw = await callModel(VISION_MODELS, makeMessages(
      ANALYZE_PROMPT + '\n\nIMPORTANT: Respond with ONLY the JSON object, no other text.'
    ));
    try {
      return res.json(extractJson(raw ?? ''));
    } catch {
      return res.status(500).json({ error: 'AI 응답 파싱에 실패했습니다. 다시 시도해 주세요.' });
    }
  }
});

// ─── Step 2: 재료 → 레시피 생성 ───────────────────────────────
app.post('/api/recipe', async (req, res) => {
  const { ingredients, preferences = {} } = req.body;

  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    return res.status(400).json({ error: '재료 목록이 필요합니다.' });
  }
  if (ingredients.length > 50 || !ingredients.every(i => typeof i === 'string' && i.length <= 50)) {
    return res.status(400).json({ error: '재료는 1~50개, 각 50자 이하의 문자열이어야 합니다.' });
  }

  const { servings = 2, difficulty = 'easy', max_time = 30, dietary = [] } = preferences;
  const dietaryNote = dietary.length
    ? '식이 제한 사항:\n' + dietary.map(d => DIETARY_NOTES[d] || d).join('\n') + '\n'
    : '';

  const prompt = RECIPE_PROMPT_TEMPLATE
    .replace('{ingredients}', ingredients.join(', '))
    .replace('{servings}', servings)
    .replace('{max_time}', max_time)
    .replace('{difficulty}', difficulty)
    .replace('{dietary_note}', dietaryNote);

  let raw = await callModel(TEXT_MODELS, [{ role: 'user', content: prompt }]);
  if (!raw) {
    return res.status(503).json({
      error: '모든 레시피 생성 모델이 일시적으로 사용 불가합니다.',
      retryAfter: 60,
      suggestion: '잠시 후 다시 시도해 주세요.',
    });
  }

  try {
    const result = extractJson(raw);
    if (!Array.isArray(result.recipes)) throw new Error('recipes 배열 없음');
    return res.json(result);
  } catch {
    // JSON 파싱 실패 시 1회 재시도
    raw = await callModel(TEXT_MODELS, [
      { role: 'user', content: prompt },
      { role: 'assistant', content: raw },
      { role: 'user', content: 'Respond with ONLY the JSON object, no other text.' },
    ]);
    try {
      const result = extractJson(raw ?? '');
      if (!Array.isArray(result.recipes)) throw new Error('recipes 배열 없음');
      return res.json(result);
    } catch {
      return res.status(500).json({ error: 'AI 응답 파싱에 실패했습니다. 다시 시도해 주세요.' });
    }
  }
});

// ─── Step 3: 프로필 CRUD ───────────────────────────────────────
const ALLOWED_ICONS = new Set(['👤','👨','👩','🧑','👧','👦','👨‍🍳','👩‍🍳','🍳','🥘','🍱','🌮','🍜','🥗']);

// 프로필 생성
app.post('/api/profile', async (req, res) => {
  const { nickname, icon = '👤', preferences = {} } = req.body;
  if (!nickname || typeof nickname !== 'string' || !nickname.trim()) {
    return res.status(400).json({ error: '닉네임을 입력해주세요.' });
  }

  const userId = crypto.randomUUID();
  const profile = {
    userId,
    nickname: nickname.trim().slice(0, 20),
    icon: ALLOWED_ICONS.has(icon) ? icon : '👤',
    preferences: {
      dietary: Array.isArray(preferences.dietary) ? preferences.dietary : [],
      maxCookTime: typeof preferences.maxCookTime === 'number' ? preferences.maxCookTime : 30,
    },
    savedRecipes: [],
    createdAt: new Date().toISOString(),
  };

  const db = await readUsers();
  db.users[userId] = profile;
  await writeUsers(db);
  res.status(201).json(profile);
});

// 프로필 조회
app.get('/api/profile/:userId', async (req, res) => {
  const db = await readUsers();
  const profile = db.users[req.params.userId];
  if (!profile) return res.status(404).json({ error: '프로필을 찾을 수 없습니다.' });
  res.json(profile);
});

// 프로필 수정
app.put('/api/profile/:userId', async (req, res) => {
  const db = await readUsers();
  const profile = db.users[req.params.userId];
  if (!profile) return res.status(404).json({ error: '프로필을 찾을 수 없습니다.' });

  const { nickname, icon, preferences } = req.body;
  if (nickname !== undefined) {
    if (typeof nickname !== 'string' || !nickname.trim()) {
      return res.status(400).json({ error: '유효한 닉네임을 입력해 주세요.' });
    }
    profile.nickname = nickname.trim().slice(0, 20);
  }
  if (icon !== undefined) profile.icon = ALLOWED_ICONS.has(icon) ? icon : profile.icon;
  if (preferences !== undefined) {
    if (Array.isArray(preferences.dietary)) profile.preferences.dietary = preferences.dietary;
    if (typeof preferences.maxCookTime === 'number') profile.preferences.maxCookTime = preferences.maxCookTime;
  }

  db.users[req.params.userId] = profile;
  await writeUsers(db);
  res.json(profile);
});

// 레시피 저장
app.post('/api/profile/:userId/recipes', async (req, res) => {
  const db = await readUsers();
  const profile = db.users[req.params.userId];
  if (!profile) return res.status(404).json({ error: '프로필을 찾을 수 없습니다.' });

  const { recipe, memo = '' } = req.body;
  if (!recipe || typeof recipe !== 'object') {
    return res.status(400).json({ error: '레시피 데이터가 필요합니다.' });
  }
  if (recipe.id && profile.savedRecipes.some(r => r.recipe.id === recipe.id)) {
    return res.status(409).json({ error: '이미 저장된 레시피입니다.' });
  }

  const savedId = `save_${crypto.randomUUID().slice(0, 8)}`;
  const saved = {
    savedId,
    recipeId: recipe.id ?? savedId,
    savedAt: new Date().toISOString(),
    memo: typeof memo === 'string' ? memo.slice(0, 200) : '',
    recipe,
  };

  profile.savedRecipes.unshift(saved);
  db.users[req.params.userId] = profile;
  await writeUsers(db);
  res.status(201).json({ savedId, savedAt: saved.savedAt });
});

// 저장 레시피 목록 조회 (검색/정렬)
app.get('/api/profile/:userId/recipes', async (req, res) => {
  const db = await readUsers();
  const profile = db.users[req.params.userId];
  if (!profile) return res.status(404).json({ error: '프로필을 찾을 수 없습니다.' });

  let list = [...profile.savedRecipes];

  const q = req.query.search?.toLowerCase();
  if (q) {
    list = list.filter(r =>
      r.recipe.name?.toLowerCase().includes(q) ||
      r.recipe.ingredients?.some(i => i.name?.toLowerCase().includes(q))
    );
  }

  const DIFFICULTY_ORDER = ['easy', 'medium', 'hard'];
  if (req.query.sort === 'time') {
    list.sort((a, b) => (a.recipe.time ?? 0) - (b.recipe.time ?? 0));
  } else if (req.query.sort === 'difficulty') {
    list.sort((a, b) =>
      DIFFICULTY_ORDER.indexOf(a.recipe.difficulty) -
      DIFFICULTY_ORDER.indexOf(b.recipe.difficulty)
    );
  }
  // 기본값: savedAt 역순 (unshift로 이미 유지됨)

  res.json({ recipes: list, total: list.length });
});

// 메모 수정
app.put('/api/profile/:userId/recipes/:savedId', async (req, res) => {
  const db = await readUsers();
  const profile = db.users[req.params.userId];
  if (!profile) return res.status(404).json({ error: '프로필을 찾을 수 없습니다.' });

  const item = profile.savedRecipes.find(r => r.savedId === req.params.savedId);
  if (!item) return res.status(404).json({ error: '저장된 레시피를 찾을 수 없습니다.' });

  if (typeof req.body.memo === 'string') item.memo = req.body.memo.slice(0, 200);
  db.users[req.params.userId] = profile;
  await writeUsers(db);
  res.json(item);
});

// 레시피 삭제
app.delete('/api/profile/:userId/recipes/:savedId', async (req, res) => {
  const db = await readUsers();
  const profile = db.users[req.params.userId];
  if (!profile) return res.status(404).json({ error: '프로필을 찾을 수 없습니다.' });

  const idx = profile.savedRecipes.findIndex(r => r.savedId === req.params.savedId);
  if (idx === -1) return res.status(404).json({ error: '저장된 레시피를 찾을 수 없습니다.' });

  profile.savedRecipes.splice(idx, 1);
  db.users[req.params.userId] = profile;
  await writeUsers(db);
  res.status(204).send();
});

// ─── 에러 핸들러 ──────────────────────────────────────────────
app.use((err, req, res, next) => {
  if (err.code === 'INVALID_TYPE') return res.status(400).json({ error: err.message });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: '파일 크기는 10MB를 초과할 수 없습니다.' });
  console.error('[server error]', err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`서버 실행 중: http://localhost:${PORT}`));
