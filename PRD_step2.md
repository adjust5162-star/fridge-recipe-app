# PRD Step 2 — 재료 기반 레시피 생성

## 개요
Step 1에서 추출된 식재료 목록을 바탕으로, 텍스트 AI 모델이 실현 가능한 레시피를 생성하여 사용자에게 제안한다.

---

## 목표
- Step 1의 재료 데이터를 입력받아 `openai/gpt-oss-20b:free` 모델로 레시피 생성
- 복수의 레시피를 카드 형태로 표시하여 사용자가 선택 가능하게 구성
- 각 레시피는 재료, 조리 순서, 예상 시간, 난이도를 포함
- Step 3(저장 기능)으로 연결되는 "레시피 저장" 버튼 제공

---

## 기술 스택
| 구분 | 기술 |
|------|------|
| 프론트엔드 | HTML / CSS / Vanilla JS (Step 1과 동일 페이지) |
| 백엔드 | Node.js + Express |
| AI 모델 | openai/gpt-oss-20b:free (OpenRouter) |
| 데이터 전달 | Step 1 결과를 POST body로 전달 |

---

## 기능 요구사항

### FR-1. 레시피 생성 API
- **엔드포인트**: `POST /api/recipe`
- **요청 Body**:
```json
{
  "ingredients": ["달걀", "우유", "당근", "양파", "치즈"],
  "preferences": {
    "servings": 2,
    "difficulty": "easy",
    "max_time": 30
  }
}
```
- **처리 흐름**:
  1. 재료 목록 + 사용자 선호 옵션을 프롬프트로 구성
  2. OpenRouter API 호출 (텍스트 모델)
  3. JSON 형태 레시피 3개 반환

- **응답 형식**:
```json
{
  "recipes": [
    {
      "id": "recipe_001",
      "name": "치즈 달걀볶음",
      "description": "간단하고 맛있는 한 그릇 요리",
      "difficulty": "easy",
      "time": 15,
      "servings": 2,
      "ingredients": [
        { "name": "달걀", "amount": "3개" },
        { "name": "치즈", "amount": "1장" }
      ],
      "steps": [
        "달걀을 그릇에 풀어줍니다.",
        "팬을 중불로 달군 후 기름을 두릅니다.",
        "달걀물을 붓고 치즈를 올린 뒤 접어서 완성합니다."
      ],
      "tags": ["간편식", "고단백", "5분요리"]
    }
  ]
}
```

### FR-2. 레시피 카드 UI
- 생성된 레시피를 카드 3장으로 표시
- 각 카드에 포함되는 정보:
  - 레시피 이름 및 한 줄 설명
  - 난이도 (⭐ 표시), 조리 시간, 인분 수
  - 사용 재료 목록
  - 조리 순서 (numbered list)
  - 태그 (간편식, 채식 등)
- "자세히 보기" 클릭 시 모달로 전체 레시피 표시

### FR-3. 사용자 선호 옵션
- 레시피 생성 전 간단한 옵션 선택 UI 제공:
  - 인분 수: 1인 / 2인 / 4인+
  - 난이도: 쉬움 / 보통 / 어려움
  - 조리 시간: 15분 이내 / 30분 이내 / 제한 없음

### FR-4. 레시피 저장 버튼
- 각 레시피 카드에 "💾 저장" 버튼
- Step 3 미구현 시: 로컬스토리지에 임시 저장 후 "저장됨" 표시
- Step 3 구현 후: 사용자 프로필에 저장 (Step 3 연동)

---

## 프롬프트 설계

```
You are a professional chef assistant. Based on the available ingredients, suggest 3 recipes.

Available ingredients: {ingredients}
Servings: {servings}
Max cooking time: {max_time} minutes
Difficulty: {difficulty}

Return ONLY a JSON object in this exact format:
{
  "recipes": [
    {
      "id": "recipe_001",
      "name": "레시피 이름 (Korean)",
      "description": "한 줄 설명 (Korean)",
      "difficulty": "easy|medium|hard",
      "time": 15,
      "servings": 2,
      "ingredients": [{"name": "재료명", "amount": "양"}],
      "steps": ["1단계 설명", "2단계 설명"],
      "tags": ["태그1", "태그2"]
    }
  ]
}

Rules:
- All text fields must be in Korean
- Only use ingredients from the provided list (you may assume basic pantry items: salt, oil, soy sauce)
- steps should be clear and numbered implicitly by array order
- Suggest diverse recipes (e.g., one quick, one hearty, one creative)
```

---

## API 명세

### POST /api/recipe
| 항목 | 내용 |
|------|------|
| Content-Type | application/json |
| 파라미터 | `ingredients` (array), `preferences` (object) |
| 성공 응답 | 200 + JSON (레시피 3개) |
| 실패 응답 | 400 (재료 없음), 500 (API 오류) |

---

## UI 와이어프레임

```
┌──────────────────────────────────────────────┐
│  인식된 재료: [달걀] [우유] [당근] [양파] [치즈] │
│                                              │
│  옵션: [2인분 ▾]  [쉬움 ▾]  [30분 이내 ▾]    │
│                [ 🍳 레시피 생성 ]              │
├──────────────────────────────────────────────┤
│                                              │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐     │
│  │치즈달걀볶음│ │당근수프  │ │야채오믈렛│     │
│  │⭐ 쉬움   │ │⭐⭐ 보통 │ │⭐ 쉬움  │     │
│  │⏱ 15분   │ │⏱ 25분   │ │⏱ 20분  │     │
│  │          │ │          │ │         │     │
│  │[자세히]  │ │[자세히]  │ │[자세히] │     │
│  │[💾 저장] │ │[💾 저장] │ │[💾 저장]│     │
│  └──────────┘ └──────────┘ └──────────┘     │
└──────────────────────────────────────────────┘
```

---

## 비기능 요구사항
- 레시피 생성 응답 시간: 15초 이내 (스트리밍 미적용 시)
- JSON 파싱 실패 시 재시도 1회 후 오류 메시지 표시
- 모델 rate-limit(429) 발생 시 사용자에게 "잠시 후 다시 시도해주세요" 안내

---

## 완료 조건 (Definition of Done)
- [ ] /api/recipe 엔드포인트 구현
- [ ] OpenRouter 텍스트 모델 연동 (openai/gpt-oss-20b:free)
- [ ] 레시피 카드 UI 구현 (3장)
- [ ] 사용자 선호 옵션 UI 구현
- [ ] 모달 상세보기 구현
- [ ] 저장 버튼 구현 (로컬스토리지 임시 저장)
- [ ] Step 1 → Step 2 데이터 흐름 연결 확인
