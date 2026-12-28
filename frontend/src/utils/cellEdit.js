// ============================================================================
//  cellEdit.js — 2b-2 (K-3): tabloda HÜCRE DÜZENLEME kuralları (saf işlevler).
//  Hangi sütun hücreden düzenlenir, hangi gövde alanına yazar, değer nasıl okunur / normalleştirilir.
//  Sorumlular (çoklu seçim) ve bileşen (gereksinim) de hücreden değişir.
//  Açıklama (zengin metin) BİLEREK dışarıdadır: düzenleyicide kalır. Kaydetme, sayfanın verdiği `onCommit`
//  ile NORMAL güncelleme yolundan (PUT, expectedVersion) gider; burada ağ yoktur.
// ============================================================================

/** Sütun anahtarından düzenleme betimi; düzenlenemez sütunda null. */
import { assigneeIdsOf } from './assignees.js'
import { joinPlannedMethods } from './plannedMethods.js'

export function cellFieldOf(key, { entityType, attrDefs = [] }) {
  if (key === 'assignees') return { key, kind: 'assignees', bodyKey: 'assigneeIds' }
  if (key === 'component' && entityType === 'requirement')
    return { key, kind: 'component', bodyKey: 'componentId' }
  if (key === 'title') return { key, kind: 'text', bodyKey: 'title', max: 500 }
  if (key === 'field') return { key, kind: 'field', bodyKey: 'field' }
  if (key === 'verificationMethod' && entityType === 'testcase')
    return { key, kind: 'method', bodyKey: 'verificationMethod' }
  if (key === 'plannedMethod' && entityType === 'requirement')
    // Çoklu seçim: değer kanonik virgüllü metindir ("T,A"); düzenleyici anahtar dizisi verir.
    return { key, kind: 'methods', bodyKey: 'plannedVerificationMethod' }
  if (key.startsWith('attr:')) {
    const def = attrDefs.find((d) => `attr:${d.key}` === key)
    if (!def) return null
    return { key, kind: 'attr', attrKey: def.key, def, bodyKey: 'attributes' }
  }
  return null
}

/**
 * Açıklama bir sütun değildir: yalnız hücreden açılan küçük zengin metin düzenleyicisinin alanıdır
 * (`cellFieldOf` onu BİLEREK vermez; Tab sırasında yer almaz).
 */
export const DESCRIPTION_FIELD = Object.freeze({
  key: 'description',
  kind: 'richtext',
  bodyKey: 'description',
})

/** Satırdaki geçerli ham değer (düzenleyiciye başlangıç). */
export function cellValueOf(row, f) {
  if (f.kind === 'assignees') return assigneeIdsOf(row)
  if (f.kind === 'attr') return (row.attributes || {})[f.attrKey] ?? null
  if (f.bodyKey === 'plannedVerificationMethod') return row.plannedVerificationMethod ?? null
  return row[f.bodyKey] ?? null
}

/** Düzenleyici girdisi (metin) -> gövdeye yazılacak değer. Boş => null (alan temizlenir). */
export function parseCellInput(f, raw) {
  if (f.kind === 'assignees')
    return [
      ...new Set(
        (Array.isArray(raw) ? raw : [raw]).filter((id) => id != null && id !== '').map(String),
      ),
    ]
  if (f.kind === 'methods') return joinPlannedMethods(raw)
  const s = raw == null ? '' : String(raw)
  if (f.kind === 'attr') {
    const d = f.def
    if (s === '') return null
    if (d.dataType === 'number') return Number(s.trim().replace(',', '.'))
    if (d.dataType === 'boolean') return s === 'true'
    if (d.dataType === 'select' && d.multiple) return [s]
    return s
  }
  if (f.kind === 'text') return s.trim()
  return s === '' ? null : s
}

/** Sayı hücresinde yazarak başlamaya izin verilen karakterler (geçerli bir sayının ilk karakteri). */
export const NUMBER_SEED = /^[0-9.,+-]$/

/** Geçersiz (sonlu olmayan) sayı: kayıt yapılmaz; aksi hâlde NaN JSON'da `null` olup alanı sessizce silerdi. */
export const isInvalidCellValue = (v) => typeof v === 'number' && !Number.isFinite(v)

/** Gövde: PUT /requirements|testcases/:id (expectedVersion çağıran tarafından eklenir). */
export function cellBody(f, value) {
  if (f.kind === 'attr') return { attributes: { [f.attrKey]: value } }
  return { [f.bodyKey]: value }
}

