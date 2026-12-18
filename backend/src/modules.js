// Modül anahtarları izinlerle uyumlu kalır. Maddeler dokümanlarda gruplanır.
import { REQ_TYPE, TEST_TYPE } from './constants.js';
import { componentKeyOf, currentModel } from './dataModel.js';
import { NAV_PAGE_KEYS } from './navDefaults.js';

const bad = (message, code) => Object.assign(new Error(message), { status: 400, code });

/** Baseline kapsami: tum proje mi, secili modul(ler) mi. */
export const SCOPE = { PROJECT: 'project', MODULE: 'module' };

/**
 * Modul tanimlari. `entityType` + `types` bir kaydin bu modulde olup
 * olmadigini belirler; `types: null` (sozluk) o tipteki TUM kayitlar demektir.
 * Etiketler yalnizca audit/denetim metinleri icindir — arayuz kendi i18n
 * sozlugunu kullanir.
 */
export const MODULE_DEFS = {
  'req-system': { key: 'req-system', entityType: 'requirement', types: [REQ_TYPE.GENERIC], label: 'Gereksinimler' },
  'test-system': { key: 'test-system', entityType: 'testcase', types: [TEST_TYPE.GENERIC], label: 'Testler' },
  glossary: { key: 'glossary', entityType: 'glossary', types: null, label: 'Sozluk' },
};

/** Gecerli modul anahtarlari — menu sayfa anahtarlariyla BIREBIR ayni. */
export const MODULE_KEYS = NAV_PAGE_KEYS.filter((key) => MODULE_DEFS[key]);

export const isValidModuleKey = (key) => Object.hasOwn(MODULE_DEFS, key);

export const moduleLabel = (key) => MODULE_DEFS[key]?.label || key;

/**
 * Bir kaydin hangi modulde oldugu.
 * @param {'requirement'|'testcase'|'glossary'} entityType
 * @param {string} [type] gereksinim/test tipi (sozlukte kullanilmaz)
 * @returns {string|null} modul anahtari; modulsuz varliklar icin null
 */
export function moduleKeyOf(entityType, type, model = currentModel()) {
  if (entityType === 'glossary') return 'glossary';
  // 1b: ozel tipin modulu = izin bileseni (ItemType.permissionComponent).
  if (entityType === 'requirement' || entityType === 'testcase') return componentKeyOf(entityType, type, model);
  return null;
}

/**
 * Istekten kapsam okur ve dogrular.
 *
 *   { scope: 'project' }                        -> tum proje (modules = null)
 *   { scope: 'module', modules: ['req-system'] } -> tek modul
 *   { modules: [...] }                           -> scope kendiliginden 'module'
 *
 * Modul listesi SIRALI ve TEKILDIR: ayni kapsam her zaman ayni sekilde
 * yazilsin ki iki baseline'in kapsami karsilastirilabilsin.
 *
 * @returns {{scope: string, modules: string[]|null}}
 */
export function normalizeScope(body = {}) {
  const raw = body.modules ?? body.moduleKeys ?? null;
  const wantsModule = body.scope === SCOPE.MODULE || (body.scope == null && Array.isArray(raw) && raw.length > 0);
  if (!wantsModule) {
    if (body.scope != null && body.scope !== SCOPE.PROJECT)
      throw bad(`Kapsam geçersiz: ${body.scope}.`, 'INVALID_BASELINE_SCOPE');
    return { scope: SCOPE.PROJECT, modules: null };
  }

  const list = Array.isArray(raw) ? raw.map((m) => String(m).trim()).filter(Boolean) : [];
  if (list.length === 0) throw bad('Modül kapsamı için en az bir modül seçin.', 'BASELINE_MODULE_REQUIRED');
  for (const key of list) {
    if (!isValidModuleKey(key)) throw bad(`Modül geçersiz: ${key}.`, 'INVALID_BASELINE_MODULE');
  }
  const unique = MODULE_KEYS.filter((key) => list.includes(key));
  // Tum moduller secildiyse bu zaten proje kapsamidir; kapsami boylece tek
  // bir bicimde saklariz (iki farkli gosterim ayni seyi anlatmasin).
  if (unique.length === MODULE_KEYS.length) return { scope: SCOPE.PROJECT, modules: null };
  return { scope: SCOPE.MODULE, modules: unique };
}

/**
 * Kapsam testi: `modules` null ise her sey kapsamdadir.
 * @param {string[]|null} modules
 */
export function scopeMatcher(modules) {
  if (!modules || modules.length === 0) return () => true;
  const set = new Set(modules);
  return (entityType, type) => {
    const key = moduleKeyOf(entityType, type);
    return key != null && set.has(key);
  };
}

const AUDIT_MODULE_LABELS = new Map([
  ['req-user', 'Kullanıcı Gereksinimleri'],
  ['glossary', 'Sözlük'],
]);

/** Kapsamin insan tarafindan okunabilir ozeti (audit mesajlari icin). */
export function scopeSummary(scope, modules) {
  if (scope !== SCOPE.MODULE || !modules?.length) return 'tüm proje';
  return modules.map((key) => AUDIT_MODULE_LABELS.get(key) || moduleLabel(key)).join(', ');
}

/**
 * Kapsam test kayitlarini (dolayisiyla TestRun kanitlarini) icerir mi?
 * `modules` null ise kapsam tum projedir.
 */
export function scopeIncludesTests(modules) {
  if (!modules || modules.length === 0) return true;
  return modules.some((key) => MODULE_DEFS[key]?.entityType === 'testcase');
}
