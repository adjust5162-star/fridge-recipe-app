import { chromium } from 'playwright';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { readFile } from 'fs/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const shot = name => join(__dirname, `s3-${name}.png`);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.setViewportSize({ width: 820, height: 900 });
page.on('dialog', async d => { console.log('  [팝업]', d.message().slice(0,50)); await d.accept(); });

// ── 1. 앱 로드 → 프로필 모달 자동 표시 ───────
await page.goto('http://localhost:3000');
await page.waitForLoadState('networkidle');
await page.waitForSelector('#profile-modal-overlay:not(.hidden)', { timeout: 5000 });
await page.screenshot({ path: shot('01-profile-modal') });
console.log('✅ 1. 프로필 설정 모달 자동 표시');

// ── 2. 아이콘 선택 ────────────────────────────
await page.click('.icon-opt[data-icon="🍳"]');
await page.screenshot({ path: shot('02-icon-select') });
console.log('✅ 2. 아이콘 선택: 🍳');

// ── 3. 닉네임 입력 ────────────────────────────
await page.fill('#profile-nickname', '냉장고탐험가');
console.log('✅ 3. 닉네임 입력: 냉장고탐험가');

// ── 4. 식이 제한 선택 ─────────────────────────
await page.check('input[value="vegetarian"]');
await page.screenshot({ path: shot('03-dietary') });
console.log('✅ 4. 식이 제한: 채식주의 선택');

// ── 5. 저장 → 앱바 반영 ──────────────────────
await page.click('#profile-save-btn');
await page.waitForSelector('#profile-modal-overlay', { state: 'hidden', timeout: 5000 });
const barName = await page.locator('#bar-name').textContent();
const barIcon = await page.locator('#bar-icon').textContent();
await page.screenshot({ path: shot('04-profile-saved') });
console.log(`✅ 5. 프로필 저장 → 앱바: ${barIcon} ${barName}`);

// 식이 제한 공지 확인
const noticeVisible = await page.locator('#dietary-notice').isVisible();
console.log(`✅ 6. 식이 제한 공지 표시: ${noticeVisible}`);

// ── 6. 재료 추가 후 레시피 생성 ──────────────
await page.evaluate(() => {
  document.getElementById('ingredients-section').classList.remove('hidden');
  document.getElementById('raw-desc').textContent = 'Step 3 테스트용 재료';
  document.getElementById('confidence-badge').textContent = '✅ 인식 정확도: 높음';
  document.getElementById('confidence-badge').className = 'confidence-badge high';
});
for (const item of ['달걀', '두부', '당근', '버섯']) {
  await page.fill('#add-input', item);
  await page.click('#add-btn');
  await page.waitForTimeout(80);
}
await page.click('#recipe-btn');
await page.waitForSelector('#options-section:not(.hidden)', { timeout: 3000 });
console.log('✅ 7. 재료 추가 및 옵션 화면 이동');

// ── 7. 레시피 생성 ────────────────────────────
await page.click('#generate-btn');
console.log('⏳ 8. AI 레시피 생성 중 (채식 반영)...');
await page.waitForSelector('#recipes-section:not(.hidden)', { timeout: 90000 });
await page.waitForTimeout(400);
await page.screenshot({ path: shot('05-recipes') });
const names = await page.locator('.recipe-card__name').allTextContents();
console.log('✅ 8. 레시피 생성 완료:');
names.forEach((n,i) => console.log(`   ${i+1}. ${n}`));

// ── 8. 첫 번째 레시피 저장 ────────────────────
await page.locator('.btn-save').first().click();
await page.waitForTimeout(500);
const saveText = await page.locator('.btn-save').first().textContent();
await page.screenshot({ path: shot('06-saved') });
console.log('✅ 9. 레시피 저장:', saveText.trim());

// ── 9. 두 번째 레시피도 저장 ──────────────────
await page.locator('.btn-save').nth(1).click();
await page.waitForTimeout(500);
console.log('✅ 10. 두 번째 레시피도 저장');

// ── 10. 마이페이지 패널 열기 ──────────────────
await page.click('#mypage-btn');
await page.waitForSelector('#mypage-panel:not(.hidden)', { timeout: 3000 });
await page.waitForTimeout(600);
await page.screenshot({ path: shot('07-mypage') });
const count = await page.locator('.saved-card').count();
const mpMeta = await page.locator('#mp-meta').textContent();
console.log(`✅ 11. 마이페이지 열림: ${mpMeta} (카드 ${count}개)`);

// ── 11. 메모 입력 ─────────────────────────────
await page.locator('.saved-card__memo').first().fill('채식 레시피 최고! 다음엔 버섯 더 넣어볼 것');
await page.waitForTimeout(1000); // 자동저장 대기
console.log('✅ 12. 메모 입력 및 자동 저장');

// ── 12. 검색 기능 ─────────────────────────────
await page.fill('#mp-search', names[0].slice(0, 2));
await page.waitForTimeout(300);
await page.screenshot({ path: shot('08-search') });
const filtered = await page.locator('.saved-card').count();
console.log(`✅ 13. 검색 필터: "${names[0].slice(0,2)}" → ${filtered}개`);

// ── 13. 검색 초기화 ───────────────────────────
await page.fill('#mp-search', '');
await page.waitForTimeout(300);

// ── 14. 자세히 보기 ───────────────────────────
await page.locator('.btn-card-detail').first().click();
await page.waitForSelector('#modal-overlay:not(.hidden)', { timeout: 3000 });
await page.screenshot({ path: shot('09-detail-modal') });
console.log('✅ 14. 마이페이지에서 상세 모달 열기');
await page.click('#modal-close');
await page.waitForSelector('#modal-overlay', { state: 'hidden', timeout: 3000 });

// ── 15. 레시피 삭제 ───────────────────────────
const beforeCount = await page.locator('.saved-card').count();
await page.locator('.btn-card-delete').first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: shot('10-deleted') });
const afterCount = await page.locator('.saved-card').count();
console.log(`✅ 15. 레시피 삭제: ${beforeCount}개 → ${afterCount}개`);

// ── 16. 프로필 수정 ───────────────────────────
await page.click('#edit-profile-btn');
await page.waitForSelector('#profile-modal-overlay', { state: 'visible', timeout: 3000 });
await page.screenshot({ path: shot('11-edit-profile') });
console.log('✅ 16. 프로필 수정 모달 열기');
await page.fill('#profile-nickname', '냉장고마스터');
await page.click('#profile-save-btn');
await page.waitForSelector('#profile-modal-overlay', { state: 'hidden', timeout: 5000 });
const updatedName = await page.locator('#bar-name').textContent();
console.log(`✅ 17. 닉네임 수정: ${updatedName}`);

// ── 17. 최종 화면 ─────────────────────────────
await page.screenshot({ path: shot('12-final') });

// users.json 확인
const usersJson = JSON.parse(await readFile(join(__dirname, 'data/users.json'), 'utf8'));
const user = Object.values(usersJson.users)[0];
console.log(`\n📄 data/users.json 확인:`);
console.log(`   닉네임: ${user?.nickname}`);
console.log(`   저장된 레시피: ${user?.savedRecipes?.length}개`);
console.log(`   식이 제한: ${user?.preferences?.dietary?.join(', ')}`);

await browser.close();
console.log('\n🎉 Step 3 전체 테스트 완료!');
console.log('📸 스크린샷: s3-01 ~ s3-12.png');
