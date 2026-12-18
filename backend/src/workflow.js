// ============================================================================
//  workflow.js — 5b (IP-5.1): yapilandirilabilir yasam dongusu, SAF cekirdek
//  (sozlesme denetim/yol-haritasi/15-yasam-dongusu-api-sozlesmesi.md).
//
//  Uc eksen ayridir (02 §2.4):
//    - workflowState  : yasam dongusu (bu modul; son ELLE gecis ogede saklanir)
//    - approvalStatus : bugunku oylardan (approvals.js / cascade.js) — DEGISMEDI
//    - verificationStatus / status : kosum ve test hukumlerinden — DEGISMEDI
//
//  Onay durumuna esleme: tam olarak bir durum `approval: 'Approved'` tasir; oge
//  oy birligiyle onaylaninca (approvalStatus = 'Approved') etkin durum odur ve
//  oraya ELLE gecis tanimlanamaz (yalniz oy birligi goturur). Boylece varsayilan
//  yasam dongusunde onay / kilit davranisi bire bir bugunkuyle aynidir: gecisler
//  oy, kilit, surum ya da durum alanina dokunmaz; etkin durum turetilir.
//
//  Etkin durum (effectiveState) kurallari, sirayla:
//    1. Saklanan durum 'obsolete' kategorisindeyse o (gecersiz kilinmis oge).
//    2. approvalStatus = 'Approved': saklanan durum `requiresApproval` ise o
//       (orn. "Uygulandi"), degilse onay durumu.
//    3. Saklanan durum gecerli, onay durumu degil ve `requiresApproval` degilse o.
//    4. Saklanan durum `requiresApproval` (onay kaybedilmis) -> resetState || baslangic.
//    5. Aksi (NULL / bilinmeyen / onay durumu yazilmis) -> baslangic durumu.
//
//  Proje satir tasimiyorsa (Project.workflowVersion = 0) profilin YERLESIK yasam
//  dongusu gecerlidir (BUILTIN_WORKFLOWS); ilk degisiklik onu satira donusturur.
// ============================================================================

export const STATE_CATEGORIES = Object.freeze(['draft', 'review', 'approved', 'implemented', 'verified', 'obsolete']);
export const CONDITION_KINDS = Object.freeze([
  'requiredFields', // { fields: ['title'|'description'|'plannedVerificationMethod'|'verificationMethod'|'preconditions'|'steps'|'attr:<anahtar>'] }
  'noOpenSuspects', // ogeye dokunan supheli bag yok
  'closedReview', // ogenin GUNCEL surumu kapanmis bir gozden gecirmede kapsanmis
  'noBlockingFindings', // acik engelleyici / onemli gozden gecirme bulgusu yok
  'approved', // approvalStatus = 'Approved'
  // Adim 10: ogenin metninde (baslik + tanim) muaf tutulmamis TBD/TBC yok (quality.js QA-TBD).
  'noOpenTbd',
]);
// Adim 10: otomatik gecis olaylari (sozlesme 15 ek A.4). Bos liste = bugunku davranis.
export const AUTOMATION_EVENTS = Object.freeze(['review_closed', 'consensus']);
export const REQUIRED_FIELD_KEYS = Object.freeze([
  'title',
  'description',
  'plannedVerificationMethod',
  'verificationMethod',
  'preconditions',
  'steps',
  // Adim 10: belge yasam dongusunde belge alanlari.
  'versionLabel',
]);
// Adim 10 (5b kalani): belge (spec-documents) yasam dongusu. Belgeye bir tanim YALNIZ
// `appliesTo` icinde `document:*` ya da `document:<belge tipi anahtari>` varsa uygulanir;
// yoksa belge bugunku gibi serbest `status` ile kalir (varsayilan = bugun).
export const WORKFLOW_ENTITY_TYPES = Object.freeze(['requirement', 'testcase', 'document']);
export const ITEM_ENTITY_TYPES = Object.freeze(['requirement', 'testcase']);
export const KIND_OF_ENTITY = Object.freeze({ requirement: 'requirement', testcase: 'test' });
export const DOCUMENT_APPLIES_RE = /^document:(\*|[A-Za-z0-9_.-]{1,64})$/;
/** Belge yasam dongusu durum kategorisi -> eski Document.status aynasi. */
export const DOCUMENT_STATUS_OF_CATEGORY = Object.freeze({
  draft: 'draft',
  review: 'in_review',
  approved: 'approved',
  implemented: 'approved',
  verified: 'approved',
  obsolete: 'obsolete',
});
export const RESET_TRANSITION_KEY = '__reset';
export const LIMITS = Object.freeze({
  states: 30,
  transitions: 60,
  roles: 20,
  conditions: 10,
  fields: 20,
  automations: 10,
});

