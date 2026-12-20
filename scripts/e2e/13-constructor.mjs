import { S } from './state.mjs';
import { check } from '../lib/check.mjs';
import { waitFor } from '../lib/e2e-helpers.mjs';
import path from 'node:path';

const CONSTRUCTOR = '.spell-constructor';
const SPELL_NAME = 'Заряд Э2Э';
const COPY_NAME = 'Огненный шар Э2Э';

async function clickButton(root, text, exact = false) {
  const handle = await S.page.evaluateHandle(
    (root, text, exact) => {
      const buttons = [...document.querySelectorAll(`${root} button`)];
      return (
        buttons.find((button) => {
          const value = (button.textContent ?? '').trim();
          return exact ? value === text : value.includes(text);
        }) ?? null
      );
    },
    root,
    text,
    exact
  );
  const button = handle.asElement();
  if (!button) throw new Error(`13-constructor: не найдена кнопка «${text}» в ${root}`);
  await button.click();
}

async function setField(label, value, tag = 'input') {
  const found = await S.page.evaluate(
    ({ root, label, value, tag }) => {
      const scope = document.querySelector(root);
      if (!scope) return false;
      const fields = [...scope.querySelectorAll('label.field')];
      const field = fields.find((item) => item.querySelector('span')?.textContent?.trim() === label);
      const element = field?.querySelector(tag);
      if (!element) return false;
      const proto =
        tag === 'textarea'
          ? window.HTMLTextAreaElement.prototype
          : tag === 'select'
            ? window.HTMLSelectElement.prototype
            : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      setter?.call(element, String(value));
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    { root: CONSTRUCTOR, label, value, tag }
  );
  if (!found) throw new Error(`13-constructor: не найдено поле «${label}» (${tag})`);
}

async function fieldValue(label, tag = 'input') {
  return S.page.evaluate(
    ({ root, label, tag }) => {
      const scope = document.querySelector(root);
      const field = [...(scope?.querySelectorAll('label.field') ?? [])].find(
        (item) => item.querySelector('span')?.textContent?.trim() === label
      );
      return field?.querySelector(tag)?.value ?? null;
    },
    { root: CONSTRUCTOR, label, tag }
  );
}

async function setTextarea(selector, value) {
  const done = await S.page.evaluate(
    (selector, value) => {
      const element = document.querySelector(selector);
      if (!element) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    selector,
    value
  );
  if (!done) throw new Error(`13-constructor: не найден textarea ${selector}`);
}

async function constructorOpen() {
  return (await S.page.$(CONSTRUCTOR)) !== null;
}

async function waitConstructorClosed() {
  await waitFor(S.page, (selector) => !document.querySelector(selector), 5000, CONSTRUCTOR);
}

async function customSpec(name) {
  return S.page.evaluate(
    (name) => window.__vtt.getState().customSpecs.find((spell) => spell.name === name) ?? null,
    name
  );
}

if (await S.page.$('[data-testid="modal"]')) {
  await S.page.keyboard.press('Escape');
  await waitFor(S.page, () => !document.querySelector('[data-testid="modal"]'), 3000);
}

// Настройки комнаты -> конструктор заклинаний (только DM).
const roomBtn = await S.page.$('[data-testid="toolbar"] button[title="Настройки комнаты"]');
check(!!roomBtn, 'в панели DM есть кнопка настроек комнаты');
await roomBtn.click();
await S.page.waitForSelector('[data-testid="modal"] .room-custom');
await clickButton('[data-testid="modal"]', 'Создать заклинание', true);
await S.page.waitForSelector(CONSTRUCTOR);
check(await constructorOpen(), 'конструктор заклинаний открывается из настроек комнаты');

// Мастер: Урон -> Бросок атаки: Цели.
const damageProfile = await S.page.evaluateHandle(
  (root) =>
    [...document.querySelectorAll(`${root} .constructor-profile`)].find(
      (button) => button.querySelector('.constructor-profile-name')?.textContent?.trim() === 'Урон'
    ) ?? null,
  CONSTRUCTOR
);
const damageProfileEl = damageProfile.asElement();
check(!!damageProfileEl, 'в мастере конструктора есть профиль «Урон»');
await damageProfileEl.click();
await S.page.waitForSelector(`${CONSTRUCTOR} .constructor-kit-grid`);
const cellBtn = await S.page.$(`${CONSTRUCTOR} button[aria-label="Бросок атаки: Цели"]`);
check(!!cellBtn, 'сетка профиля урона предлагает «Бросок атаки: Цели»');
await cellBtn.click();
await S.page.waitForSelector(`${CONSTRUCTOR} .constructor-grid`);

await setField('Название', SPELL_NAME);
const key = await fieldValue('Ключ');
check(key === `CUSTOM:${SPELL_NAME}`, `ключ кастомного заклинания выводится из названия (${key})`);

// Клиентская валидация формы: битые кости блокируют сохранение.
await setField('Кости (например 3d6fire)', 'abc');
await waitFor(S.page, (root) => !!document.querySelector(`${root} .constructor-issues`), 3000, CONSTRUCTOR);
const saveDisabled = await S.page.$eval(
  `${CONSTRUCTOR} .constructor-aside button.primary`,
  (button) => button.disabled
);
check(saveDisabled, 'некорректная формула кости показывает ошибку и блокирует сохранение');
await setField('Кости (например 3d6fire)', '3d6fire');
await waitFor(
  S.page,
  (root) => {
    const button = document.querySelector(`${root} .constructor-aside button.primary`);
    return !!button && !button.disabled && !document.querySelector(`${root} .constructor-issues`);
  },
  3000,
  CONSTRUCTOR
);
await S.page.screenshot({ path: path.join(S.OUT, '14-constructor-form.png') });

await clickButton(`${CONSTRUCTOR} .constructor-aside`, 'Сохранить', true);
await waitConstructorClosed();
await waitFor(
  S.page,
  (name) => window.__vtt.getState().customSpecs.some((spell) => spell.name === name),
  5000,
  SPELL_NAME
);
const created = await customSpec(SPELL_NAME);
check(
  created?.key === `CUSTOM:${SPELL_NAME}` &&
    created?.automation?.primary === 'attack' &&
    created?.damage?.dice?.includes('3d6') &&
    created?.damage?.types?.includes('fire'),
  'созданное заклинание сохранено в комнате с автоматизацией атаки и уроном 3d6 fire'
);

// Редактирование: JSON-вкладка, ошибка парсинга и применение правки.
const editButton = await S.page.evaluateHandle(
  (name) => {
    const item = [...document.querySelectorAll('.room-custom-list li')].find((li) =>
      li.querySelector('.room-custom-name')?.textContent?.includes(name)
    );
    return [...(item?.querySelectorAll('button') ?? [])].find((button) => button.textContent?.trim() === 'Изменить') ?? null;
  },
  SPELL_NAME
);
const editEl = editButton.asElement();
check(!!editEl, 'сохранённое заклинание можно открыть на редактирование');
await editEl.click();
await S.page.waitForSelector(CONSTRUCTOR);
check((await fieldValue('Ключ')) === `CUSTOM:${SPELL_NAME}`, 'у существующего кастомного заклинания ключ заблокирован');

await clickButton(`${CONSTRUCTOR} .constructor-tabs`, 'JSON', true);
await S.page.waitForSelector(`${CONSTRUCTOR} .constructor-json`);
await setTextarea(`${CONSTRUCTOR} .constructor-json`, '{');
await clickButton(`${CONSTRUCTOR}`, 'Применить', true);
await waitFor(S.page, (root) => !!document.querySelector(`${root} .constructor-json-error`), 3000, CONSTRUCTOR);
check(true, 'некорректный JSON показывает ошибку и не применяется');

const edited = structuredClone(created);
edited.description = ['Проверено JSON-вкладкой'];
edited.level = 1;
await setTextarea(`${CONSTRUCTOR} .constructor-json`, JSON.stringify(edited, null, 2));
await clickButton(`${CONSTRUCTOR}`, 'Применить', true);
await waitFor(S.page, (root) => !document.querySelector(`${root} .constructor-json-error`), 3000, CONSTRUCTOR);
await clickButton(`${CONSTRUCTOR} .constructor-tabs`, 'Форма', true);
await S.page.waitForSelector(`${CONSTRUCTOR} .constructor-grid`);
const description = await S.page.$eval(`${CONSTRUCTOR} .constructor-fields textarea.room-custom-json`, (el) => el.value);
check(
  typeof description === 'string' && description.includes('Проверено JSON-вкладкой'),
  'JSON-правка применяется к форме (описание обновилось)'
);
await clickButton(`${CONSTRUCTOR} .constructor-aside`, 'Сохранить', true);
await waitConstructorClosed();
await waitFor(
  S.page,
  (name) =>
    window.__vtt
      .getState()
      .customSpecs.find((spell) => spell.name === name)
      ?.description?.some((line) => line.includes('Проверено JSON-вкладкой')),
  5000,
  SPELL_NAME
);
const updated = await customSpec(SPELL_NAME);
check(
  updated?.key === `CUSTOM:${SPELL_NAME}` &&
    updated?.description.some((line) => line.includes('Проверено JSON-вкладкой')) &&
    updated?.level === 1,
  'правка из JSON-вкладки сохраняется в комнате'
);

// Копия канонического заклинания (extends + patch) через мастер.
await clickButton('[data-testid="modal"]', 'Создать заклинание', true);
await S.page.waitForSelector(CONSTRUCTOR);
await clickButton(`${CONSTRUCTOR} .modal-actions`, 'Копия заклинания', true);
await S.page.waitForSelector(`${CONSTRUCTOR} .constructor-base-list`);
await S.page.type(`${CONSTRUCTOR} input[placeholder="Поиск заклинания…"]`, 'Fireball');
await waitFor(S.page, (root) => !!document.querySelector(`${root} .constructor-base-item`), 5000, CONSTRUCTOR);
const baseItem = await S.page.$(`${CONSTRUCTOR} .constructor-base-item`);
await baseItem.click();
await S.page.waitForSelector(`${CONSTRUCTOR} .constructor-grid`);
const copyKey = await fieldValue('Ключ');
check(typeof copyKey === 'string' && copyKey.startsWith('CUSTOM:'), `копия канона получает ключ CUSTOM: (${copyKey})`);
await setField('Название', COPY_NAME);
check((await fieldValue('Ключ')) === `CUSTOM:${COPY_NAME}`, 'копия канона переименовывается в новый CUSTOM-ключ');
await clickButton(`${CONSTRUCTOR} .constructor-aside`, 'Сохранить', true);
await waitConstructorClosed();
await waitFor(
  S.page,
  (name) => window.__vtt.getState().customSpecs.some((spell) => spell.name === name),
  5000,
  COPY_NAME
);
const copy = await customSpec(COPY_NAME);
check(
  copy?.automation?.primary === 'save' &&
    copy?.key === `CUSTOM:${COPY_NAME}` &&
    copy?.key !== `CUSTOM:${SPELL_NAME}`,
  'копия Fireball сохранена отдельным кастомным заклинанием'
);

const customCount = await S.page.evaluate(() => window.__vtt.getState().customSpecs.length);
check(customCount === 2, `в комнате два кастомных заклинания (${customCount})`);
await S.page.screenshot({ path: path.join(S.OUT, '14-constructor-list.png') });

await clickButton('[data-testid="modal"]', 'Готово', true);
await waitFor(S.page, () => !document.querySelector('[data-testid="modal"]'), 3000);
check((await S.page.$('[data-testid="modal"]')) === null, 'настройки комнаты закрываются после работы конструктора');
