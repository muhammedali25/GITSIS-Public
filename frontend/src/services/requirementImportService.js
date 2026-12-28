import { get, upload } from './apiClient.js'
// Sunucudaki içe aktarma işleminin süresi (requirementImport.js, 120 sn) + pay.
export const COMMIT_TIMEOUT_MS = 130000
export const listImportTargets = (projectId) =>
  get(`/projects/${projectId}/requirements/import/targets`)
export async function sendRequirementImport(
  projectId,
  action,
  {
    file,
    targetId,
    type,
    sheetName,
    headerRow,
    encoding,
    delimiter,
    sectionAttribute,
    mapping,
    selectedRows,
    fingerprint,
    documentId,
    newDocument,
    changeNote,
  },
) {
  const body = new FormData()
  body.append('file', file)
  body.append('targetId', targetId)
  body.append('type', type)
  // Yalnız içe aktarmada: yeni maddelerin ekleneceği belge (boşsa belgesiz).
  if (documentId) body.append('documentId', documentId)
  // Satırların gireceği yeni doküman: { title, clearanceLevel, documentNumber?, cmsRequestId? }.
  else if (newDocument) body.append('newDocument', JSON.stringify(newDocument))
  if (sheetName) body.append('sheetName', sheetName)
  if (encoding && encoding !== 'auto') body.append('encoding', encoding)
  if (delimiter && delimiter !== 'auto') body.append('delimiter', delimiter)
  if (headerRow) body.append('headerRow', String(headerRow))
  if (sectionAttribute === false) body.append('sectionAttribute', 'false')
  if (mapping) body.append('mapping', JSON.stringify(mapping))
  if (selectedRows) body.append('selectedRows', JSON.stringify(selectedRows))
  if (fingerprint) body.append('fingerprint', fingerprint)
  // Proje politikası değişiklik notu istiyorsa (CHANGE_NOTE_REQUIRED): önizleme ve içe aktarmada aynı not.
  if (typeof changeNote === 'string' && changeNote.trim())
    body.append('changeNote', changeNote.trim())
  // İçe aktarma sunucu işlemi 120 sn sürebilir: istemci ondan önce vazgeçip kullanıcıyı yeniden
  // denemeye (kodsuz satırları iki kez oluşturmaya) itmesin.
  const timeout = action === 'commit' ? COMMIT_TIMEOUT_MS : 60000
  return upload(`/projects/${projectId}/requirements/import/${action}`, body, { timeout })
}
