// ============================================================================
//  dataService.js  —  Proje-bazli (project-isolated) veri servisi.
//  UI/context bu imzalari cagirir; HTTP detaylari apiClient icinde gizlidir.
//  Backend cascade durum hesabini KENDISI yapar; mutasyon sonrasi yalnizca
//  ilgili koleksiyonlari yeniden cekmek (refresh) yeterlidir.
// ============================================================================
import * as api from './apiClient.js'
import { buildDocumentExportPath } from '../utils/documentView.js'

// --- Projeler ---------------------------------------------------------------
export const listProjects = () => api.get('/projects')
//  codePrefix: text_id onegi (orn. PRJ-01). Zorunludur; onerisi
//  GET /projects/prefix-suggestion?name= ile alinir. Yetki yoksa 403
//  CREATE_PROJECT_DENIED.
//  profile: belge profili ('general' | 'do178c' | 'empty'); verilmezse sunucu 'general' alir.
export const createProject = (
  name,
  description,
  codePrefix,
  profile,
  templateId,
  typePrefixes,
  documentTypeNames,
  expertModules,
) =>
  api.post('/projects', {
    name,
    description,
    codePrefix,
    ...(profile ? { profile } : {}),
    // Adım 10 (16 §3): kurum şablonu seçilirse profil şablonunkidir (sunucu uygular).
    ...(templateId ? { templateId } : {}),
    // Madde tipi kimlik önekleri (yalnız varsayılandan farklı olanlar gönderilir).
    ...(typePrefixes && Object.keys(typePrefixes).length ? { typePrefixes } : {}),
    // Belge adları / kısaltmaları (yalnız varsayılandan farklı olanlar): { '<tip>': { name?, shortCode? } }.
    ...(documentTypeNames && Object.keys(documentTypeNames).length ? { documentTypeNames } : {}),
    ...(expertModules ? { expertModules } : {}),
  })
export const suggestProjectPrefix = (name) => api.get('/projects/prefix-suggestion', { name })
//  Oturumdaki kullanicinin BU PROJEDEKI rolu + izin kumesi:
//  { roleKey, roleName, permissions, isProjectLead, canClassify }
export const getProjectAccess = (pid) => api.get(`/projects/${pid}/access`)
export const getProject = (pid) => api.get(`/projects/${pid}`)
export const updateProject = (pid, data) => api.patch(`/projects/${pid}`, data)
// L12: uzman modüllerin ekip (proje) varsayılanı — { <modül>: boolean } | null (yalnız Proje Yürütücüsü).
export const setProjectExpertModules = (pid, expertModules) =>
  api.patch(`/projects/${pid}/expert-modules`, { expertModules })
export const deleteProject = (pid, reason) => api.del(`/projects/${pid}`, { reason })
//  Silinen projelerin gerekce gecmisi (yalnizca PM, proje kapsami disinda).
export const listProjectDeletions = () => api.get('/project-deletions')
//  text_id kod onegini degistirir. migrateExisting=true ise MEVCUT
//  gereksinim/test/sozluk kodlari da yeni onege tasinir (numaralar korunur).
export const setCodePrefix = (pid, codePrefix, migrateExisting) =>
  api.post(`/projects/${pid}/code-prefix`, { codePrefix, migrateExisting })

// --- Dinamik Alanlar (Field / Disiplin) ------------------------------------
export const listFields = (pid) => api.get(`/projects/${pid}/fields`)
export const addField = (pid, name) => api.post(`/projects/${pid}/fields`, { name })
export const deleteField = (pid, id, reason) => api.del(`/projects/${pid}/fields/${id}`, { reason })

// --- Modular Oznitelikler (Priority / DAL Level / ozel alanlar) ------------
//  entityType: 'requirement' | 'testcase' | 'both'
export const listAttributes = (pid, entityType) =>
  api.get(`/projects/${pid}/attributes${entityType ? `?entityType=${entityType}` : ''}`)
export const createAttribute = (pid, payload) => api.post(`/projects/${pid}/attributes`, payload)
export const updateAttribute = (pid, id, payload) =>
  api.patch(`/projects/${pid}/attributes/${id}`, payload)
export const deleteAttribute = (pid, id, reason) =>
  api.del(`/projects/${pid}/attributes/${id}`, { reason })

