// ============================================================================
//  views.js  —  Kayitli Gorunumler (Saved Views).
//
//  Bir liste sayfasinin (navKey) o anki FILTRE + SUTUN + SATIR duzenini
//  isimlendirip kalici saklar. Frontend'deki sessionStorage tabanli gecici
//  filtre durumunun (useEntityFilters) aksine bu kayit KULLANICI bazlidir ve
//  oturum kapaninca kaybolmaz — kullanici ayni gorunumu her girisinde ayni
//  sekilde bulur.
//
//  Gorunum uc parcadan olusur:
//    filters   : { q, type, field, status, assignee, attrs } — useEntityFilters semasi
//                (V6: Bag matrisi gorunumu ayrica `matrix` = { preset, scope, rows, gaps, filters })
//    columns   : SIRALI [{ key, visible }] — hangi sutun gorunur ve hangi sirada
//    rowLayout : { pageSize, sortBy, sortDir } — satir duzeni
//
//  Sutun anahtarlari BURADA bir kara/beyaz listeye baglanmaz: sutun kumesi
//  projeye gore degisir (modular oznitelikler -> 'attr:<key>'), yeni bir
//  oznitelik eklendiginde backend'i degistirmek gerekmemelidir. Yalnizca
//  bicim (string + uzunluk + adet) dogrulanir. Siralama olcutu ise
//  sunucu tarafinda anlamli olacak sekilde sinirlanir (SORT_KEYS + attr:*).
//
//  PAYLASIM (ileriye donuk): scope='project' olan gorunumlerin userId'si
//  NULL'dur ve projedeki HERKES tarafindan gorulur. Su an yalnizca PM
//  olusturabilir/duzenleyebilir; ileride daha ince paylasim kurallari
//  (rol bazli, kisi bazli) bu alan uzerinden eklenebilir.
// ============================================================================

export const VIEW_SCOPES = ['user', 'project'];

// Siralama olcutleri: ana tablo kolonlari + modular oznitelikler ('attr:<key>').
// Son dördü doküman listesinin sütunlarıdır (frontend/src/utils/viewConfig.js ile aynı).
export const SORT_KEYS = [
  'text_id',
  'title',
  'type',
  'field',
  'status',
  'createdAt',
  'updatedAt',
  'ownerName',
  'componentName',
  'clearanceLevel',
  'versionLabel',
];

// Sayfa boyutu secenekleri. 0 => "tumu" (sayfalama kapali).
export const PAGE_SIZES = [10, 25, 50, 100, 200, 0];

export const DEFAULT_ROW_LAYOUT = { pageSize: 25, sortBy: 'text_id', sortDir: 'asc' };

export const EMPTY_FILTERS = { q: '', type: '', field: '', status: '', assignee: '', attrs: {} };

const MAX_COLUMNS = 60;
// V6: Bağ matrisinin sütun kataloğu (bağ tipleri x yön x alan + öznitelikler) liste tablolarından
// geniştir; kayıtlı matris görünümü 120 sütuna kadar saklar. Diğer sayfalar 60'ta kalır.
const MAX_COLUMNS_BY_NAV = Object.freeze({ 'link-matrix': 120 });

/** Bir sayfanın (navKey) kayıtlı görünümünde saklanabilecek en çok sütun sayısı. */
export function maxColumnsFor(navKey) {
  return typeof navKey === 'string' && Object.hasOwn(MAX_COLUMNS_BY_NAV, navKey)
    ? MAX_COLUMNS_BY_NAV[navKey]
    : MAX_COLUMNS;
}
const MAX_KEY_LEN = 80;
const MAX_NAME_LEN = 80;
// REQ-40/PERF-14: gorunum basina tek bir filtre nesnesi sinirsiz buyuyemez; sahip basina
// sayfa basina gorunum sayisi da sinirlidir.
const MAX_ATTR_FILTERS = 50;
const MAX_VIEWS_PER_NAV = 100;
// navKey: sabit sayfa anahtari ya da menu ogesi kimligi (uuid) — yalnizca guvenli karakterler.
const NAV_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;

const bad = (message, code, status = 400) => Object.assign(new Error(message), { status, code });

const selection = (v, max) =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .slice(0, 100)
            .map((x) => str(x, max))
            .filter(Boolean),
        ),
      ]
    : str(v, max);

