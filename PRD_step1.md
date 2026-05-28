# PRD Step 1 — 냉장고 이미지 인식

## 개요
사용자가 냉장고 사진을 업로드하면, AI 비전 모델이 이미지를 분석하여 식재료 목록을 추출한다.

---

## 목표
- 사용자가 냉장고 사진을 간편하게 업로드할 수 있는 UI 제공
- `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` 모델로 이미지에서 식재료를 인식
- 인식된 재료 목록을 구조화된 JSON 형태로 반환하여 Step 2에 전달

---

## 기술 스택
| 구분 | 기술 |
|------|------|
| 프론트엔드 | HTML / CSS / Vanilla JS (단일 페이지) |
| 백엔드 | Node.js + Express |
| AI 모델 | nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free (OpenRouter) |
| 이미지 처리 | Multer (파일 업로드) → base64 변환 |
| 환경변수 | dotenv (.env) |

---

## 기능 요구사항

### FR-1. 이미지 업로드 UI
- 드래그 앤 드롭 또는 파일 선택 버튼으로 이미지 업로드
- 지원 포맷: JPG, PNG, WEBP (최대 10MB)
- 업로드 전 미리보기 표시
- 업로드 후 "분석 시작" 버튼 활성화

### FR-2. 이미지 → 재료 인식 API
- **엔드포인트**: `POST /api/analyze`
- **요청**: multipart/form-data (이미지 파일)
- **처리 흐름**:
  1. 서버에서 이미지를 base64로 변환
  2. OpenRouter API 호출 (vision 모델)
  3. 프롬프트: 이미지에서 식재료만 추출하여 JSON 배열로 반환 요청
- **응답 형식**:
```json
{
  "ingredients": ["달걀", "우유", "당근", "양파", "치즈"],
  "confidence": "high",
  "raw_description": "냉장고 안에 달걀 6개, 우유 1팩..."
}
```

### FR-3. 재료 목록 표시 및 수정
- 인식된 재료를 태그(chip) 형태로 화면에 표시
- 사용자가 잘못 인식된 재료를 삭제하거나 직접 추가 가능
- "레시피 추천받기" 버튼으로 Step 2로 데이터 전달

---

## 프롬프트 설계

```
You are a food ingredient detector. Analyze this refrigerator image and extract all visible food ingredients.

Return ONLY a JSON object in this exact format:
{
  "ingredients": ["ingredient1", "ingredient2", ...],
  "confidence": "high|medium|low",
  "raw_description": "brief description of what you see"
}

Rules:
- List ingredients in Korean
- Include only food items, not containers or non-food objects
- If you cannot identify an item clearly, skip it
```

---

## API 명세

### POST /api/analyze
| 항목 | 내용 |
|------|------|
| Content-Type | multipart/form-data |
| 파라미터 | `image` (File) |
| 성공 응답 | 200 + JSON (재료 목록) |
| 실패 응답 | 400 (파일 없음), 500 (API 오류) |

---

## UI 와이어프레임

```
┌─────────────────────────────────────┐
│         🥕 냉장고 레시피 추천         │
├─────────────────────────────────────┤
│                                     │
│   ┌─────────────────────────────┐   │
│   │                             │   │
│   │   📷 사진을 여기에 드래그하거나  │   │
│   │      클릭하여 업로드하세요     │   │
│   │                             │   │
│   └─────────────────────────────┘   │
│                                     │
│   [미리보기 영역 - 업로드 후 표시]    │
│                                     │
│         [ 🔍 재료 분석하기 ]          │
│                                     │
│   인식된 재료:                        │
│   [달걀 ×] [우유 ×] [당근 ×] [+추가] │
│                                     │
│         [ 🍳 레시피 추천받기 ]         │
└─────────────────────────────────────┘
```

---

## 비기능 요구사항
- 이미지 분석 응답 시간: 10초 이내 (로딩 스피너 표시)
- 업로드 파일 크기 제한: 10MB
- API 키는 서버 사이드에서만 사용 (.env), 클라이언트에 노출 금지

---

## 완료 조건 (Definition of Done)
- [ ] 이미지 업로드 UI 구현
- [ ] /api/analyze 엔드포인트 구현
- [ ] OpenRouter vision 모델 연동 (nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free)
- [ ] 재료 목록 태그 UI 구현 (추가/삭제)
- [ ] Step 2 연결용 데이터 전달 구조 확인