// --- Gereksinimler ----------------------------------------------------------
export const listRequirements = (pid) => api.get(`/projects/${pid}/requirements`)
export const createRequirement = (pid, data) => api.post(`/projects/${pid}/requirements`, data)
// Iyimser eszamanlilik: kaydin `version` alani varsa istege `expectedVersion`
// olarak eklenir (yoksa govde DEGISMEZ). Surum uyusmazliginda backend 409
// `code: 'VERSION_CONFLICT'` doner.
export const withExpectedVersion = (data, record) =>
  record?.version != null && data?.expectedVersion === undefined
    ? { ...data, expectedVersion: record.version }
    : data
export const updateRequirement = (pid, id, data, record, ...config) =>
  api.put(`/projects/${pid}/requirements/${id}`, withExpectedVersion(data, record), ...config)
// Alt gereksinimi olan kayit: `opts.childPolicy` 'reject' (varsayilan, 409
// HAS_CHILDREN) | 'reparent' (+ `newParentId`) | 'cascade' (alt agac Cop Kutusu'na).
const childOpts = (opts) => {
  if (!opts || !opts.childPolicy) return {}
  const o = { childPolicy: opts.childPolicy }
  if (opts.childPolicy === 'reparent' && opts.newParentId !== undefined) {
    o.newParentId = opts.newParentId
  }
  return o
}
export const deleteRequirement = (pid, id, reason, opts) =>
  api.del(`/projects/${pid}/requirements/${id}`, { reason, ...childOpts(opts) })
export const bulkDeleteRequirements = (pid, ids, reason, opts) =>
  api.post(`/projects/${pid}/requirements/batch-delete`, { ids, reason, ...childOpts(opts) })
// Issue #120: secili gereksinimlere toplu atama (mode: add | replace | remove).
export const bulkAssignRequirements = (pid, ids, assigneeIds, mode) =>
  api.post(`/projects/${pid}/requirements/batch-assign`, { ids, assigneeIds, mode })

// --- PBS (Urun Agaci) — lazy-load hiyerarsi (Issue #9) ----------------------
//  Tum agac TEK seferde cekilmez: yalnizca kok dugumler, kullanici expand
//  ettikce alt seviyeler dinamik gelir. `parentId` yoksa kok dugumler doner.
export const listTreeChildren = (pid, parentId) =>
  api.get(`/projects/${pid}/requirements/tree`, parentId ? { parentId } : undefined)
export const getAncestors = (pid, id) => api.get(`/projects/${pid}/requirements/${id}/ancestors`)
//  Tasima: dongusel tasima / tip uyumsuzlugu 400, kilitli kayit 403 doner.
//  parentId = null => koke tasi.
export const moveRequirement = (pid, id, parentId) =>
  api.patch(`/projects/${pid}/requirements/${id}/move`, { parentId })
//  Bolme: orijinalin text_id'si ve tum baglari/testleri KORUNUR; yeni parcalar
//  ayni ust dugume baglanir ama Verifies/Assigned-To bagsiz baslar.
export const splitRequirement = (pid, id, newTitles) =>
  api.post(`/projects/${pid}/requirements/${id}/split`, { newTitles })
//  Birlestirme: en eski (createdAt) gereksinim hayatta kalir; digerlerinin tum
//  baglari + cocuklari ona aktarilir, sonra SILINIRLER (yikici islem).
export const mergeRequirements = (pid, ids, reason) =>
  api.post(`/projects/${pid}/requirements/merge`, { ids, reason })

// --- Bilesenler (Issue #138) ------------------------------------------------
//  Bilesen artik TURETILMEZ; kullanici olusturur. Gereksinim olmadan da var
//  olabilir, kendi altina alt bilesen alabilir ve sirasi kullanicinin
//  verdigi gibi kalir. Gereksinimler sonradan baglanir.
export const listComponents = (pid) => api.get(`/projects/${pid}/components`)
//  `autoPartNo`: Parca No verilmediyse sunucu bir numara ONERIP yazar; alan
//  bos birakilirsa bilesen numarasiz kalir (otomatik atama zorunlu degil).
export const createComponent = (pid, payload) => api.post(`/projects/${pid}/components`, payload)
export const updateComponent = (pid, id, payload) =>
  api.patch(`/projects/${pid}/components/${id}`, payload)