const str = (v, max = 200) =>
  String(v ?? '')
    .replaceAll('\u0000', '') // NUL bayti PostgreSQL'e yazilamaz (REQ-18)
    .trim()
    .slice(0, max);

/** Istemciden gelen filtre nesnesini useEntityFilters semasina indirger. */
export function normalizeFilters(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const attrs = {};
  if (f.attrs && typeof f.attrs === 'object' && !Array.isArray(f.attrs)) {
    for (const [k, v] of Object.entries(f.attrs)) {
      if (Object.keys(attrs).length >= MAX_ATTR_FILTERS) break;
      const key = str(k, MAX_KEY_LEN);
      if (!key) continue;
      if (v === null || v === undefined || v === '') continue;
      attrs[key] = typeof v === 'boolean' || typeof v === 'number' ? v : selection(v, 500);
    }
  }
  const out = {
    q: str(f.q, 500),
    type: selection(f.type, 120),
    field: selection(f.field, 120),
    status: selection(f.status, 120),
    assignee: selection(f.assignee, 120),
    attrs,
  };
  // Adim 12 (sozlesme 19 §3.5): gelismis sorgu metni (queryLang.js). Geriye uyumlu:
  // yalniz gonderildiginde saklanir; eski gorunumlerin filtre nesnesi aynen kalir.
  const query = str(f.query, 2000);
  if (query) out.query = query;
  // Listeye özgü filtreler isteğe bağlıdır; eski görünüm biçimi değişmez.
  for (const key of ['testCaseId', 'requirementCode', 'cycleId']) {
    if (Object.hasOwn(f, key)) out[key] = str(f[key], 200);
  }
  // V6 "Bağ matrisi" (navKey 'link-matrix'): matris tanımı. Yalnız biçim burada; anahtarlar
  // yüklenirken matris kataloğuna göre yeniden doğrulanır (linkMatrixRoutes.js).
  const matrix = normalizeMatrixSpec(f.matrix);
  if (matrix) out.matrix = matrix;
  return out;
}

// `mine` kişi taşımaz: görünümü kim açarsa onun dokümanlarını gösterir (linkMatrixRoutes.js).
const MATRIX_SCOPE_FLAGS = ['includeDescendants', 'customer', 'requirementDocs', 'placedOnly', 'includeTests', 'mine'];
const MATRIX_LEVELS = ['user', 'system', 'subsystem', 'other'];
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const strList = (v, maxItems, maxLen) =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .slice(0, maxItems)
            .map((x) => str(x, maxLen))
            .filter(Boolean),
        ),
      ]
    : [];

/**
 * Kayıtlı matris görünümünün tanımı: { preset, scope, rows, gaps, filters }.
 * Bilinmeyen alanlar atılır; biçim dışı değer saklanmaz. Nesne değilse null (alan yazılmaz).
 */
export function normalizeMatrixSpec(raw) {
  if (!isPlain(raw)) return null;
  const out = {};
  const preset = str(raw.preset, MAX_KEY_LEN);
  if (preset) out.preset = preset;
  if (isPlain(raw.scope)) {
    const s = raw.scope;
    const scope = {};
    if (Array.isArray(s.documentIds)) scope.documentIds = strList(s.documentIds, 200, 80);
    for (const k of MATRIX_SCOPE_FLAGS) if (typeof s[k] === 'boolean') scope[k] = s[k];
    if (MATRIX_LEVELS.includes(s.level)) scope.level = s.level;
    const type = str(s.type, 120);
    if (type) scope.type = type;
    out.scope = scope;
  }
  if (raw.rows === 'item' || raw.rows === 'chain') out.rows = raw.rows;
  if (Array.isArray(raw.gaps)) out.gaps = strList(raw.gaps, 20, 40);
  if (isPlain(raw.filters)) {
    const f = raw.filters;
    const filters = {};
    const method = str(f.method, 4);
    if (method) filters.method = method;
    const statuses = Array.isArray(f.complianceStatus)
      ? strList(f.complianceStatus, 10, 40)
      : strList(str(f.complianceStatus, 200).split(','), 10, 40);
    if (statuses.length) filters.complianceStatus = statuses;
    const warning = str(f.warning, 60);
    if (warning) filters.warning = warning;
    const responsibleId = str(f.responsibleId, 80);
    if (responsibleId) filters.responsibleId = responsibleId;
    out.filters = filters;
  }
  return out;
}

