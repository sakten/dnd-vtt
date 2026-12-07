import { S } from './state.mjs';
import { check } from '../lib/check.mjs';
import { errors, attachErrorLog, findButton, waitFor } from '../lib/e2e-helpers.mjs';

const n3 = await S.page3.$$('[data-testid="admin-card"] input[type=text]');
await n3[0].type('Третий');
const createBtn3 = await findButton(S.page3, '[data-testid="join-actions"] button', 'Создать новую игру');
await createBtn3.click();
await S.page3.waitForSelector('[data-testid="table-screen"]');
const codeY = await S.page3.evaluate(() => window.__vtt.getState().roomCode);
const page3Role = await S.page3.evaluate(() => window.__vtt.getState().role);
check(page3Role === 'dm', 'создание из страницы ведущего даёт роль DM');
await S.ctx3.close();

await S.page2.goto(`${S.BASE}?room=${codeY}`, { waitUntil: 'domcontentloaded' });
await S.page2.waitForSelector('[data-testid="join-card"]');
const p2Inputs = await S.page2.$$('[data-testid="join-card"] input');
if (!(await p2Inputs[0].evaluate((el) => el.value.trim()))) await p2Inputs[0].type('Второй');
const joinBtn2 = await findButton(S.page2, '[data-testid="join-actions"] button.primary', 'Войти');
await joinBtn2.click();
await S.page2.waitForSelector('[data-testid="table-screen"]');
const joinedCode = await S.page2.evaluate(() => window.__vtt.getState().roomCode);
check(joinedCode === codeY, `инвайт-ссылка предзаполняет код комнаты (перешёл в ${joinedCode})`);

await S.page2.goto(S.BASE, { waitUntil: 'domcontentloaded' });
await S.page2.waitForSelector('[data-testid="join-card"]');

const deadImageUrl = await S.page.evaluate(() => {
  const s = window.__vtt.getState();
  return s.scene.maps.find((m) => m.id === s.viewMapId)?.url ?? '';
});
await S.page.evaluate(
  (imageUrl) =>
    window.__vtt.getState().addLibraryItem({
      name: 'Мертвец-Е2Е',
      imageUrl,
      cells: 1,
      round: false,
      description: '',
      initiativeBonus: '',
      ac: '10',
      hpMax: '10',
    }),
  deadImageUrl
);
await S.page.waitForFunction(() => window.__vtt.getState().library.some((i) => i.name === 'Мертвец-Е2Е'));
const deadLibId = await S.page.evaluate(
  () => window.__vtt.getState().library.find((i) => i.name === 'Мертвец-Е2Е').id
);
await S.page.evaluate((id) => window.__vtt.getState().addTokenAt(id, 120, 120), deadLibId);
await S.page.waitForFunction(
  (id) => window.__vtt.getState().scene.maps.some((m) => m.tokens.some((t) => t.libraryItemId === id)),
  {},
  deadLibId
);
const deadTokenId = await S.page.evaluate((id) => {
  for (const m of window.__vtt.getState().scene.maps) {
    for (const t of m.tokens) if (t.libraryItemId === id) return t.id;
  }
  return null;
}, deadLibId);
await S.page.evaluate((id) => window.__vtt.getState().setTokenFields(id, { hpCurrent: 0 }), deadTokenId);
await S.page.waitForFunction(
  (id) => window.__vtt.getState().scene.maps.some((m) => m.tokens.some((t) => t.id === id && t.hpCurrent === 0)),
  {},
  deadTokenId
);