//  Alt bilesen ya da bagli gereksinim varsa 409 + etki ozeti doner; kullanici
//  onaylayinca `force` ile tekrar cagrilir. Gereksinimler SILINMEZ.
export const deleteComponent = (pid, id, reason, force = false) =>
  api.del(`/projects/${pid}/components/${id}`, { reason, force })
export const getComponentDeleteImpact = (pid, id) =>
  api.get(`/projects/${pid}/components/${id}/delete-impact`)
//  Kardesler arasi siralama — kullanicinin verdigi sira KALICIDIR.
export const reorderComponents = (pid, parentId, ids) =>
  api.post(`/projects/${pid}/components/reorder`, { parentId, ids })
//  Gereksinim <-> bilesen bagi; componentId = null bagi kaldirir.
export const linkRequirementsToComponent = (pid, componentId, requirementIds) =>
  api.post(`/projects/${pid}/components/link-requirements`, { componentId, requirementIds })
//  Otomatik numara yalnizca ONERIDIR: form bunu on-doldurur, kullanici siler
//  ya da degistirebilir.
export const suggestComponentPartNo = (pid, parentId) =>
  api.get(`/projects/${pid}/components/suggest-part-no`, parentId ? { parentId } : undefined)
//  Tek seferlik GECIS: PBS'ten turetilen bilesenleri kalici kayda cevirir.
export const importComponentsFromPbs = (pid) =>
  api.post(`/projects/${pid}/components/import-from-pbs`)

// --- Parca No (Issue #135) --------------------------------------------------
//  Bilesenler PBS agacindan turetildigi icin (#129) parca kimligi de o
//  dugumun uzerinde yasar (Requirement.partNo). Ayri bir sayfa/tablo yoktur;
//  her sey "Bilesenler" sayfasinda gerceklesir.
//  Numarasiz dugumlere numara atar (idempotent) — sayfa acilisinda cagirilir.
export const ensurePartNumbers = (pid) => api.post(`/projects/${pid}/part-numbers/ensure`)
//  Tutarlilik kontrolu: cakisan/bicimsiz/blok disi numaralar, ayni adli
//  kardesler, ustsuz dugum, dongu, derinlik asimi, numarasiz bilesen.
export const checkPartNumbers = (pid) => api.get(`/projects/${pid}/part-numbers/check`)
//  Elle duzenleme. Cakisma => 409, bicim ihlali => 400 (hicbir sey yazilmaz).
//  `partNoBlock`: bu dalin cocuklarina verecegi onek (orn. MODA -> "320").
export const setPartNo = (pid, id, payload) =>
  api.patch(`/projects/${pid}/requirements/${id}/part-no`, payload)
//  Parca No bicimi + kok blok adimi (proje bazli; yazma yalnizca PM).
export const getPartNoConfig = (pid) => api.get(`/projects/${pid}/part-no-config`)
export const setPartNoConfig = (pid, format, blockStep) =>
  api.put(`/projects/${pid}/part-no-config`, { format, blockStep })

// --- Sol menu duzeni (gruplar + sayfa yerlesimi, Issue #9 / Adim 6) --------
//  Okuma herkese acik; degisiklikler yalnizca PM'e (backend requirePM).
//  Sayfa anahtarlari SABIT — kullanici yalnizca gruplama yapar.
export const getNav = (pid) => api.get(`/projects/${pid}/nav`)
export const materializeNav = (pid) => api.post(`/projects/${pid}/nav/materialize`)
export const createNavGroup = (pid, name) => api.post(`/projects/${pid}/nav/groups`, { name })
export const updateNavGroup = (pid, id, data) =>
  api.patch(`/projects/${pid}/nav/groups/${id}`, data)
export const deleteNavGroup = (pid, id) => api.del(`/projects/${pid}/nav/groups/${id}`)
//  Sayfa ekleme: sabit temel tip (pageKey) + istege bagli ozel ad ve Alan
//  filtresi. Ayni tipten birden fazla sayfa eklenebilir.
export const addNavItem = (pid, data) => api.post(`/projects/${pid}/nav/items`, data)
export const updateNavItem = (pid, id, data) => api.patch(`/projects/${pid}/nav/items/${id}`, data)
//  Menuden kaldirir; gereksinim/test VERILERINE dokunmaz.
export const deleteNavItem = (pid, id) => api.del(`/projects/${pid}/nav/items/${id}`)

