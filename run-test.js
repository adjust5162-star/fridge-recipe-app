import 'dotenv/config';
import { readFileSync, existsSync } from 'fs';

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey || !apiKey.startsWith('sk-or-v1-')) {
  console.error('오류: .env 파일에 유효한 OPENROUTER_API_KEY를 설정해 주세요.');
  process.exit(1);
}

async function callApi(model, messages) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  let res;
  try {
    res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, messages }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`[${res.status}] ${errText}`);
  }
  const data = await res.json();
  if (!data.choices?.[0]) {
    throw new Error(`[${res.status}] ${JSON.stringify(data.error ?? data)}`);
  }
  return { content: data.choices[0].message.content, usage: data.usage };
}

// ─── 텍스트 테스트 ────────────────────────────────────
const TEXT_MODELS = [
  'meta-llama/llama-3.3-70b-instruct:free',
  'openai/gpt-oss-20b:free',
  'openai/gpt-oss-120b:free',
  'deepseek/deepseek-v4-flash:free',
];

console.log('━'.repeat(55));
console.log('  텍스트 인식 테스트');
console.log('━'.repeat(55));

let textDone = false;
for (const model of TEXT_MODELS) {
  console.log(`모델: ${model}`);
  try {
    const t0 = Date.now();
    const { content, usage } = await callApi(model, [
      { role: 'user', content: '대한민국의 수도와 인구를 한 문장으로 알려주세요.' }
    ]);
    const elapsed = Date.now() - t0;
    console.log(`응답: ${content}`);
    console.log(`소요 시간: ${elapsed}ms`);
    if (usage) {
      console.log(`토큰: 입력 ${usage.prompt_tokens} / 출력 ${usage.completion_tokens}`);
    } else {
      console.log('토큰: 정보 없음');
    }
    textDone = true;
    break;
  } catch (e) {
    console.log(`실패: ${e.message}`);
  }
}
if (!textDone) console.log('모든 텍스트 모델이 일시적으로 사용 불가합니다.');

// ─── 이미지 테스트 ────────────────────────────────────
const VISION_MODELS = [
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-nano-12b-v2-vl:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
];

console.log('');
console.log('━'.repeat(55));
console.log('  이미지 인식 테스트');
console.log('━'.repeat(55));

if (!existsSync('./test-cat.jpg')) {
  console.error('오류: 이미지 파일 ./test-cat.jpg 을 찾을 수 없습니다.');
  process.exit(1);
}
const base64 = readFileSync('./test-cat.jpg').toString('base64');
const dataUrl = `data:image/jpeg;base64,${base64}`;

let imageDone = false;
for (const model of VISION_MODELS) {
  console.log(`모델: ${model}`);
  try {
    const t0 = Date.now();
    const { content, usage } = await callApi(model, [
      {
        role: 'user',
        content: [
          { type: 'text', text: '이 이미지에 무엇이 있는지 자세히 한국어로 설명해주세요.' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      }
    ]);
    const elapsed = Date.now() - t0;
    console.log(`응답: ${content}`);
    console.log(`소요 시간: ${elapsed}ms`);
    if (usage) {
      console.log(`토큰: 입력 ${usage.prompt_tokens} / 출력 ${usage.completion_tokens}`);
    } else {
      console.log('토큰: 정보 없음');
    }
    imageDone = true;
    break;
  } catch (e) {
    console.log(`실패: ${e.message}`);
  }
}
if (!imageDone) console.log('모든 이미지 모델이 일시적으로 사용 불가합니다.');
