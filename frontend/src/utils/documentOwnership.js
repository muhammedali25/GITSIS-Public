import { nativeDocumentFormat } from './documentView.js'

// The system role and permission to manage participants are insufficient for this action.
export function canLeadTransferOwnership(doc, projectId, auth) {
  return Boolean(
    projectId &&
    doc?.projectId === projectId &&
    auth.currentUser?.id &&
    auth.currentUser.id !== doc.ownerId &&
    auth.accessStatus === 'ready' &&
    auth.projectAccess?.projectId === projectId &&
    auth.isProjectLead &&
    auth.can('read') &&
    doc.rights?.canTransferOwnership &&
    !doc.rights.qdmsManaged &&
    !doc.rights.completed &&
    !doc.approvalCompletedAt &&
    doc.status !== 'approved',
  )
}

// Kişi listesindeki adı. Bulunamazsa null; ekran "atanmamış" yazıp yazmayacağına kendi karar verir.
export function ownerNameOf(personnel, id) {
  const p = id ? (personnel || []).find((x) => x.id === id) : null
  return p ? p.name || `${p.firstName || ''} ${p.lastName || ''}`.trim() || null : null
}

const block = (key, params = {}) => ({ key: key && `exportUx.block.${key}`, params })
const owned = (key, doc) =>
  doc.ownerName ? block(key, { owner: doc.ownerName }) : block(`${key}Unnamed`)

function accessBlock(doc, projectId, auth) {
  // Oturum hazır değilken neden yazılmaz.
  if (auth.accessStatus !== 'ready') return block(null)
  return projectId &&
    (!doc?.projectId || doc.projectId === projectId) &&
    auth.projectAccess?.projectId === projectId &&
    auth.currentUser?.id &&
    auth.can('read')
    ? null
    : block('access')
}

// Sunucudaki assertDocumentExport ile aynı kural. Sahip, projedeki rolü yalnız okumaya izin
// verse de kendi dokümanını indirir.
function structuredBlock(doc, auth) {
  const { roleKey } = auth.projectAccess
  const lead = ['pm', 'configuration_manager', 'yonetici'].includes(roleKey)
  const allowed = doc?.rights?.canExportDocument !== false
  if (allowed && lead) return null
  if (doc && !doc.ownerId) return block('noOwner')
  return allowed && doc?.ownerId === auth.currentUser.id ? null : owned('role', doc ?? {})
}

// Süreçli dokümanda `status` süreçle değişmez, aşama `displayStatus` alanındadır. Yeni taslak açıksa
// onaylı sayılmaz. Süreci olmayanda `displayStatus` maddelerden türer, sunucu onu onay saymaz.
const isApproved = (doc) =>
  doc.status === 'approved' ||
  Boolean(doc.rights?.qdmsManaged ? doc.displayStatus === 'approved' : doc.rights?.completed)

/**
 * Dokümanın bu biçimde neden indirilemediği. İndirilebiliyorsa null, değilse
 * { key, params, pdf }. `pdf`: Word ya da Excel verilmese de PDF alınabilir.
 * Metni downloadBlockText yazar. Sahip adı için `doc.ownerName` doldurulur (ownerNameOf).
 * Özgün ve serbest dokümanın Word ya da Excel dosyasını yalnız sahibi, PDF'ini açabilen herkes alır.
 */
export function downloadBlockReason(doc, projectId, auth, format) {
  if (!doc?.id) return block('access')
  if (doc.cloudUrl) return block('cloud')
  const native = nativeDocumentFormat(doc)
  const free = Boolean(native) || doc.type?.authoringPurpose === 'text'
  if (free && format && format !== 'pdf' && format !== (native || 'docx'))
    return block('format', { format: native === 'xlsx' ? 'Excel' : 'Word' })
  const access = accessBlock(doc, projectId, auth)
  if (access) return access
  if (format === 'pdf') {
    if (free || isApproved(doc)) return null
    return structuredBlock(doc, auth) && block('notApproved')
  }
  let reason
  if (free && !doc.ownerId) reason = block('noOwner')
  else if (free && doc.ownerId !== auth.currentUser.id) reason = owned('owner', doc)
  else if (native) reason = doc.rights?.canExportDocument === false ? owned('owner', doc) : null
  else reason = structuredBlock(doc, auth)
  return reason && { ...reason, pdf: free || isApproved(doc) }
}

/** Nedenin ekranda yazılan metni. Neden yoksa ya da oturum hazır değilse boş dize. */
export function downloadBlockText(t, reason) {
  if (!reason?.key) return ''
  return t(reason.key, reason.params) + (reason.pdf ? ` ${t('exportUx.block.usePdf')}` : '')
}

export function canExportStructured(doc, projectId, auth) {
  return !accessBlock(doc, projectId, auth) && !structuredBlock(doc, auth)
}

export function canDownloadDocument(doc, projectId, auth, format) {
  return downloadBlockReason(doc, projectId, auth, format) === null
}