const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

const bad = (message, status = 400, code = 'INVALID_WORKFLOW', extra) =>
  Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });

// ---------------------------------------------------------------------------
//  Normalize + dogrulama
// ---------------------------------------------------------------------------
const str = (v, max, label, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${label} zorunlu.`, 400, 'INVALID_WORKFLOW', { field: label });
    return '';
  }
  if (typeof v !== 'string') throw bad(`${label} metin olmalı.`, 400, 'INVALID_WORKFLOW', { field: label });
  const t = v.trim();
  if (t.length > max) throw bad(`${label} en fazla ${max} karakter.`, 400, 'INVALID_WORKFLOW', { field: label });
  if (required && !t) throw bad(`${label} zorunlu.`, 400, 'INVALID_WORKFLOW', { field: label });
  return t;
};
const keyOf = (v, label) => {
  if (typeof v !== 'string' || !KEY_RE.test(v))
    throw bad(`${label} küçük harf, rakam ve alt çizgiden oluşmalı (en fazla 40).`, 400, 'INVALID_WORKFLOW', {
      field: label,
      value: typeof v === 'string' ? v.slice(0, 50) : null,
    });
  return v;
};

function normalizeFields(list, label, { allowEmpty = false } = {}) {
  if (list === undefined || list === null) {
    if (allowEmpty) return [];
  }
  if (!Array.isArray(list) || (!allowEmpty && !list.length) || list.length > LIMITS.fields)
    throw bad(`${label} ${allowEmpty ? '0' : '1'}-${LIMITS.fields} alanlık dizi olmalı.`, 400, 'INVALID_WORKFLOW', {
      field: label,
    });
  const fields = [];
  for (const f of list) {
    const ok =
      typeof f === 'string' &&
      (REQUIRED_FIELD_KEYS.includes(f) || /^attr:[A-Za-z0-9_.-]{1,64}$/.test(f)) &&
      !fields.includes(f);
    if (!ok)
      throw bad(`${label}: bilinmeyen alan "${String(f).slice(0, 60)}".`, 400, 'INVALID_WORKFLOW', { field: label });
    fields.push(f);
  }
  return fields;
}

function normalizeCondition(c, label) {
  if (!c || typeof c !== 'object') throw bad(`${label} nesne olmalı.`);
  if (!CONDITION_KINDS.includes(c.kind))
    throw bad(`${label}.kind ${CONDITION_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_WORKFLOW', { field: label });
  if (c.kind !== 'requiredFields') return { kind: c.kind };
  if (!Array.isArray(c.fields) || !c.fields.length || c.fields.length > LIMITS.fields)
    throw bad(`${label}.fields 1-${LIMITS.fields} alanlık dizi olmalı.`);
  const fields = [];
  for (const f of c.fields) {
    const ok =
      typeof f === 'string' &&
      (REQUIRED_FIELD_KEYS.includes(f) || /^attr:[A-Za-z0-9_.-]{1,64}$/.test(f)) &&
      !fields.includes(f);
    if (!ok)
      throw bad(`${label}.fields: bilinmeyen alan "${String(f).slice(0, 60)}".`, 400, 'INVALID_WORKFLOW', {
        field: label,
      });
    fields.push(f);
  }
  return { kind: 'requiredFields', fields };
}

/**
 * Yasam dongusu tanimini normalize eder ve dogrular (yazmaz). Hata: 400 INVALID_WORKFLOW
 * (`field` ile). `typeKeys` verilirse appliesTo bu kumeye gore dogrulanir.
 */
export function normalizeWorkflow(input, { typeKeys = null } = {}) {
  if (!input || typeof input !== 'object') throw bad('Yaşam döngüsü bir nesne olmalı.');
  const key = keyOf(input.key, 'key');
  const name = str(input.name, 120, 'name', { required: true });
  const description = str(input.description, 1000, 'description');
  if (!Array.isArray(input.states) || input.states.length < 2 || input.states.length > LIMITS.states)
    throw bad(`states 2-${LIMITS.states} durumluk dizi olmalı.`, 400, 'INVALID_WORKFLOW', { field: 'states' });
  const states = [];
  for (const [i, s] of input.states.entries()) {
    if (!s || typeof s !== 'object') throw bad(`states[${i}] nesne olmalı.`);
    const st = {
      key: keyOf(s.key, `states[${i}].key`),
      name: str(s.name, 80, `states[${i}].name`, { required: true }),
      nameEn: str(s.nameEn, 80, `states[${i}].nameEn`) || null,
      category: s.category,
      initial: s.initial === true,
      locksContent: s.locksContent === true,
      approval: s.approval === 'Approved' ? 'Approved' : null,
      requiresApproval: s.requiresApproval === true,
      color: typeof s.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : null,
      // Adim 10: durum bazli zorunlu alanlar (bu duruma girerken ve bu durumdayken dolu kalmali)
      // ve durum bazli yazma izni (bu durumdayken icerigi yalniz bu proje rolleri degistirir).
      requiredFields: normalizeFields(s.requiredFields, `states[${i}].requiredFields`, { allowEmpty: true }),
      editRoles: Array.isArray(s.editRoles)
        ? [...new Set(s.editRoles.filter((r) => typeof r === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(r)))]
        : [],
    };
    if (st.editRoles.length > LIMITS.roles)
      throw bad(`states[${i}].editRoles en fazla ${LIMITS.roles} rol.`, 400, 'INVALID_WORKFLOW', {
        field: `states[${i}].editRoles`,
      });
    if (!STATE_CATEGORIES.includes(st.category))
      throw bad(`states[${i}].category ${STATE_CATEGORIES.join(' | ')} olmalı.`, 400, 'INVALID_WORKFLOW', {
        field: `states[${i}].category`,
      });
    if (s.approval !== undefined && s.approval !== null && st.approval === null)
      throw bad(`states[${i}].approval yalnız 'Approved' olabilir.`);
    if (states.some((x) => x.key === st.key))
      throw bad(`Yinelenen durum anahtarı: ${st.key}.`, 400, 'INVALID_WORKFLOW', { field: 'states' });
    if (st.approval && st.requiresApproval) st.requiresApproval = false;
    states.push(st);
  }
  const initial = states.filter((s) => s.initial);
  if (initial.length !== 1)
    throw bad('Tam olarak bir başlangıç durumu (initial) olmalı.', 400, 'INVALID_WORKFLOW', { field: 'states' });
  const ini = initial[0];
  if (ini.approval || ini.requiresApproval || ini.locksContent || ini.category === 'obsolete')
    throw bad(
      'Başlangıç durumu onay durumu, onay gerektiren, içeriği kilitleyen ya da geçersiz kategorisinde olamaz.',
      400,
      'INVALID_WORKFLOW',
      { field: 'states' },
    );
  // Adim 10: baslangic ve onay durumu durum bazli kural tasiyamaz. Saklanan durumu NULL
  // olan oge bu iki durumdan birindedir; boylece varsayilan yolda sorgu gerekmez (onayli
  // oge zaten `locked` bayragiyla kilitlidir).
  for (const st of states)
    if ((st.initial || st.approval) && (st.requiredFields.length || st.editRoles.length))
      throw bad(
        `"${st.key}": başlangıç ve onay durumu durum bazlı zorunlu alan (requiredFields) ya da yazma rolü (editRoles) taşıyamaz.`,
        400,
        'INVALID_WORKFLOW',
        { field: 'states' },
      );
  const approvalStates = states.filter((s) => s.approval === 'Approved');
  if (approvalStates.length !== 1)
    throw bad(
      "Tam olarak bir durum onay durumuna eşlenmeli (approval: 'Approved'); oy birliği öğeyi oraya götürür.",
      400,
      'INVALID_WORKFLOW',
      { field: 'states' },
    );
  const stateKeys = new Set(states.map((s) => s.key));

  const rawT = input.transitions ?? [];
  if (!Array.isArray(rawT) || rawT.length > LIMITS.transitions)
    throw bad(`transitions en fazla ${LIMITS.transitions} geçişlik dizi olmalı.`, 400, 'INVALID_WORKFLOW', {
      field: 'transitions',
    });
  const transitions = [];
  for (const [i, t] of rawT.entries()) {
    if (!t || typeof t !== 'object') throw bad(`transitions[${i}] nesne olmalı.`);
    const label = `transitions[${i}]`;
    const tr = {
      key: keyOf(t.key, `${label}.key`),
      name: str(t.name, 80, `${label}.name`, { required: true }),
      nameEn: str(t.nameEn, 80, `${label}.nameEn`) || null,
      from: Array.isArray(t.from) ? [...new Set(t.from)] : typeof t.from === 'string' ? [t.from] : [],
      to: t.to,
      roles: Array.isArray(t.roles) ? [...new Set(t.roles.filter((r) => typeof r === 'string' && r))] : [],
      requiresReason: t.requiresReason === true,
      requiresSignature: t.requiresSignature === true,
      signatureMeaning: str(t.signatureMeaning, 40, `${label}.signatureMeaning`) || null,
      conditions: [],
    };
    if (tr.key === RESET_TRANSITION_KEY) throw bad(`${label}.key ayrılmış.`);
    if (transitions.some((x) => x.key === tr.key))
      throw bad(`Yinelenen geçiş anahtarı: ${tr.key}.`, 400, 'INVALID_WORKFLOW', { field: 'transitions' });
    if (!tr.from.length) throw bad(`${label}.from en az bir durum içermeli.`);
    for (const f of tr.from)
      if (!stateKeys.has(f))
        throw bad(`${label}.from: bilinmeyen durum "${String(f).slice(0, 40)}".`, 400, 'INVALID_WORKFLOW', {
          field: `${label}.from`,
        });
    if (!stateKeys.has(tr.to))
      throw bad(`${label}.to: bilinmeyen durum "${String(tr.to).slice(0, 40)}".`, 400, 'INVALID_WORKFLOW', {
        field: `${label}.to`,
      });
    if (tr.from.includes(tr.to)) throw bad(`${label}: bir durumdan kendisine geçiş tanımlanamaz.`);
    if (states.find((s) => s.key === tr.to).approval)
      throw bad(
        `${label}: onay durumuna elle geçiş tanımlanamaz; öğe oraya yalnız oy birliğiyle geçer.`,
        400,
        'INVALID_WORKFLOW',
        { field: `${label}.to` },
      );
    if (tr.roles.length > LIMITS.roles) throw bad(`${label}.roles en fazla ${LIMITS.roles} rol.`);
    const conds = t.conditions ?? [];
    if (!Array.isArray(conds) || conds.length > LIMITS.conditions)
      throw bad(`${label}.conditions en fazla ${LIMITS.conditions} koşulluk dizi olmalı.`);
    tr.conditions = conds.map((c, j) => normalizeCondition(c, `${label}.conditions[${j}]`));
    if (tr.requiresSignature && !tr.signatureMeaning) tr.signatureMeaning = tr.key;
    if (!tr.requiresSignature) tr.signatureMeaning = null;
    transitions.push(tr);
  }
  let resetState = input.resetState ?? null;
  if (resetState !== null) {
    const rs = states.find((s) => s.key === resetState);
    if (!rs || rs.approval || rs.requiresApproval || rs.category === 'obsolete')
      throw bad(
        'resetState onay durumu, onay gerektiren ya da geçersiz olmayan tanımlı bir durum olmalı.',
        400,
        'INVALID_WORKFLOW',
        { field: 'resetState' },
      );
  }
  const appliesTo = Array.isArray(input.appliesTo)
    ? [...new Set(input.appliesTo.filter((x) => typeof x === 'string' && x))]
    : [];
  for (const t of appliesTo)
    if (t.startsWith('document:') && !DOCUMENT_APPLIES_RE.test(t))
      throw bad(`appliesTo: geçersiz belge anahtarı "${t.slice(0, 60)}".`, 400, 'INVALID_WORKFLOW', {
        field: 'appliesTo',
      });
  if (typeKeys) {
    for (const t of appliesTo)
      if (!t.startsWith('document:') && !typeKeys.has(t))
        throw bad(`appliesTo: bilinmeyen madde tipi "${t.slice(0, 60)}".`, 400, 'INVALID_WORKFLOW', {
          field: 'appliesTo',
        });
  }
  const automations = normalizeAutomations(input.automations, states);
  return {
    key,
    name,
    description,
    appliesTo,
    isDefault: input.isDefault === true,
    isActive: input.isActive !== false,
    states,
    transitions,
    resetState,
    automations,
  };
}

/**
 * Adim 10: otomatik gecisler. `review_closed`: kampanya kapaninca guncel surumu kapsanan
 * ogenin etkin durumu `from` icindeyse `to`'ya gecer (`to` onay durumu olamaz).
 * `consensus`: oy birligi tamamlaninca (oncesindeki etkin durum `from` icindeyse) kayit
 * yazilir; `to` onay durumu (yalniz gecmis kaydi) ya da `requiresApproval` bir durum
 * (saklanir, orn. "Yayınlandı") olmali. Bos liste (varsayilan) = bugunku davranis.
 */
function normalizeAutomations(raw, states) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > LIMITS.automations)
    throw bad(`automations en fazla ${LIMITS.automations} kurallık dizi olmalı.`, 400, 'INVALID_WORKFLOW', {
      field: 'automations',
    });
  const keys = new Set(states.map((s) => s.key));
  const out = [];
  for (const [i, a] of raw.entries()) {
    const label = `automations[${i}]`;
    if (!a || typeof a !== 'object') throw bad(`${label} nesne olmalı.`, 400, 'INVALID_WORKFLOW', { field: label });
    if (!AUTOMATION_EVENTS.includes(a.event))
      throw bad(`${label}.event ${AUTOMATION_EVENTS.join(' | ')} olmalı.`, 400, 'INVALID_WORKFLOW', {
        field: `${label}.event`,
      });
    const from = Array.isArray(a.from) ? [...new Set(a.from)] : typeof a.from === 'string' ? [a.from] : [];
    if (!from.length) throw bad(`${label}.from en az bir durum içermeli.`, 400, 'INVALID_WORKFLOW', { field: label });
    for (const f of from)
      if (!keys.has(f))
        throw bad(`${label}.from: bilinmeyen durum "${String(f).slice(0, 40)}".`, 400, 'INVALID_WORKFLOW', {
          field: `${label}.from`,
        });
    const to = states.find((s) => s.key === a.to);
    if (!to)
      throw bad(`${label}.to: bilinmeyen durum "${String(a.to).slice(0, 40)}".`, 400, 'INVALID_WORKFLOW', {
        field: `${label}.to`,
      });
    if (from.includes(to.key))
      throw bad(`${label}: bir durumdan kendisine otomatik geçiş tanımlanamaz.`, 400, 'INVALID_WORKFLOW', {
        field: label,
      });
    if (a.event === 'review_closed' && (to.approval || to.requiresApproval))
      throw bad(
        `${label}: gözden geçirme kapanışı onay durumuna ya da onay gerektiren duruma götüremez.`,
        400,
        'INVALID_WORKFLOW',
        { field: `${label}.to` },
      );
    if (a.event === 'consensus' && !to.approval && !to.requiresApproval)
      throw bad(
        `${label}: oy birliği yalnız onay durumuna ya da onay gerektiren bir duruma götürebilir.`,
        400,
        'INVALID_WORKFLOW',
        { field: `${label}.to` },
      );
    if (out.some((x) => x.event === a.event && x.from.some((f) => from.includes(f))))
      throw bad(`${label}: aynı olay ve çıkış durumu için ikinci otomatik geçiş.`, 400, 'INVALID_WORKFLOW', {
        field: label,
      });
    out.push({ event: a.event, from, to: to.key });
  }
  return out;
}