/** İyimser görünüm: satıra bekleyen değeri uygular (yeni nesne). */
export function overlayRow(row, f, value) {
  if (f.kind === 'assignees') return { ...row, assigneeIds: value, assigneeId: value[0] ?? null }
  if (f.kind === 'attr')
    return { ...row, attributes: { ...(row.attributes || {}), [f.attrKey]: value } }
  return { ...row, [f.bodyKey]: value }
}

export const sameCellValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Düzenlenebilir sütun anahtarları (Tab sırası için), görünür sütun sırasıyla. */
export function editableKeysOf(renderKeys, ctx) {
  return renderKeys.filter((k) => cellFieldOf(k, ctx))
}

// ---------------------------------------------------------------------------
//  Adım 12 (A1): PATCH …/requirements|testcases/:id/field (sözleşme 19 §4.1) ve hata akışları — saf işlevler.
// ---------------------------------------------------------------------------

/** Sözleşmedeki `field` adı: öznitelik `attr.<anahtar>`, diğerleri PUT gövdesindeki anahtar. */
export function patchFieldName(f) {
  return f.kind === 'attr' ? `attr.${f.attrKey}` : f.bodyKey
}

/** PATCH gövdesi: expectedVersion ZORUNLU (satırın sürümü); `extra` = changeNote / changeRequestId / extendScope. */
export function patchBody(f, value, row, extra = {}) {
  const body = { field: patchFieldName(f), value, expectedVersion: row.version }
  if (extra.changeNote) body.changeNote = extra.changeNote
  if (extra.changeRequestId) {
    body.changeRequestId = extra.changeRequestId
    if (extra.extendScope) body.extendScope = true
  }
  return body
}

// Maddenin dokümanından gelen engeller (backend qdmsGuard.assertPlacementEdit).
const OWNER_CODES = ['DOCUMENT_OWNER_ONLY', 'QDMS_OWNER_ONLY']
const DOCUMENT_CODES = [...OWNER_CODES, 'DOCUMENT_APPROVED', 'QDMS_CONTENT_LOCKED']

/** Hata kodu -> hücrede nasıl ele alınacağı: { kind, retry }. kind: conflict | locked | note | cr | other. */
export function failureKindOf(err) {
  const code = err?.code
  if (code === 'VERSION_CONFLICT') return 'conflict'
  if (code === 'CHANGE_NOTE_REQUIRED') return 'note'
  if (code === 'CHANGE_REQUEST_REQUIRED') return 'cr'
  if (
    [
      'ITEM_LOCKED',
      'APPROVAL_LOCKED',
      'WORKFLOW_LOCKED',
      'WORKFLOW_STATE_ROLE',
      'PERMISSION_DENIED',
      ...DOCUMENT_CODES,
    ].includes(code)
  )
    return 'locked'
  return 'other'
}

const REASON_KEY = {
  NOT_FOUND: 'cell.reason.NOT_FOUND',
  PERMISSION_DENIED: 'cell.reason.PERMISSION_DENIED',
  APPROVAL_LOCKED: 'cell.reason.APPROVAL_LOCKED',
  ITEM_LOCKED: 'cell.reason.ITEM_LOCKED',
  WORKFLOW_LOCKED: 'cell.reason.WORKFLOW_LOCKED',
  WORKFLOW_STATE_ROLE: 'cell.reason.WORKFLOW_STATE_ROLE',
  CHANGE_REQUEST_REQUIRED: 'cell.reason.CHANGE_REQUEST_REQUIRED',
  DOCUMENT_OWNER_ONLY: 'cell.reason.ownerOnly',
  QDMS_OWNER_ONLY: 'cell.reason.ownerOnly',
  DOCUMENT_APPROVED: 'cell.reason.documentLocked',
  QDMS_CONTENT_LOCKED: 'cell.reason.documentLocked',
}

/**
 * Düzenlenebilirlik nedeni (sözleşme 19 §4.2 `reasons[]` ya da bir hata gövdesi) -> arayüz dilinde ipucu.
 * Bilinmeyen kod sunucu iletisine düşer.
 */
export function cellReasonText(reason, t) {
  if (!reason) return ''
  const key = REASON_KEY[reason.code]
  if (!key) return reason.message || ''
  const holder = reason.holder?.name || reason.holder?.userName || '?'
  return t(key, {
    name: holder,
    state: reason.stateName || reason.state || '',
    roles: Array.isArray(reason.roles) ? reason.roles.join(', ') : '',
  })
}