/**
 * Sutun duzeni: SIRALI liste. Sira bilgisi ayri bir alanda degil, listedeki
 * sirada tasinir — tek dogruluk kaynagi. Ayni anahtar iki kez gelirse ilki
 * kazanir (istemci hatasi sessizce duzeltilir, gorunum bozulmaz).
 */
export function normalizeColumns(raw, max = MAX_COLUMNS) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const c of raw) {
    const key = typeof c === 'string' ? str(c, MAX_KEY_LEN) : str(c?.key, MAX_KEY_LEN);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, visible: typeof c === 'string' ? true : c?.visible !== false });
    if (out.length >= max) break;
  }
  return out;
}

/** Satir duzeni: sayfa boyutu + siralama olcutu/yonu. */
export function normalizeRowLayout(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const size = Number(r.pageSize);
  const sortBy = str(r.sortBy, MAX_KEY_LEN);
  const sortByOk = SORT_KEYS.includes(sortBy) || /^attr:[^\s]{1,60}$/.test(sortBy);
  return {
    pageSize: PAGE_SIZES.includes(size) ? size : DEFAULT_ROW_LAYOUT.pageSize,
    sortBy: sortByOk ? sortBy : DEFAULT_ROW_LAYOUT.sortBy,
    sortDir: r.sortDir === 'desc' ? 'desc' : 'asc',
  };
}

/** Olusturma/guncelleme govdesini dogrular ve saklanacak hale getirir. */
export function normalizeViewInput(body, { partial = false, navKey } = {}) {
  const b = body || {};
  const maxColumns = maxColumnsFor(navKey ?? b.navKey);
  const out = {};

  if (!partial || b.name !== undefined) {
    const name = str(b.name, MAX_NAME_LEN);
    if (!name) throw bad('Görünüm adı zorunludur.', 'INVALID_FIELD');
    out.name = name;
  }
  if (!partial || b.filters !== undefined) out.filters = normalizeFilters(b.filters);
  if (!partial || b.columns !== undefined) out.columns = normalizeColumns(b.columns, maxColumns);
  if (!partial || b.rowLayout !== undefined) out.rowLayout = normalizeRowLayout(b.rowLayout);
  if (b.scope !== undefined) {
    if (!VIEW_SCOPES.includes(b.scope)) throw bad('Görünüm kapsamı geçersiz.', 'INVALID_FIELD');
    out.scope = b.scope;
  }
  return out;
}

// --- Faz 3: eski test durum filtresi degerleri ---------------------------------
//  K7 ile test listesi DOGRULAMA hukmuyle (verificationStatus) filtrelenir. Eski
//  gorunumlerde saklanan TestCase.status degerleri ('Approved'/'Rejected') artik
//  hicbir satirla eslesmez; okumada 'Passed'/'Failed'e cevrilir ve kayda TEMBEL
//  yazilir (bir sonraki okumada tekrar cevrilmez -> idempotent). Gereksinim
//  sayfalarinin status filtresine DOKUNULMAZ (orada Approved/Rejected gecerli).
export const LEGACY_TEST_STATUS_MAP = Object.freeze({ Approved: 'Passed', Rejected: 'Failed' });

/** filters.status icindeki eski degerleri cevirir; degisiklik yoksa ayni nesne. */
export function translateLegacyTestStatus(filters) {
  const f = filters && typeof filters === 'object' && !Array.isArray(filters) ? filters : null;
  if (!f || f.status == null || f.status === '') return { filters, changed: false };
  const map = (v) => (typeof v === 'string' && LEGACY_TEST_STATUS_MAP[v]) || v;
  let status;
  if (Array.isArray(f.status)) status = [...new Set(f.status.map(map))];
  else status = map(f.status);
  const changed = JSON.stringify(status) !== JSON.stringify(f.status);
  return changed ? { filters: { ...f, status }, changed } : { filters, changed: false };
}

/** Verilen navKey'lerden TEST sayfasina ait olanlar (sabit 'test-*' + ozel menu ogeleri). */
export async function testNavKeys(prisma, projectId, navKeys) {
  const keys = [...new Set(navKeys.filter(Boolean))];
  const out = new Set(keys.filter((k) => k.startsWith('test-')));
  const rest = keys.filter((k) => !out.has(k));
  if (rest.length) {
    const items = await prisma.navItem.findMany({
      where: { projectId, id: { in: rest }, pageKey: { startsWith: 'test-' } },
      select: { id: true },
    });
    for (const i of items) out.add(i.id);
  }
  return out;
}