// --- Kayitli Gorunumler (Saved Views, Issue #105) --------------------------
//  Bir liste sayfasinin (navKey) filtre + sutun + satir duzenini isimle
//  kalici saklar. Kisisel gorunumler kullanici bazlidir; scope='project'
//  olanlar proje geneli (paylasilan) gorunumlerdir (yalnizca PM yonetir).
export const listViews = (pid, navKey) =>
  api.get(`/projects/${pid}/views`, navKey ? { navKey } : undefined)
export const createView = (pid, payload, config) =>
  config === undefined
    ? api.post(`/projects/${pid}/views`, payload)
    : api.post(`/projects/${pid}/views`, payload, config)
export const updateView = (pid, id, payload) => api.patch(`/projects/${pid}/views/${id}`, payload)
export const setDefaultView = (pid, id) => api.post(`/projects/${pid}/views/${id}/default`)
export const deleteView = (pid, id) => api.del(`/projects/${pid}/views/${id}`)

// --- Test Senaryolari -------------------------------------------------------
export const listTestCases = (pid) => api.get(`/projects/${pid}/testcases`)
/** Tek test senaryosu (404: yok / gizlilik nedeniyle gorunmuyor). */
export const getTestCase = (pid, id, config) =>
  config === undefined
    ? api.get(`/projects/${pid}/testcases/${id}`)
    : api.get(`/projects/${pid}/testcases/${id}`, undefined, config)
export const createTestCase = (pid, data, config) =>
  config === undefined
    ? api.post(`/projects/${pid}/testcases`, data)
    : api.post(`/projects/${pid}/testcases`, data, config)
export const updateTestCase = (pid, id, data, record, ...config) =>
  api.put(`/projects/${pid}/testcases/${id}`, withExpectedVersion(data, record), ...config)
// Kosumlar (append-only): yeni kosum kaydi ve gecmis. Dogrulama sonucu
// yalnizca burada kaydedilir; tanim onayindan bagimsizdir.
export const listTestRuns = (pid, id) => api.get(`/projects/${pid}/testcases/${id}/runs`)
export const recordTestRun = (pid, id, body) =>
  api.post(`/projects/${pid}/testcases/${id}/runs`, body)
export const deleteTestCase = (pid, id, reason) =>
  api.del(`/projects/${pid}/testcases/${id}`, { reason })
export const bulkDeleteTestCases = (pid, ids, reason) =>
  api.post(`/projects/${pid}/testcases/batch-delete`, { ids, reason })
// Issue #120: secili test senaryolarina toplu atama.
export const bulkAssignTestCases = (pid, ids, assigneeIds, mode) =>
  api.post(`/projects/${pid}/testcases/batch-assign`, { ids, assigneeIds, mode })

// --- Cop Kutusu (soft-delete; sunucuda geri alinabilir) ---------------------
//  entityType: 'requirement' | 'testcase' | 'glossary'. Purge yalniz PM.
//  Sayfalama: `params` = { limit, cursor }; sunucu { data, nextCursor, total }
//  doner (eski sunucu duz dizi dondurebilir -> normalizePage ikisini de kabul eder).
export const listTrash = (pid, entityType, params) => {
  const query = { ...(entityType ? { entityType } : {}), ...(params || {}) }
  return api.get(`/projects/${pid}/trash`, Object.keys(query).length ? query : undefined)
}
// `opts.withChildren`: gereksinimin birlikte silinen alt agacini da geri getirir
// (yanit `restoredChildren[]`).
export const restoreTrashItem = (pid, entityType, id, opts) =>
  api.post(
    `/projects/${pid}/trash/${entityType}/${id}/restore`,
    opts?.withChildren ? { withChildren: true } : {},
  )
// Test senaryosunun kosum kayitlari (kanit) varsa sunucu 409 `HAS_EVIDENCE`
// (`details.runs`) doner; kullanici acikca onaylayinca `purgeEvidence: true`
// ile tekrar gonderilir.
export const purgeTrashItem = (pid, entityType, id, reason, opts) =>
  api.del(`/projects/${pid}/trash/${entityType}/${id}`, {
    reason,
    ...(opts?.purgeEvidence ? { purgeEvidence: true } : {}),
  })