/** Adim 10: gecisin TAM kosul listesi = tanimli kosullar + hedef durumun zorunlu alanlari. */
export function conditionsOf(wf, t) {
  const target = stateOf(wf, t.to);
  const extra = target?.requiredFields?.length
    ? [{ kind: 'requiredFields', fields: target.requiredFields, inState: target.key }]
    : [];
  return [...(t.conditions || []), ...extra];
}

// ---------------------------------------------------------------------------
//  Model (proje basina)
// ---------------------------------------------------------------------------
/**
 * @param {{ workflows: object[], version?: number, profile?: string, isBuiltin?: boolean }} args
 *   workflows: normalize edilmis tanimlar (satirdan ya da yerlesik)
 */
export function buildWorkflowModel({ workflows, version = 0, profile = 'general', isBuiltin = false }) {
  const list = workflows.map((w) => ({ ...w }));
  const active = list.filter((w) => w.isActive !== false);
  const def = active.find((w) => w.isDefault) || active[0] || null;
  const byType = new Map();
  for (const w of active)
    if (!w.isDefault)
      for (const t of w.appliesTo || []) if (!t.startsWith('document:') && !byType.has(t)) byType.set(t, w);
  // Adim 10: belge tipine (ya da tum belgelere) uygulanan tanim; yoksa belgenin yasam dongusu yok.
  const byDocType = new Map();
  let anyDoc = null;
  for (const w of active)
    for (const t of w.appliesTo || []) {
      if (t === 'document:*') anyDoc = anyDoc || w;
      else if (t.startsWith('document:') && !byDocType.has(t.slice(9))) byDocType.set(t.slice(9), w);
    }
  return {
    version,
    profile,
    isBuiltin,
    workflows: list,
    defaultWorkflow: def,
    /** Madde tipi -> gecerli yasam dongusu (listede yoksa varsayilan). */
    workflowFor(typeKey) {
      return byType.get(typeKey) || def;
    },
    /** Belge tipi -> belge yasam dongusu (yoksa null: belge bugunku gibi serbest durumda). */
    workflowForDocument(docTypeKey) {
      return byDocType.get(docTypeKey) || anyDoc || null;
    },
  };
}

