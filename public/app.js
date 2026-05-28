// ════════════════════════════════════════════════
//  공통 상태
// ════════════════════════════════════════════════
let currentUser   = null;   // 서버에서 받은 프로필 객체
let ingredients   = [];
let lastRecipes   = [];
const preferences = { servings: 1, difficulty: 'easy', max_time: 15 };

// ════════════════════════════════════════════════
//  프로필 초기화 (페이지 로드)
// ════════════════════════════════════════════════
async function initProfile() {
  const userId = localStorage.getItem('userId');
  if (!userId) { openProfileModal(true); return; }

  const res = await fetch(`/api/profile/${userId}`);
  if (!res.ok) { localStorage.removeItem('userId'); openProfileModal(true); return; }
  currentUser = await res.json();
  applyProfileToUI();
}

function applyProfileToUI() {
  if (!currentUser) return;
  document.getElementById('bar-icon').textContent = currentUser.icon;
  document.getElementById('bar-name').textContent = currentUser.nickname;

  // 식이 제한 공지
  const notice = document.getElementById('dietary-notice');
  if (currentUser.preferences.dietary?.length) {
    const LABELS = { vegetarian:'채식주의', vegan:'비건', gluten_free:'글루텐 프리', dairy_free:'유제품 제한', no_peanut:'땅콩 알레르기' };
    notice.textContent = '🥗 식이 제한 적용 중: ' + currentUser.preferences.dietary.map(d => LABELS[d] || d).join(', ');
    notice.classList.remove('hidden');
  } else {
    notice.classList.add('hidden');
  }

  // 마이페이지 프로필 요약
  document.getElementById('mp-icon').textContent = currentUser.icon;
  document.getElementById('mp-name').textContent = currentUser.nickname;
}

// ════════════════════════════════════════════════
//  프로필 모달
// ════════════════════════════════════════════════
const profileOverlay = document.getElementById('profile-modal-overlay');
let selectedIcon = '👨‍🍳';
let profileMaxTime = 15;
let isEditMode = false;

function openProfileModal(isNew = false) {
  isEditMode = !isNew;
  document.getElementById('profile-modal-title').textContent = isNew ? '👋 프로필 설정' : '✏️ 프로필 수정';
  document.getElementById('profile-modal-desc').textContent  = isNew ? '닉네임을 설정하고 레시피를 저장해보세요' : '프로필 정보를 수정합니다';

  if (isEditMode && currentUser) {
    selectedIcon = currentUser.icon;
    document.getElementById('profile-nickname').value = currentUser.nickname;
    document.querySelectorAll('#icon-picker .icon-opt').forEach(b => {
      b.classList.toggle('active', b.dataset.icon === currentUser.icon);
    });
    document.querySelectorAll('.check-group input').forEach(cb => {
      cb.checked = currentUser.preferences.dietary?.includes(cb.value) || false;
    });
    profileMaxTime = currentUser.preferences.maxCookTime || 15;
    document.querySelectorAll('#profile-time-pills .pill').forEach(p => {
      p.classList.toggle('active', Number(p.dataset.val) === profileMaxTime);
    });
  }

  profileOverlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('profile-nickname').focus(), 100);
}

function closeProfileModal() {
  profileOverlay.classList.add('hidden');
  document.body.style.overflow = '';
}

// 아이콘 선택
document.getElementById('icon-picker').addEventListener('click', e => {
  const btn = e.target.closest('.icon-opt');
  if (!btn) return;
  document.querySelectorAll('.icon-opt').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  selectedIcon = btn.dataset.icon;
});

// 조리 시간 pill
document.getElementById('profile-time-pills').addEventListener('click', e => {
  const p = e.target.closest('.pill');
  if (!p) return;
  document.querySelectorAll('#profile-time-pills .pill').forEach(x => x.classList.remove('active'));
  p.classList.add('active');
  profileMaxTime = Number(p.dataset.val);
});