// --- Izlenebilirlik baglari -------------------------------------------------
export const listLinks = (pid) => api.get(`/projects/${pid}/links`)
export const createLink = (pid, body, config) =>
  config === undefined
    ? api.post(`/projects/${pid}/links`, body)
    : api.post(`/projects/${pid}/links`, body, config)
export const bulkCreateLinks = (pid, body) => api.post(`/projects/${pid}/links/batch`, body)
export const deleteLink = (pid, id, reason) => api.del(`/projects/${pid}/links/${id}`, { reason })

// --- Sozluk (Glossary) ------------------------------------------------------
export const listGlossary = (pid) => api.get(`/projects/${pid}/glossary`)
export const createGlossary = (pid, data) => api.post(`/projects/${pid}/glossary`, data)
export const updateGlossary = (pid, id, data) => api.put(`/projects/${pid}/glossary/${id}`, data)
export const deleteGlossary = (pid, id, reason) =>
  api.del(`/projects/${pid}/glossary/${id}`, { reason })
export const bulkDeleteGlossary = (pid, ids, reason) =>
  api.post(`/projects/${pid}/glossary/batch-delete`, { ids, reason })

// Issue #97: proje-bazli Roles ve Personnel servisleri KALDIRILDI.
// Rol/izin yonetimi admin konsolundaki SystemRole ekranindan (Issue #101);
// proje uyeligi ProjectMember tablosundan yonetilir (#103 kapsami).

// --- Proje uyeligi (Issue #103) --------------------------------------------
//  PM projeye uye ekler/cikarir; normal kullanici yalnizca uye oldugu projeleri
//  gorur (backend GET /projects bu filtreyi zaten uygular).
export const listMembers = (pid) => api.get(`/projects/${pid}/members`)
//  Roller proje bazlidir: uye eklerken rol secilir (GET /roles), sonradan
//  PATCH ile degistirilir. Son proje yoneticisi cikarilamaz/dusurulemez
//  (409 LAST_PROJECT_LEAD).
export const listRoles = () => api.get('/roles')
export const addMember = (pid, userId, roleKey) =>
  api.post(`/projects/${pid}/members`, roleKey ? { userId, roleKey } : { userId })
export const updateMemberRole = (pid, userId, roleKey) =>
  api.patch(`/projects/${pid}/members/${userId}`, { roleKey })
export const removeMember = (pid, userId) => api.del(`/projects/${pid}/members/${userId}`)
//  PM'in uye ekleme listesi: aktif, PM-olmayan kullanicilar.
export const listUserDirectory = () => api.get('/users/directory')
//  Atanabilir kisiler (proje uyeleri) — Issue #97/A: Personnel yerine User.
//  PM dahil tum oturumlar okuyabilir (picker/gosterim icin).
export const listAssignees = (pid) => api.get(`/projects/${pid}/assignees`)

// --- Onay (consensus onay + kilitleme) --------------------------------------
export const listApprovals = (pid) => api.get(`/projects/${pid}/approvals`)
// 07-belge-onayi §5.2: madde başı oy kapandı (409 APPROVAL_VIA_DOCUMENT / NOT_IN_DOCUMENT); yalnız
// belgesiz eski maddede `action:'withdraw'` ile eski oyu geri çekmek için kullanılır.
export const voteApproval = (pid, body) => api.post(`/projects/${pid}/approvals/vote`, body)
// Onay politikasi: dort-goz ilkesi, elektronik imza, asgari onaylayan sayisi.
export const getApprovalPolicy = (pid) => api.get(`/projects/${pid}/approval-policy`)
export const setApprovalPolicy = (pid, body) => api.put(`/projects/${pid}/approval-policy`, body)
export const unlockApproval = (pid, body) => api.post(`/projects/${pid}/approvals/unlock`, body)
export const approvalMatrix = (pid, entityType, entityId) =>
  api.get(`/projects/${pid}/approvals/matrix?entityType=${entityType}&entityId=${entityId}`)
// A6: bekleyen daveti geri çek — body: { entityType, entityId, userId } (davet eden, Proje Yürütücüsü, Yönetici).
export const withdrawApprovalInvite = (pid, body) =>
  api.post(`/projects/${pid}/approvals/invite/withdraw`, body)
