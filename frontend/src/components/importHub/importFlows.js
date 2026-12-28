// ============================================================================
//  importFlows.js — İçe aktar merkezi kartlarının tanımı (2b-3, K-1). Her akış mevcut bir akışa
//  YÖNLENDİRİR; yinelenmez. permission: kartı etkinleştiren izin(ler) — { key, components? }.
//    kind 'page'  → sayfa anahtarı (dosya importHandoff ile devredilir)
//    kind 'modal' → merkezde açılan mevcut modal (RequirementImportModal / ViewUpdateModal)
// ============================================================================
import { getModel } from '../../utils/dataModelStore.js'

export const FLOW_DEFS = {
  customerDoc: {
    kind: 'page',
    page: 'ingestion',
    handoff: 'ingestion',
    formats: '.pdf · .docx · .xlsx · .csv · .txt · .md · .png · .jpg · .tif',
  },
  requirementSheet: {
    kind: 'modal',
    formats: '.xlsx · .xls · .csv',
  },
  viewUpdate: {
    kind: 'modal',
    formats: '.xlsx',
  },
  reimport: {
    kind: 'page',
    page: 'reimport',
    handoff: 'reimport',
    formats: '.xlsx · .xls · .csv · .reqif · .reqifz · .xml',
  },
  traceability: {
    kind: 'page',
    page: 'traceability-import',
    handoff: 'traceability',
    formats: '.reqif · .reqifz · .xml · .xlsx',
  },
  roundTrip: {
    kind: 'page',
    page: 'roundtrip',
    handoff: 'roundtrip',
    formats: '.docx',
  },
  doors: {
    kind: 'page',
    page: 'doors-import',
    handoff: 'doors',
    formats: '.reqif · .reqifz · .xml · .csv · .tsv · .xlsx',
  },
  captureRules: {
    kind: 'page',
    page: 'capture-rules',
    handoff: 'captureRules',
    formats: '.json',
  },
  ai: {
    kind: 'page',
    page: 'documents',
    handoff: 'ai',
    formats: '.pdf · .txt · .md · .csv · .json',
  },
}

const REQ_PAGES = ['req-system']

/** Akış için kullanıcının izni var mı? (`can`: AuthContext). Sunucu yine de denetler. */
export function flowAllowed(flow, can, ctx = {}) {
  switch (flow) {
    case 'customerDoc':
      return Boolean(can('ingest_document'))
    case 'requirementSheet':
      return REQ_PAGES.some((p) => can('read', p) && (can('add_requirement', p) || can('write', p)))
    case 'viewUpdate':
    case 'reimport':
      return REQ_PAGES.some((p) => can('read', p) && can('write', p))
    case 'traceability':
      // Excel creates Verifies links. ReqIF uses the project's authoring type.
      return Boolean(can('link_verifies') || getModel().authoringType('requirement', can))
    case 'roundTrip': {
      // Keep the proposal path for reviewers. Applying changes still checks write.
      if (!can('read')) return false
      if (can('review') || can('manage_documents')) return true
      const model = getModel()
      return model.reqTypes({ active: false }).some((key) => can('write', model.componentOf(key)))
    }
    case 'doors':
      // Sunucu: önizle / uygula / profil yönetimi = proje lideri ya da `ingest_document`.
      return Boolean(ctx.isProjectLead || can('ingest_document'))
    case 'captureRules':
      return Boolean(can('ingest_document') || can('read'))
    case 'ai':
      return REQ_PAGES.some((p) => can('read', p) && can('add_requirement', p))
    default:
      return true
  }
}