// 저장
document.getElementById('profile-save-btn').addEventListener('click', async () => {
  const nickname = document.getElementById('profile-nickname').value.trim();
  if (!nickname) { alert('닉네임을 입력해주세요.'); return; }

  // DOM에서 직접 읽어서 모듈 변수 의존 제거
  const activeIcon = document.querySelector('#icon-picker .icon-opt.active');
  const icon = activeIcon?.dataset.icon || selectedIcon;
  const activeTime = document.querySelector('#profile-time-pills .pill.active');
  const maxCookTime = activeTime ? Number(activeTime.dataset.val) : profileMaxTime;

  const dietary = [...document.querySelectorAll('.check-group input:checked')].map(c => c.value);
  const body = { nickname, icon, preferences: { dietary, maxCookTime } };

  let res;
  if (isEditMode && currentUser) {
    res = await fetch(`/api/profile/${currentUser.userId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } else {
    res = await fetch('/api/profile', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  }

  if (!res.ok) { alert('저장 실패: ' + (await res.json()).error); return; }
  currentUser = await res.json();
  localStorage.setItem('userId', currentUser.userId);
  applyProfileToUI();
  closeProfileModal();
});

document.getElementById('profile-btn').addEventListener('click', () => openProfileModal(false));
document.getElementById('edit-profile-btn').addEventListener('click', () => openProfileModal(false));

// ════════════════════════════════════════════════
//  Step 1 — 이미지 업로드 & 재료 인식
// ════════════════════════════════════════════════
const dropZone       = document.getElementById('drop-zone');
const dropInner      = document.getElementById('drop-inner');
const fileInput      = document.getElementById('file-input');
const preview        = document.getElementById('preview');
const analyzeBtn     = document.getElementById('analyze-btn');
const analyzeSpinner = document.getElementById('analyze-spinner');
const analyzeError     = document.getElementById('analyze-error');
const analyzeErrorMsg  = document.getElementById('analyze-error-msg');
const analyzeErrorHint = document.getElementById('analyze-error-hint');
const ingredientsSection = document.getElementById('ingredients-section');
const tagArea        = document.getElementById('tag-area');
const addInput       = document.getElementById('add-input');
let selectedFile = null;

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault(); dropZone.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => { if (fileInput.files[0]) loadFile(fileInput.files[0]); });

function loadFile(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) return alert('JPG, PNG, WEBP 형식만 가능합니다.');
  if (file.size > 10 * 1024 * 1024) return alert('파일 크기는 10MB 이하여야 합니다.');
  selectedFile = file;
  clearAnalyzeError();
  const reader = new FileReader();
  reader.onload = e => { preview.src = e.target.result; preview.classList.remove('hidden'); dropInner.classList.add('hidden'); };
  reader.readAsDataURL(file);
  analyzeBtn.disabled = false;
  ['ingredients-section','options-section','recipes-section'].forEach(id => document.getElementById(id).classList.add('hidden'));
}

function showAnalyzeError(title, msg, hint = '') {
  document.getElementById('analyze-error-title').textContent = title;
  analyzeErrorMsg.textContent  = msg;
  analyzeErrorHint.textContent = hint;
  analyzeError.classList.remove('hidden');
  analyzeError.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearAnalyzeError() {
  analyzeError.classList.add('hidden');
}

analyzeBtn.addEventListener('click', async () => {
  if (!selectedFile) return;
  clearAnalyzeError();
  analyzeBtn.disabled = true;
  analyzeSpinner.classList.remove('hidden');
  const form = new FormData();
  form.append('image', selectedFile);
  try {
    const res = await fetch('/api/analyze', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) {
      const hint = res.status === 503
        ? '잠시 후 다시 시도해주세요. (무료 모델 사용량 초과)'
        : res.status === 500
          ? 'AI 응답 형식 오류입니다. 다시 시도해주세요.'
          : '';
      showAnalyzeError('이미지 분석 실패', data.error || '알 수 없는 오류가 발생했습니다.', hint);
      return;
    }
    showIngredients(data);
  } catch {
    showAnalyzeError('서버 연결 오류', '서버에 연결할 수 없습니다.', '서버가 실행 중인지 확인해주세요.');
  } finally {
    analyzeSpinner.classList.add('hidden');
    analyzeBtn.disabled = false;
  }
});

function showIngredients(data) {
  ingredients = [...(data.ingredients || [])];
  document.getElementById('raw-desc').textContent = data.raw_description || '';
  const conf = data.confidence || 'medium';
  const labels = { high:'✅ 인식 정확도: 높음', medium:'🟡 인식 정확도: 보통', low:'⚠️ 인식 정확도: 낮음' };
  const badge = document.getElementById('confidence-badge');
  badge.textContent = labels[conf]; badge.className = `confidence-badge ${conf}`;
  renderTags();
  ingredientsSection.classList.remove('hidden');
  ingredientsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderTags() {
  tagArea.innerHTML = '';
  ingredients.forEach((name, i) => {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.innerHTML = `${name}<button class="tag-del" data-i="${i}">×</button>`;
    tagArea.appendChild(tag);
  });
}
tagArea.addEventListener('click', e => {
  const btn = e.target.closest('.tag-del');
  if (btn) { ingredients.splice(Number(btn.dataset.i), 1); renderTags(); }
});

function addIngredient() {
  const val = addInput.value.trim();
  if (!val) return;
  if (ingredients.includes(val)) { alert('이미 있는 재료입니다.'); return; }
  ingredients.push(val); renderTags(); addInput.value = ''; addInput.focus();
}
document.getElementById('add-btn').addEventListener('click', addIngredient);
addInput.addEventListener('keydown', e => { if (e.key === 'Enter') addIngredient(); });

document.getElementById('recipe-btn').addEventListener('click', () => {
  if (!ingredients.length) return alert('재료가 하나 이상 있어야 합니다.');
  sessionStorage.setItem('ingredients', JSON.stringify(ingredients));
  const sec = document.getElementById('options-section');
  sec.classList.remove('hidden');
  sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ════════════════════════════════════════════════
//  Step 2 — 레시피 옵션 & 생성
// ════════════════════════════════════════════════
document.querySelectorAll('.pill-group').forEach(group => {
  if (group.id === 'profile-time-pills') return;
  group.addEventListener('click', e => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    group.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    preferences[group.dataset.key] = isNaN(pill.dataset.val) ? pill.dataset.val : Number(pill.dataset.val);
  });
});

const generateBtn    = document.getElementById('generate-btn');
const recipeSpinner  = document.getElementById('recipe-spinner');
const recipesSection = document.getElementById('recipes-section');
const recipeGrid     = document.getElementById('recipe-grid');

generateBtn.addEventListener('click', generateRecipes);
document.getElementById('regenerate-btn').addEventListener('click', generateRecipes);

async function generateRecipes() {
  if (!ingredients.length) return alert('재료 목록이 없습니다. 1단계로 돌아가 사진을 분석해주세요.');
  generateBtn.disabled = true;
  recipeSpinner.classList.remove('hidden');
  recipesSection.classList.add('hidden');

  // 식이 제한 반영
  const dietary = currentUser?.preferences?.dietary || [];
  try {
    const res = await fetch('/api/recipe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ingredients, preferences: { ...preferences, dietary } }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || '레시피 생성에 실패했습니다.');
    lastRecipes = data.recipes;
    renderRecipes(data.recipes);
    recipesSection.classList.remove('hidden');
    recipesSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch { alert('서버 연결 오류가 발생했습니다.'); }
  finally { recipeSpinner.classList.add('hidden'); generateBtn.disabled = false; }
}

const DIFF_LABEL = { easy:'⭐ 쉬움', medium:'⭐⭐ 보통', hard:'⭐⭐⭐ 어려움' };

function renderRecipes(recipes) {
  recipeGrid.innerHTML = '';
  recipes.forEach(recipe => {
    const card = document.createElement('div');
    card.className = 'recipe-card';
    card.innerHTML = `
      <div class="recipe-card__header">
        <div class="recipe-card__name">${recipe.name}</div>
        <div class="recipe-card__desc">${recipe.description}</div>
      </div>
      <div class="recipe-card__body">
        <div class="recipe-meta">
          <span class="meta-item">${DIFF_LABEL[recipe.difficulty] ?? recipe.difficulty}</span>
          <span class="meta-item">⏱ ${recipe.time}분</span>
          <span class="meta-item">👥 ${recipe.servings}인분</span>
        </div>
        <div class="recipe-ingredients">
          <strong>재료</strong>
          ${recipe.ingredients.map(i => `${i.name} <span style="color:#aaa">${i.amount}</span>`).join(' · ')}
        </div>
        <div class="recipe-tags">${(recipe.tags||[]).map(t=>`<span class="recipe-tag">${t}</span>`).join('')}</div>
      </div>
      <div class="recipe-card__footer">
        <button class="btn-detail" data-id="${recipe.id}">📖 자세히 보기</button>
        <button class="btn-save" data-id="${recipe.id}">💾 저장</button>
      </div>`;
    recipeGrid.appendChild(card);
  });

  recipeGrid.querySelectorAll('.btn-detail').forEach(btn => {
    btn.addEventListener('click', () => openModal(recipes.find(r => r.id === btn.dataset.id)));
  });
  recipeGrid.querySelectorAll('.btn-save').forEach(btn => {
    btn.addEventListener('click', () => saveRecipeToServer(btn.dataset.id, btn));
  });
}

// ════════════════════════════════════════════════
//  레시피 저장 (서버 + localStorage 폴백)
// ════════════════════════════════════════════════
async function saveRecipeToServer(recipeId, btn) {
  const recipe = lastRecipes.find(r => r.id === recipeId);
  if (!recipe) return;

  if (currentUser) {
    const res = await fetch(`/api/profile/${currentUser.userId}/recipes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipe, memo: '' }),
    });
    if (res.status === 409) { markSaved(btn); return; }
    if (!res.ok) { alert('저장 실패: ' + (await res.json()).error); return; }
  } else {
    // 비로그인 → localStorage
    const saved = JSON.parse(localStorage.getItem('savedRecipes') || '[]');
    if (!saved.some(s => s.recipe.id === recipeId)) {
      saved.unshift({ savedId: `save_${Date.now()}`, savedAt: new Date().toISOString(), memo: '', recipe });
      localStorage.setItem('savedRecipes', JSON.stringify(saved));
    }
  }
  markSaved(btn);
}