// Belge onayı uçları: services/documentApprovalService.js.

// --- Audit ------------------------------------------------------------------
//  Sunucu { data, nextCursor, total } doner (limit<=500, cursor, q, action,
//  entityType, entityId; total yalniz ilk sayfada). Eski sunucu duz dizi
//  dondurebilir: normalizePage ikisini de kabul eder.
export const listAuditPage = (pid, params) => api.get(`/projects/${pid}/audit`, params)
// Duz dizi isteyenler (pano "son hareketler") icin: yalniz satirlar.
export const listAudit = async (pid, params) => {
  const res = await api.get(`/projects/${pid}/audit`, params)
  return Array.isArray(res) ? res : res?.data || []
}
//  Denetim kaydi disa aktarimi: format 'xlsx' | 'csv' | 'jsonl'; filtreler ve `lang` params icinde.
//  Uc yoksa (404) cagiran "kullanilamiyor" mesaji gosterir.
export const exportAudit = (pid, format, params) =>
  api.downloadFile(`/projects/${pid}/audit/export`, {
    params: { format, ...(params || {}) },
    fallbackName: `audit.${format}`,
  })

// --- Issue #57: Versiyon Gecmisi (SCD4) + Suspect baglar -------------------
//  Gereksinimin versiyon gecmisi (salt okunur; desc sirali).
export const getRequirementHistory = (pid, requirementId) =>
  api.get(`/projects/${pid}/requirements/${requirementId}/history`)
//  Bir gereksinimin TUM supheli baglarini temizle (approve izni gerekir).
export const clearSuspectLinks = (pid, requirementId, reason) =>
  api.post(`/projects/${pid}/requirements/${requirementId}/clear-suspect`, { reason })
//  TEK bir supheli bagi temizle (approve izni gerekir).
export const clearLinkSuspect = (pid, linkId, reason) =>
  api.post(`/projects/${pid}/links/${linkId}/clear-suspect`, { reason })

// --- Cascade durum yeniden hesabi (manuel tetik) ---------------------------
export const recompute = (pid) => api.post(`/projects/${pid}/recompute`)

// --- ReqIF Integration ------------------------------------------------------
//  file: .reqif / .reqifz (ZIP) / .xml — ikili (binary) guvenli oldugu icin
//  multipart/form-data ile gonderilir (JSON govdesi .reqifz'i tasiyamaz).
//  importType: REQ_TYPE degerlerinden biri — dosyadaki TUM nesneler bu
//  gereksinim tipi olarak ice aktarilir (DOORS modulleri genelde tek bir
//  hiyerarsi seviyesini temsil eder).
export const importReqIF = (pid, file, importType) => {
  const formData = new FormData()
  formData.append('file', file)
  if (importType) formData.append('importType', importType)
  // Buyuk ReqIF/.reqifz dosyalari varsayilan 20 sn'yi asabilir.
  return api.upload(`/projects/${pid}/traceability/import/reqif`, formData, { timeout: 120000 })
}

// --- Etki Analizi (Issue #46) -----------------------------------------------
// Backend Recursive CTE ile hesaplanan etki agaci; buyuk veri setlerinde
// tarayiciyi kilitlemeden agaci server-side kurar.
// Test kökü: GET /impact?itemId=<id>&itemType=testcase (yanıt: rootType, verifies[], yukarı zincir).
export const getImpact = (pid, id, itemType = 'requirement') =>
  itemType === 'testcase'
    ? api.get(`/projects/${pid}/impact`, { itemId: id, itemType: 'testcase' })
    : api.get(`/projects/${pid}/impact`, { reqId: id })

// --- Snapshots / Baseline (Issue #8, #128) -----------------------------------
// Sürüm / baseline altyapısı: snapshot olusturma, listeleme, detay, silme.
// Sunucu varsayilan olarak 20 (en fazla 100) kayit dondurur: { data, total, take, skip }.
// `page` verilmezse sunucu varsayilani; tum liste icin `listAllSnapshots`.
export const listSnapshots = (pid, page) => api.get(`/projects/${pid}/snapshots`, page)
//  payload: { name, label, description, isBaseline, reason, modules }
//  Baseline icin gerekce ZORUNLUDUR (backend 400 doner).
//  KAPSAM (#128): `modules` verilmezse tum proje dondurulur. Tek modul ->
//  tek baseline; birden cok modul -> modul basina bir baseline ve hepsini
//  toplayan bir BASELINE SET (yanitta `set` + `snapshots` doner).
export const createSnapshot = (pid, payload) =>
  api.post(`/projects/${pid}/snapshots`, typeof payload === 'string' ? { name: payload } : payload)