export const stateOf = (wf, key) => (key ? wf?.states.find((s) => s.key === key) || null : null);
export const initialState = (wf) => wf.states.find((s) => s.initial);
export const approvalState = (wf) => wf.states.find((s) => s.approval === 'Approved');

/** Etkin durum (saf; bkz. dosya basi). @param item { workflowState, approvalStatus } */
export function effectiveState(wf, item) {
  const s = stateOf(wf, item?.workflowState);
  const approved = item?.approvalStatus === 'Approved';
  if (s && s.category === 'obsolete') return s;
  if (approved) return s && s.requiresApproval ? s : approvalState(wf);
  if (s && !s.approval && !s.requiresApproval) return s;
  if (s && s.requiresApproval) return stateOf(wf, wf.resetState) || initialState(wf);
  return initialState(wf);
}

/** Bulunulan durumdan cikan gecisler. */
export const transitionsFrom = (wf, stateKey) => wf.transitions.filter((t) => t.from.includes(stateKey));

/**
 * Icerik duzenlemesi bu durumda engelli mi? Onay durumunun kilidi bugunku `locked`
 * bayragiyla zaten uygulanir (ayna); burada yalniz onay disi kilitleyen durumlar.
 */
export const stateBlocksEdit = (state) => Boolean(state && state.locksContent && !state.approval);

