// ============================================================================
//  recordPlaceService.js — Bir kaydın belgedeki yerini okur (utils/recordPlace.js için).
//  Sunucunun tek kayıt uçları `documentPlacement: { documentId, nodeId, code, title } | null` döner;
//  görünürlük ve okuma izni sunucudadır (gizli / silinmiş kayıt 404).
// ============================================================================
import * as api from './apiClient.js'

export const getRecordWithPlacement = (projectId, kind, id) =>
  api.get(
    `/projects/${projectId}/${kind === 'testcase' ? 'testcases' : 'requirements'}/${encodeURIComponent(id)}`,
  )