//  Modul baseline'larini toplayan setler (orn. "CDR paketi").
export const listBaselineSets = (pid) => api.get(`/projects/${pid}/baseline-sets`)
//  Detay SAYFALIDIR: { items, itemCounts, itemsTotal, itemsPage }. `params`:
//  itemsSkip, itemsTake (<=5000), entityType, items (page|none|all).
export const getSnapshot = (pid, snapshotId, params) =>
  api.get(`/projects/${pid}/snapshots/${snapshotId}`, params)
//  Yalnizca UST VERI (ad/etiket/aciklama/baseline isareti) degisir; snapshot
//  ICERIGI asla degismez.
export const updateSnapshot = (pid, snapshotId, payload) =>
  api.patch(`/projects/${pid}/snapshots/${snapshotId}`, payload)
//  Baseline dondurulmustur: silmek icin `force: true` (ozel izin) gerekir.
export const deleteSnapshot = (pid, snapshotId, reason, force = false) =>
  api.del(`/projects/${pid}/snapshots/${snapshotId}`, { reason, force })

// --- Baseline geri yukleme (restore, Issue #128) -----------------------------
//  Onizleme HICBIR SEY yazmaz: kac kayit eklenecek/guncellenecek/silinecek
//  ve hangi kayitlar (entries) — kismi secim bu liste uzerinden yapilir.
export const getRestorePreview = (pid, snapshotId, selection = null) =>
  api.get(
    `/projects/${pid}/snapshots/${snapshotId}/restore-preview`,
    selection?.length ? { selection: selection.join(',') } : undefined,
  )
//  Uygulama: gerekce zorunlu, oncesinde otomatik guvenlik kopyasi alinir,
//  tek transaction icinde yurur.
//  KISMI restore (#128): `selection` verilirse yalnizca o kayitlar geri
//  yuklenir ve HICBIR SEY SILINMEZ.
export const restoreSnapshot = (pid, snapshotId, reason, selection = null) =>
  api.post(`/projects/${pid}/snapshots/${snapshotId}/restore`, {
    reason,
    ...(selection?.length ? { selection } : {}),
  })

// --- Fark raporu (diff, Issue #128) ------------------------------------------
//  from/to: snapshot id ya da 'live' (canli durum). Taraflardan biri MODUL
//  kapsamliysa fark yalnizca o modul(ler) uzerinden okunur.
export const getSnapshotDiff = (pid, from, to) =>
  api.get(`/projects/${pid}/snapshots-diff`, { from, to })

// --- Kayit uzerinde baseline gorunurlugu (Issue #128, madde 5) ---------------
//  "Bu kayit hangi baseline'larin icinde kaldi?" Kayda bir sey yazilmaz;
//  cevap snapshot iceriginden okunur.
export const listEntityBaselines = (pid, entityType, entityId) =>
  api.get(`/projects/${pid}/entity-baselines/${entityType}/${entityId}`)
//  Kaydin o baseline'daki hali + canli halle ALAN BAZINDA farki.
export const getEntityBaselineDetail = (pid, entityType, entityId, snapshotId) =>
  api.get(`/projects/${pid}/entity-baselines/${entityType}/${entityId}/${snapshotId}`)

// --- Dokuman Kutuphanesi (PDF / Excel) --------------------------------------
//  Belgeler backend'de (PostgreSQL) saklanir; bir kez yuklenen belge silinene
//  kadar listede kalir, yeni yuklemeler kutuphaneye eklenir.
export const listDocuments = (pid, config) =>
  config
    ? api.get(`/projects/${pid}/documents`, undefined, config)
    : api.get(`/projects/${pid}/documents`)

