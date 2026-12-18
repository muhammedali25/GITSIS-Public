// ============================================================================
//  verificationFollowService.js — "Etkiden doğrulamaya" takibinin (S3) okuyucusu.
//  YALNIZ mevcut GET uçlarını çağırır; yazma isteği yoktur:
//    GET …/requirements/:id                         planlanan yöntem, sürüm
//    GET …/impact/requirement/:id?direction=down&depth=1&linkTypes=<doğrulama>
//                                                   doğrulayan testler, bağ şüphesi,
//                                                   gizli doğrulayıcı SAYISI
//    GET …/requirements/:id/versions                son içerik değişikliği
//    GET …/requirements/:id/verification-activities A / I / D faaliyet kayıtları
//    GET …/testcases/:id/runs                       her görünür test için koşumlar
//  Etki ucu okunamazsa takip kurulamaz (hata fırlatılır); diğer parçalar
//  okunamazsa `null` döner ve görünüm "bilinmiyor" der.
// ============================================================================
import * as api from './apiClient.js'
import { getImpactReport } from './changeService.js'
import { listTestRuns } from './dataService.js'
import { listItemVersions } from './docBaselineService.js'
import { listRequirementVerificationActivities } from './verificationActivityService.js'

export const FOLLOW_TEST_LIMIT = 50
export const FOLLOW_ACTIVITY_LIMIT = 100

const settle = (promise) =>
  promise.then(
    (value) => value,
    () => null,
  )

export async function loadVerificationFollow(projectId, requirementId, { linkTypes } = {}) {
  const pid = encodeURIComponent(projectId)
  const rid = encodeURIComponent(requirementId)
  const [impact, requirement, versions, activities] = await Promise.all([
    getImpactReport(projectId, 'requirement', requirementId, {
      direction: 'down',
      depth: 1,
      linkTypes: linkTypes?.length ? linkTypes : ['Verifies'],
      include: ['runs'],
      limit: FOLLOW_TEST_LIMIT,
    }),
    settle(api.get(`/projects/${pid}/requirements/${rid}`)),
    settle(listItemVersions(projectId, 'requirement', requirementId)),
    settle(
      listRequirementVerificationActivities(projectId, requirementId, {
        limit: String(FOLLOW_ACTIVITY_LIMIT),
      }),
    ),
  ])
  const tests = (impact?.nodes || []).filter((n) => n.entityType === 'testcase' && n.id)
  const runs = await Promise.all(tests.map((t) => settle(listTestRuns(projectId, t.id))))
  const runsByTest = Object.fromEntries(tests.map((t, i) => [t.id, runs[i]]))
  return { impact, requirement, versions, activities, runsByTest }
}
