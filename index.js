import 'dotenv/config';

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey || !apiKey.startsWith('sk-or-v1-')) {
  console.error('오류: .env 파일에 유효한 OPENROUTER_API_KEY를 설정해 주세요.');
  process.exit(1);
}

export async function chat(prompt, model = 'deepseek/deepseek-v4-flash:free') {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  let response;
  try {
    response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`API 오류: ${response.status} ${response.statusText}\n${err}`);
  }

  const data = await response.json();
  if (!data.choices?.[0]) {
    throw new Error('API 응답에 choices가 없습니다.');
  }
  return data.choices[0].message.content;
}