/** Bilgisayardan secilen bir dosyayi (File) projenin kutuphanesine yukler. */
export const uploadDocument = (
  pid,
  file,
  description = '',
  onProgress,
  clearanceLevel,
  imageDocumentId,
) => {
  const form = new FormData()
  form.append('file', file)
  if (description) form.append('description', description)
  if (clearanceLevel != null) form.append('clearanceLevel', String(clearanceLevel))
  if (imageDocumentId) form.append('imageDocumentId', imageDocumentId)
  return api.upload(`/projects/${pid}/documents`, form, {
    // Buyuk PDF/Excel yuklemeleri varsayilan 20sn'yi asabilir.
    timeout: 120000,
    onUploadProgress: onProgress
      ? (e) => onProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0)
      : undefined,
  })
}

/** Belgeyi Blob olarak indirir (Authorization basligi gerektigi icin fetch degil). */
export const downloadDocument = (pid, id, config) =>
  api.downloadBlob(`/projects/${pid}/documents/${id}/download`, { timeout: 120000, ...config })

/**
 * Belgenin gizlilik seviyesini degistirir (yalniz PM). Seviye yukselirken
 * alinti sizacaksa 409 `CITATIONS_EXPOSED` doner; `scrubCitations: true` ile
 * tekrar gonderilirse alintilar gizlenir (yanit: belge + `scrubbed: n`).
 */
export const updateDocumentClearance = (pid, id, body) =>
  api.patch(`/projects/${pid}/documents/${id}`, body)

export const deleteDocument = (pid, id, reason) =>
  api.del(`/projects/${pid}/documents/${id}`, { reason })

/** Excel belgesini sayfa-ici onizleme icin satir dizisine cevirtir (backend). */
export const previewDocument = (pid, id) => api.get(`/projects/${pid}/documents/${id}/preview`)

/**
 * Belgeden cikarilmis duz metni getirir. Kullanici bu metin uzerinde secim
 * yapip gereksinim olusturur; secimin karakter araligi kaynak olarak saklanir.
 */
export const getDocumentText = (pid, id) => api.get(`/projects/${pid}/documents/${id}/text`)

// --- Yorumlar (ana varliklar uzerinde ekip ici iletisim) -------------------
//  GENERIC: ayni uclar tum varlik tipleri icin kullanilir (entityType +
//  entityId). Yazar SUNUCUDA belirlenir; istemci authorId/authorName GONDERMEZ.
export const listComments = (pid, entityType, entityId) =>
  api.get(`/projects/${pid}/comments`, entityType ? { entityType, entityId } : undefined)
export const addComment = (pid, entityType, entityId, text) =>
  api.post(`/projects/${pid}/comments`, { entityType, entityId, text })
//  Silme MEVCUT "gerekce zorunlu" kuralina tabidir (bkz. ReasonModal).
// Yalniz yorumun YAZARI duzenleyebilir (baskasi icin 403).
export const updateComment = (pid, commentId, text) =>
  api.patch(`/projects/${pid}/comments/${commentId}`, { text })
export const deleteComment = (pid, commentId, reason) =>
  api.del(`/projects/${pid}/comments/${commentId}`, { reason })

// --- Belge Gorunumu disa aktarma (docx / yazdirilabilir html) --------------
//  Donus: { blob, filename, contentType }. 413 = belge cok buyuk.
export const exportDocument = (pid, opts, onDownloadProgress) =>
  api.downloadFile(buildDocumentExportPath(pid, opts), {
    ...(onDownloadProgress && { onDownloadProgress }),
    fallbackName: `Doküman.${opts?.format === 'html' ? 'html' : 'docx'}`,
  })

// --- Hiyerarsi tutarliligi ---------------------------------------------------
//  check: { ok, counts, byCode, issues:[{code, requirement?, candidates?}] }
//  reconcile (yalniz PM): { linksCreated, parentsSet, remaining }
export const getHierarchyCheck = (pid) => api.get(`/projects/${pid}/hierarchy/check`)
export const reconcileHierarchy = (pid) => api.post(`/projects/${pid}/hierarchy/reconcile`, {})

// Toplu gereksinim olusturma (belge maddelerinden): tek transaction, satir bazli sonuc.
//  body: { items:[{ref,type,title,description,field?,sourceDocumentId?,sourceQuote?,sourceStart?,sourceEnd?,
//          parentId?,attributes?}], batchId?, skipDuplicates?, atomic? }
export const bulkCreateRequirements = (pid, body) =>
  api.post(`/projects/${pid}/requirements/bulk`, body, { timeout: 120000 })