function markSaved(btn) {
  if (!btn) return;
  btn.textContent = '✅ 저장됨';
  btn.classList.add('saved');
}

// ════════════════════════════════════════════════
//  레시피 상세 모달
// ════════════════════════════════════════════════
const modalOverlay = document.getElementById('modal-overlay');
const modalBody    = document.getElementById('modal-body');

function openModal(recipe, fromMypage = false) {
  modalBody.innerHTML = `
    <div class="modal-title">${recipe.name}</div>
    <div class="modal-desc">${recipe.description}</div>
    <div class="modal-section">
      <h3>정보</h3>
      <div class="recipe-meta">
        <span class="meta-item">${DIFF_LABEL[recipe.difficulty] ?? recipe.difficulty}</span>
        <span class="meta-item">⏱ ${recipe.time}분</span>
        <span class="meta-item">👥 ${recipe.servings}인분</span>
      </div>
    </div>
    <div class="modal-section">
      <h3>재료</h3>
      <div class="modal-ingredient-list">
        ${recipe.ingredients.map(i =>
          `<span class="modal-ingredient">${i.name} <span class="modal-amount">${i.amount}</span></span>`
        ).join('')}
      </div>
    </div>
    <div class="modal-section">
      <h3>조리 순서</h3>
      <ol class="modal-steps">
        ${recipe.steps.map((s,i)=>`<li><span class="step-circle">${i+1}</span><span>${s}</span></li>`).join('')}
      </ol>
    </div>
    <div class="recipe-tags" style="margin-bottom:8px">
      ${(recipe.tags||[]).map(t=>`<span class="recipe-tag">${t}</span>`).join('')}
    </div>
    ${!fromMypage ? `<button class="modal-save-btn" id="modal-save-btn" data-id="${recipe.id}">💾 이 레시피 저장하기</button>` : ''}`;

  if (!fromMypage) {
    document.getElementById('modal-save-btn').addEventListener('click', async function() {
      if (this.classList.contains('saved')) return;
      await saveRecipeToServer(recipe.id, this);
      this.textContent = '✅ 저장되었습니다';
      this.classList.add('saved');
      const cardBtn = recipeGrid.querySelector(`.btn-save[data-id="${recipe.id}"]`);
      if (cardBtn) markSaved(cardBtn);
    });
  }

  modalOverlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() { modalOverlay.classList.add('hidden'); document.body.style.overflow = ''; }
document.getElementById('modal-close').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeMypagePanel(); } });