/**
 * Maddenin dokümanı hangi işleri kapatıyor: { edit, move } nedenleri, kapalı değilse ''. Tablo ve panel
 * bunu kullanır. Karar sunucunun yanıtınındır (`item`). `known` ({ reason, managed }) sayfanın bildiğidir:
 * yanıt gelene kadar ve metindeki doküman kodu için kullanılır. Düzenle ve Sil `edit` ile kapanır. Taşımayı
 * sunucu yalnız onay süreci başlamış dokümanda (QDMS_ kodları) reddeder.
 */
export function documentBlock(item, t, known = null) {
  if (!item) return { edit: known?.reason || '', move: (known?.managed && known.reason) || '' }
  const reason = (item.reasons || []).find((r) => DOCUMENT_CODES.includes(r.code))
  if (!reason) return { edit: '', move: '' }
  const edit = (OWNER_CODES.includes(reason.code) && known?.reason) || cellReasonText(reason, t)
  return { edit, move: reason.code.startsWith('QDMS_') ? edit : '' }
}

/** Toplu düzenlenebilirlik yanıtı öğesi: yalnızca çözülebilir neden (CHANGE_REQUEST_REQUIRED) varsa hücre düzenlenebilir. */
export function editabilityVerdict(item, t, field) {
  if (!item) return null // bilinmiyor: iyimser (sunucu yazmada yine denetler)
  if (field && item.fieldEditable?.[field] === true) return { ok: true }
  if (item.editable && item.fieldEditable?.[field] !== false) return { ok: true }
  const reasons = (item.reasons || []).filter((r) => {
    if (!field) return true
    if (r.contentOnly && Array.isArray(item.contentFields))
      return item.contentFields.includes(field)
    if (r.code === 'CHANGE_REQUEST_REQUIRED') return !['assigneeIds', 'parentId'].includes(field)
    return true
  })
  const blocking = reasons.filter((r) => !r.resolvable)
  if (!reasons.length && item.fieldEditable?.[field] === false) return { ok: false }
  if (blocking.length === 0)
    return reasons.some((r) => r.resolvable) ? { ok: true, needsChangeRequest: true } : { ok: true }
  return {
    ok: false,
    reason: blocking
      .map((r) => cellReasonText(r, t))
      .filter(Boolean)
      .join(' '),
  }
}

/**
 * "Aşağı doldur": hücre alanı -> toplu düzenleme penceresinin alan anahtarı + değeri. Başlık toplu düzenlenmez (null).
 * Dönen: { fieldKey, value, people, mode } (BulkFieldModal `preset`).
 */
export function bulkPresetOf(f, value) {
  if (!f) return null
  if (f.kind === 'assignees') {
    const ids = Array.isArray(value) ? value : value ? [value] : []
    return { fieldKey: 'assignees', value: '', people: ids, mode: 'replace' }
  }
  if (f.kind === 'attr') {
    const v = Array.isArray(value) ? (value[0] ?? '') : (value ?? '')
    return {
      fieldKey: `attribute:${f.attrKey}`,
      value: v === null ? '' : String(v),
      people: [],
      mode: 'add',
    }
  }
  const key =
    f.kind === 'method' || f.kind === 'methods'
      ? f.bodyKey
      : f.kind === 'component'
        ? 'componentId'
        : f.kind === 'field'
          ? 'field'
          : null
  if (!key) return null
  return { fieldKey: key, value: value == null ? '' : String(value), people: [], mode: 'add' }
}

/**
 * Hata nesnesi (apiClient.toError) -> hücre başarısızlığı: { kind, code, text, holder }.
 * Metin arayüz dilindedir; bilinmeyen kod sunucu iletisine düşer (iletisi yoksa genel).
 */
export function cellFailureOf(err, t) {
  const code = err?.code || null
  const holder = err?.data?.holder || null
  let text
  if (code === 'VERSION_CONFLICT') text = t('cell.fail.conflict')
  else if (code === 'CHANGE_NOTE_REQUIRED') text = t('cell.fail.note')
  else if (code === 'CHANGE_REQUEST_REQUIRED') text = t('cell.fail.cr')
  else if (code === 'WORKFLOW_REQUIRED_FIELDS') text = t('cell.fail.requiredFields')
  else if (code === 'FIELD_NOT_EDITABLE') text = t('cell.fail.notEditable')
  else if (REASON_KEY[code]) {
    text = cellReasonText(
      {
        code,
        holder,
        stateName: err?.data?.stateName,
        state: err?.data?.state,
        roles: err?.data?.roles,
      },
      t,
    )
  }
  return {
    kind: failureKindOf(err),
    code,
    holder,
    text: text || err?.message || t('cell.fail.generic'),
  }
}