/** requiredFields kosulu: ogenin bos alanlari (saf). */
export function missingFields(fields, row) {
  const empty = (v) =>
    v === undefined ||
    v === null ||
    (typeof v === 'string' &&
      !v
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .trim()) ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
  const out = [];
  for (const f of fields) {
    const v = f.startsWith('attr:') ? (row.attributes || {})[f.slice(5)] : row[f];
    if (empty(v)) out.push(f);
  }
  return out;
}

/** Baseline / fark icin kararli satirlar (salt okunur kanit). */
export const WORKFLOW_SNAPSHOT_FIELDS = Object.freeze([
  'name',
  'description',
  'appliesTo',
  'isDefault',
  'isActive',
  'states',
  'transitions',
  'resetState',
  'automations',
]);
export function workflowSnapshotRows(model) {
  return model.workflows.map((w) => ({
    entityType: 'workflow',
    entityId: w.key,
    data: Object.fromEntries(WORKFLOW_SNAPSHOT_FIELDS.map((f) => [f, w[f] ?? null])),
  }));
}

/** Satir -> tanim (bozuk satir yerlesik varsayilana DUSMEZ: normalize hatasi firlatir). */
export function workflowFromRow(row) {
  return {
    ...normalizeWorkflow({
      key: row.key,
      name: row.name,
      description: row.description,
      appliesTo: row.appliesTo,
      isDefault: row.isDefault,
      isActive: row.isActive,
      states: row.states,
      transitions: row.transitions,
      resetState: row.resetState,
      automations: row.automations,
    }),
    id: row.id,
    version: row.version,
    updatedAt: row.updatedAt ?? null,
    updatedBy: row.updatedBy ?? null,
  };
}