// ════════════════════════════════════════════════
//  마이페이지 패널
// ════════════════════════════════════════════════
const mypagePanel   = document.getElementById('mypage-panel');
const panelOverlay  = document.getElementById('panel-overlay');
const mypageList    = document.getElementById('mypage-list');

function openMypagePanel() {
  mypagePanel.classList.remove('hidden');
  panelOverlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  loadMypageRecipes();
}

function closeMypagePanel() {
  mypagePanel.classList.add('hidden');
  panelOverlay.classList.add('hidden');
  document.body.style.overflow = '';
}

document.getElementById('mypage-btn').addEventListener('click', openMypagePanel);
document.getElementById('mypage-close').addEventListener('click', closeMypagePanel);
panelOverlay.addEventListener('click', closeMypagePanel);

async function loadMypageRecipes() {
  const search = document.getElementById('mp-search').value;
  const sort   = document.getElementById('mp-sort').value;

  let list = [];
  if (currentUser) {
    const res = await fetch(`/api/profile/${currentUser.userId}/recipes?search=${encodeURIComponent(search)}&sort=${sort}`);
    if (res.ok) { const d = await res.json(); list = d.recipes; }
  } else {
    list = JSON.parse(localStorage.getItem('savedRecipes') || '[]');
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r => r.recipe.name.toLowerCase().includes(q) || r.recipe.ingredients.some(i => i.name.toLowerCase().includes(q)));
    }
  }

  document.getElementById('mp-meta').textContent = `저장된 레시피 ${list.length}개`;
  renderMypageList(list);
}

