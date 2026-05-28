import 'dotenv/config';

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey || !apiKey.startsWith('sk-or-v1-')) {
  console.error('오류: .env 파일에 유효한 OPENROUTER_API_KEY를 설정해 주세요.');
  process.exit(1);
}

const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    model: 'deepseek/deepseek-v4-flash:free',
    messages: [
      { role: 'user', content: '대한민국의 수도는 어디인가요? 한 문장으로 답해주세요.' }
    ],
  }),
});

if (!response.ok) {
  const errText = await response.text();
  console.error('오류:', response.status, response.statusText, errText);
  process.exit(1);
}

const data = await response.json();
console.log('[텍스트 모델] deepseek/deepseek-v4-flash:free');
console.log('응답:', data.choices[0].message.content);
if (data.usage) {
  console.log(`토큰: 입력 ${data.usage.prompt_tokens} / 출력 ${data.usage.completion_tokens}`);
} else {
  console.log('토큰: 정보 없음');
}