/** Projenin yasam dongusu modeli (DB; satir yoksa profilin yerlesigi). Istek kapsamli istemciyle cagrilir. */
export async function loadWorkflowModel(db, pid) {
  const [project, rows] = await Promise.all([
    db.project.findUnique({ where: { id: pid }, select: { profile: true, workflowVersion: true } }),
    db.workflow.findMany({ where: { projectId: pid }, orderBy: [{ isDefault: 'desc' }, { key: 'asc' }] }),
  ]);
  const profile = project?.profile || 'general';
  if (!rows.length)
    return buildWorkflowModel({
      workflows: builtinWorkflowsFor(profile),
      version: project?.workflowVersion ?? 0,
      profile,
      isBuiltin: true,
    });
  return buildWorkflowModel({ workflows: rows.map(workflowFromRow), version: project.workflowVersion, profile });
}

// ---------------------------------------------------------------------------
//  Yerlesik yasam donguleri (profil basina)
// ---------------------------------------------------------------------------
const BASE_STATES = [
  { key: 'draft', name: 'Taslak', nameEn: 'Draft', category: 'draft', initial: true },
  { key: 'in_review', name: 'Gözden geçirmede', nameEn: 'In review', category: 'review' },
  {
    key: 'approved',
    name: 'Onaylı',
    nameEn: 'Approved',
    category: 'approved',
    approval: 'Approved',
    locksContent: true,
  },
  { key: 'obsolete', name: 'Geçersiz', nameEn: 'Obsolete', category: 'obsolete', locksContent: true },
];
const BASE_TRANSITIONS = [
  { key: 'submit', name: 'Gözden geçirmeye gönder', nameEn: 'Submit for review', from: ['draft'], to: 'in_review' },
  { key: 'withdraw', name: 'Taslağa geri al', nameEn: 'Back to draft', from: ['in_review'], to: 'draft' },
  {
    key: 'obsolete',
    name: 'Geçersiz kıl',
    nameEn: 'Make obsolete',
    from: ['draft', 'in_review', 'approved'],
    to: 'obsolete',
    requiresReason: true,
  },
  {
    key: 'reactivate',
    name: 'Yeniden etkinleştir',
    nameEn: 'Reactivate',
    from: ['obsolete'],
    to: 'draft',
    requiresReason: true,
  },
];