async function upgradeLegacyViews(prisma, projectId, views) {
  const candidates = views.filter((v) => translateLegacyTestStatus(v.filters).changed);
  if (!candidates.length) return views;
  const testKeys = await testNavKeys(
    prisma,
    projectId,
    candidates.map((v) => v.navKey),
  );
  const fixed = new Map();
  for (const v of candidates) {
    if (!testKeys.has(v.navKey)) continue;
    const { filters } = translateLegacyTestStatus(v.filters);
    // Tembel kalici gecis: updatedAt'i bozmamak icin yalniz filters yazilir.
    await prisma.savedView.updateMany({ where: { id: v.id }, data: { filters } });
    fixed.set(v.id, { ...v, filters });
  }
  return views.map((v) => fixed.get(v.id) || v);
}

/**
 * Tek seferlik/idempotent toplu gecis (acilista calistirilabilir): tum
 * projelerdeki test sayfasi gorunumlerinin eski durum degerlerini cevirir.
 * @returns {Promise<number>} guncellenen gorunum sayisi
 */
export async function migrateLegacyTestStatusFilters(prisma) {
  const rows = await prisma.savedView.findMany({ select: { id: true, projectId: true, navKey: true, filters: true } });
  const byProject = new Map();
  for (const r of rows) {
    if (!translateLegacyTestStatus(r.filters).changed) continue;
    if (!byProject.has(r.projectId)) byProject.set(r.projectId, []);
    byProject.get(r.projectId).push(r);
  }
  let n = 0;
  for (const [projectId, list] of byProject) {
    const before = list.map((v) => v.filters);
    const after = await upgradeLegacyViews(prisma, projectId, list);
    n += after.filter((v, i) => v.filters !== before[i]).length;
  }
  return n;
}

/** Yazma yolunda (create/update): test sayfasi ise eski degerleri cevir. */
async function translateOnWrite(prisma, projectId, navKey, filters) {
  if (!filters || !translateLegacyTestStatus(filters).changed) return filters;
  const keys = await testNavKeys(prisma, projectId, [navKey]);
  return keys.has(navKey) ? translateLegacyTestStatus(filters).filters : filters;
}

/**
 * Bir kullanicinin bir projede GOREBILECEGI gorunumler: kendi kisisel
 * gorunumleri + proje geneli (paylasilan) gorunumler. navKey verilirse
 * yalnizca o sayfaninkiler doner.
 */
export async function listViews(prisma, projectId, userId, navKey) {
  const where = {
    projectId,
    OR: [{ userId }, { scope: 'project' }],
  };
  if (navKey) where.navKey = str(navKey, MAX_KEY_LEN);
  const views = await prisma.savedView.findMany({
    where,
    orderBy: [{ navKey: 'asc' }, { isDefault: 'desc' }, { name: 'asc' }],
  });
  return upgradeLegacyViews(prisma, projectId, views);
}