function renderMypageList(list) {
  if (!list.length) {
    mypageList.innerHTML = '<p class="empty-msg">저장된 레시피가 없습니다.<br/>레시피를 생성하고 💾 저장해보세요!</p>';
    return;
  }
  mypageList.innerHTML = '';
  list.forEach(item => {
    const date = new Date(item.savedAt).toLocaleDateString('ko-KR', { month:'numeric', day:'numeric' });
    const card = document.createElement('div');
    card.className = 'saved-card';
    card.dataset.savedId = item.savedId;
    card.innerHTML = `
      <div class="saved-card__top">
        <div class="saved-card__name">${item.recipe.name}</div>
        <div class="saved-card__date">${date}</div>
      </div>
      <div class="saved-card__meta">${DIFF_LABEL[item.recipe.difficulty] ?? item.recipe.difficulty} · ⏱ ${item.recipe.time}분</div>
      <textarea class="saved-card__memo" placeholder="메모를 남겨보세요..." rows="2">${item.memo || ''}</textarea>
      <div class="saved-card__actions">
        <button class="btn-card-detail">📖 자세히</button>
        <button class="btn-card-delete">🗑️ 삭제</button>
      </div>`;

    // 메모 자동 저장
    const textarea = card.querySelector('.saved-card__memo');
    let memoTimer;
    textarea.addEventListener('input', () => {
      clearTimeout(memoTimer);
      memoTimer = setTimeout(() => saveMemo(item.savedId, textarea.value), 800);
    });

    // 자세히 보기
    card.querySelector('.btn-card-detail').addEventListener('click', () => openModal(item.recipe, true));

    // 삭제
    card.querySelector('.btn-card-delete').addEventListener('click', async () => {
      if (!confirm(`"${item.recipe.name}"을 삭제할까요?`)) return;
      await deleteRecipe(item.savedId);
      card.remove();
      const remaining = mypageList.querySelectorAll('.saved-card').length;
      document.getElementById('mp-meta').textContent = `저장된 레시피 ${remaining}개`;
      if (!remaining) mypageList.innerHTML = '<p class="empty-msg">저장된 레시피가 없습니다.<br/>레시피를 생성하고 💾 저장해보세요!</p>';
    });

    mypageList.appendChild(card);
  });
}

async function saveMemo(savedId, memo) {
  if (currentUser) {
    await fetch(`/api/profile/${currentUser.userId}/recipes/${savedId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memo }),
    });
  } else {
    const saved = JSON.parse(localStorage.getItem('savedRecipes') || '[]');
    const item = saved.find(r => r.savedId === savedId);
    if (item) { item.memo = memo; localStorage.setItem('savedRecipes', JSON.stringify(saved)); }
  }
}

async function deleteRecipe(savedId) {
  if (currentUser) {
    await fetch(`/api/profile/${currentUser.userId}/recipes/${savedId}`, { method: 'DELETE' });
  } else {
    const saved = JSON.parse(localStorage.getItem('savedRecipes') || '[]').filter(r => r.savedId !== savedId);
    localStorage.setItem('savedRecipes', JSON.stringify(saved));
  }
}

// 검색/정렬 실시간 반영
document.getElementById('mp-search').addEventListener('input', () => loadMypageRecipes());
document.getElementById('mp-sort').addEventListener('change', () => loadMypageRecipes());

// ════════════════════════════════════════════════
//  앱 시작
// ════════════════════════════════════════════════
initProfile();