function builtin(overrides = {}) {
  return normalizeWorkflow({
    key: 'default',
    name: 'Varsayılan yaşam döngüsü',
    description: 'Taslak → Gözden geçirmede → Onaylı (oy birliğiyle) → Geçersiz',
    appliesTo: [],
    isDefault: true,
    isActive: true,
    resetState: 'in_review',
    states: BASE_STATES,
    transitions: BASE_TRANSITIONS.map((t) => ({ ...t, ...(overrides[t.key] || {}) })),
  });
}

/** Profil -> yerlesik yasam dongusu listesi. Onay / kilit davranisi her profilde ayni. */
export const BUILTIN_WORKFLOWS = Object.freeze({
  general: Object.freeze([builtin()]),
  empty: Object.freeze([builtin()]),
  // DO-178C: geçersiz kılma ve yeniden etkinleştirme e-imzalı; gözden geçirmeye açık şüphe ile gönderilmez.
  do178c: Object.freeze([
    builtin({
      submit: { conditions: [{ kind: 'noOpenSuspects' }] },
      obsolete: { requiresSignature: true, signatureMeaning: 'obsolete' },
      reactivate: { requiresSignature: true, signatureMeaning: 'reactivate' },
    }),
  ]),
});
export const builtinWorkflowsFor = (profile) => BUILTIN_WORKFLOWS[profile] || BUILTIN_WORKFLOWS.general;
