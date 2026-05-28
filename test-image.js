import 'dotenv/config';
import { readFileSync, existsSync } from 'fs';
import { extname } from 'path';

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey || !apiKey.startsWith('sk-or-v1-')) {
  console.error('오류: .env 파일에 유효한 OPENROUTER_API_KEY를 설정해 주세요.');
  process.exit(1);
}

const imagePath = './test-cat.jpg';
if (!existsSync(imagePath)) {
  console.error(`오류: 이미지 파일을 찾을 수 없습니다 — ${imagePath}`);
  process.exit(1);
}

const base64Image = readFileSync(imagePath).toString('base64');
const ext = extname(imagePath).toLowerCase();
const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
const dataUrl = `data:${mimeType};base64,${base64Image}`;

const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    model: 'google/gemma-4-31b-it:free',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: '이 이미지에 무엇이 있는지 한국어로 설명해주세요.' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      }
    ],
  }),
});

if (!response.ok) {
  const errText = await response.text();
  console.error('오류:', response.status, response.statusText, errText);
  process.exit(1);
}

const data = await response.json();
console.log('[이미지 모델] google/gemma-4-31b-it:free');
console.log('테스트 이미지: test-cat.jpg (base64 인코딩 전송)');
console.log('응답:', data.choices[0].message.content);
if (data.usage) {
  console.log(`토큰: 입력 ${data.usage.prompt_tokens} / 출력 ${data.usage.completion_tokens}`);
} else {
  console.log('토큰: 정보 없음');
}