const dmPlayerId = await S.page.evaluate(() => localStorage.getItem('vtt-player'));
const dmName = await S.page.evaluate(() => localStorage.getItem('vtt-name'));
const ctx5 = await S.browser.createBrowserContext();
const page5 = await ctx5.newPage();
await page5.setViewport({ width: 1200, height: 800 });
await attachErrorLog(page5, 'INVITE');
await page5.evaluateOnNewDocument(
  ({ id, name }) => {
    localStorage.setItem('vtt-player', id);
    localStorage.setItem('vtt-name', name);
  },
  { id: dmPlayerId, name: dmName }
);
await page5.goto(`${S.BASE}?room=${S.code}`, { waitUntil: 'domcontentloaded' });
await page5.waitForSelector('[data-testid="join-card"]');
const p5Inputs = await page5.$$('[data-testid="join-card"] input');
if (!(await p5Inputs[0].evaluate((el) => el.value.trim()))) await p5Inputs[0].type(dmName || 'Третий');
const joinBtn5 = await findButton(page5, '[data-testid="join-actions"] button.primary', 'Войти');
await joinBtn5.click();
await page5.waitForSelector('[data-testid="table-screen"]');
await waitFor(page5, () => window.__vtt && window.__vtt.getState().role === 'dm' && document.querySelectorAll('canvas').length > 0, 8000);
const inviteState = await page5.evaluate(() => ({
  role: window.__vtt.getState().role,
  hasDead: window.__vtt.getState().scene.maps.some((m) => m.tokens.some((t) => t.hpCurrent === 0)),
}));
const inviteCanvases = await page5.$$eval('canvas', (els) => els.length);
check(inviteState.role === 'dm', 'вход по инвайт-ссылке с сохранённым аккаунтом даёт роль DM');
check(inviteState.hasDead && inviteCanvases > 0, 'стол с мёртвым токеном отрисовался при автовходе');
await ctx5.close();

const ctx4 = await S.browser.createBrowserContext();
const page4 = await ctx4.newPage();
await page4.setViewport({ width: 1200, height: 800 });
await page4.goto(`${S.BASE}?admin=1`, { waitUntil: 'domcontentloaded' });
await page4.waitForSelector('[data-testid="admin-room"]');
const roomsBefore = await page4.$$eval('[data-testid="admin-room"]', (els) => els.length);
let targetRow = null;
for (const row of await page4.$$('[data-testid="admin-room"]')) {
  const t = await row.$eval('[data-testid="admin-room-code"]', (el) => el.textContent);
  if (t === codeY) {
    targetRow = row;
    break;
  }
}
check(!!targetRow, 'нашлась строка собственной тестовой комнаты для проверки удаления');
const nameEl = await targetRow.$('[data-testid="admin-room-name"]');
await nameEl.evaluate((el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
await page4.waitForSelector('[data-testid="admin-room-name-input"]');
await page4.evaluate(() => {
  const el = document.querySelector('[data-testid="admin-room-name-input"]');
  el.focus();
  el.value = '';
});
await page4.keyboard.type('Переименовано', { delay: 30 });
await page4.keyboard.press('Enter');
await waitFor(page4, () => !document.querySelector('[data-testid="admin-room-name-input"]'));
const renamedList = await page4.evaluate(
  () =>
    new Promise((resolve) =>
      window.__vtt.getState().socket.emit('admin:list', { adminToken: '' }, (res) => resolve(res))
    )
);
check(
  renamedList.rooms.some((r) => r.code === codeY && r.name === 'Переименовано'),
  'двойной клик по имени переименовывает комнату'
);
await targetRow.$eval('button.danger', (el) => el.click());
await page4.waitForSelector('[data-testid="modal"]');
const confirmDeleteBtn = await findButton(page4, '[data-testid="modal"] button', 'Удалить');
await confirmDeleteBtn.click();
await page4.waitForFunction((n) => document.querySelectorAll('[data-testid="admin-room"]').length === n - 1, {}, roomsBefore);
const roomsAfter = await page4.$$eval('[data-testid="admin-room"]', (els) => els.length);
check(roomsAfter === roomsBefore - 1, `удаление комнаты с подтверждением работает (${roomsBefore} -> ${roomsAfter})`);

await page4.evaluate(
  (c) =>
    new Promise((resolve) =>
      window.__vtt.getState().socket.emit('admin:delete', { adminToken: '', code: c }, () => resolve(true))
    ),
  S.code
);
const refreshBtn = await findButton(page4, '[data-testid="join-actions"] button', 'Обновить');
await refreshBtn.click();
await page4.waitForFunction((n) => document.querySelectorAll('[data-testid="admin-room"]').length === n - 2, {}, roomsBefore);
const roomsFinal = await page4.$$eval('[data-testid="admin-room"]', (els) => els.length);
check(roomsFinal === roomsBefore - 2, `тестовые комнаты удалены после теста (${roomsBefore} -> ${roomsFinal})`);
await ctx4.close();

const realErrors = errors.filter((e) => !e.includes('403'));
check(realErrors.length === 0, `нет ошибок в консоли браузера${realErrors.length ? ': ' + realErrors.join(' | ') : ''}`);