/** Ayni sahip + sayfa icinde ayni ada sahip ikinci bir gorunum olamaz. */
async function assertNameFree(prisma, { projectId, userId, navKey, name, scope, exceptId = null }) {
  const existing = await prisma.savedView.findFirst({
    where: {
      projectId,
      navKey,
      name,
      ...(scope === 'project' ? { scope: 'project' } : { userId }),
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (existing) throw bad('Bu adda bir görünüm zaten var.', 'VIEW_NAME_EXISTS', 409);
}

export async function createView(prisma, { projectId, userId, isPM, navKey, body }) {
  const key = str(navKey || body?.navKey, MAX_KEY_LEN);
  if (!key) throw bad('Sayfa anahtarı (navKey) zorunludur.', 'INVALID_FIELD');
  if (!NAV_KEY_RE.test(key)) throw bad('Sayfa anahtarı (navKey) geçersiz.', 'INVALID_FIELD');
  const payload = normalizeViewInput(body, { navKey: key });
  payload.filters = await translateOnWrite(prisma, projectId, key, payload.filters);
  const scope = payload.scope || 'user';
  if (scope === 'project' && !isPM)
    throw bad('Proje genelinde görünüm oluşturma yetkiniz yok.', 'PERMISSION_DENIED', 403);
  await assertNameFree(prisma, { projectId, userId, navKey: key, name: payload.name, scope });
  const owned = await prisma.savedView.count({
    where: { projectId, navKey: key, ...(scope === 'project' ? { scope: 'project' } : { userId }) },
  });
  if (owned >= MAX_VIEWS_PER_NAV)
    throw bad(`Bir sayfa için en fazla ${MAX_VIEWS_PER_NAV} görünüm kaydedilebilir.`, 'VIEW_LIMIT_REACHED', 409);

  const created = await prisma.savedView.create({
    data: {
      projectId,
      // Proje geneli gorunum kisiye ait degildir (userId NULL).
      userId: scope === 'project' ? null : userId,
      navKey: key,
      scope,
      name: payload.name,
      filters: payload.filters,
      columns: payload.columns,
      rowLayout: payload.rowLayout,
    },
  });
  // Ilk gorunum dogrudan varsayilan olsun — kullanici ayrica isaretlemek
  // zorunda kalmasin (sayfa acilisinda hemen ise yarar).
  if (body?.isDefault) return setDefaultView(prisma, { projectId, userId, isPM, id: created.id });
  return created;
}

/** Yazma yetkisi: kisisel gorunum yalnizca sahibinin, proje geneli PM'in. */
export async function loadWritable(prisma, { projectId, userId, isPM, id }) {
  const view = await prisma.savedView.findFirst({ where: { id, projectId } });
  if (!view) throw bad('Görünüm bulunamadı.', 'NOT_FOUND', 404);
  if (view.scope === 'project') {
    if (!isPM) throw bad('Proje genelindeki görünümü değiştirme yetkiniz yok.', 'PERMISSION_DENIED', 403);
  } else if (view.userId !== userId) {
    throw bad('Bu görünüm size ait değil.', 'PERMISSION_DENIED', 403);
  }
  return view;
}

export async function updateView(prisma, { projectId, userId, isPM, id, body }) {
  const view = await loadWritable(prisma, { projectId, userId, isPM, id });
  const payload = normalizeViewInput(body, { partial: true, navKey: view.navKey });
  if (payload.filters) payload.filters = await translateOnWrite(prisma, projectId, view.navKey, payload.filters);
  if (payload.scope && payload.scope !== view.scope) {
    // Kapsam degisimi paylasim semantigini degistirir; PM'e ozel.
    if (!isPM) throw bad('Görünüm kapsamını değiştirme yetkiniz yok.', 'PERMISSION_DENIED', 403);
  }
  const scope = payload.scope || view.scope;
  if (payload.name) {
    await assertNameFree(prisma, {
      projectId,
      userId,
      navKey: view.navKey,
      name: payload.name,
      scope,
      exceptId: view.id,
    });
  }
  const data = { ...payload };
  if (payload.scope) data.userId = scope === 'project' ? null : userId;
  const updated = await prisma.savedView.update({ where: { id: view.id }, data });
  if (body?.isDefault === true) return setDefaultView(prisma, { projectId, userId, isPM, id: view.id });
  if (body?.isDefault === false && updated.isDefault)
    return prisma.savedView.update({ where: { id: view.id }, data: { isDefault: false } });
  return updated;
}

export async function deleteView(prisma, { projectId, userId, isPM, id }) {
  const view = await loadWritable(prisma, { projectId, userId, isPM, id });
  await prisma.savedView.delete({ where: { id: view.id } });
  return { ok: true, id: view.id };
}

/**
 * Varsayilan isaretleme: ayni (proje, sahip, navKey) ucgeninde EN FAZLA BIR
 * varsayilan olur — once digerleri temizlenir, sonra bu isaretlenir.
 * Kisisel ve proje geneli varsayilanlar AYRI kovalardir; sayfa acilisinda
 * kisisel varsayilan onceliklidir (frontend kurali).
 */
export async function setDefaultView(prisma, { projectId, userId, isPM, id }) {
  const view = await loadWritable(prisma, { projectId, userId, isPM, id });
  const bucket = view.scope === 'project' ? { scope: 'project' } : { userId: view.userId, scope: 'user' };
  await prisma.savedView.updateMany({
    where: { projectId, navKey: view.navKey, isDefault: true, ...bucket },
    data: { isDefault: false },
  });
  return prisma.savedView.update({ where: { id: view.id }, data: { isDefault: true } });
}
