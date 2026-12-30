import { normalizeDocumentClassification } from './documentClassification.js';
import { cmsBridgeRouter, cmsExtRouter, enqueueDocumentUpdatesTx, startCmsOutboxWorker } from './cmsBridge.js';
import { maskVersionSources } from './whatIfPublication.js';
import { enableLowerLevelIngestion } from './docTypeMigrations.js';
// ============================================================================
//  server.js  —  Express + Prisma REST API. Tum kaynaklar PROJE bazli izole.
//  Taban yol: /api
//    Auth:      POST /api/auth/register, POST /api/auth/login, GET /api/users
//    Projeler:  GET/POST /api/projects, GET/PATCH/DELETE /api/projects/:pid
//               GET /api/projects/prefix-suggestion?name=  (Faz 0, Y-8)
//    Faz 0 (Karar 4, proje bazli rol):
//               GET /api/projects/:pid/access  (cagiranin bu projedeki izinleri)
//               GET/POST /api/projects/:pid/members, PATCH/DELETE .../members/:userId
//               GET /api/roles (rol sablonlari), GET /api/taxonomy (bag adlari)
//               GET /api/admin/projects, POST /api/admin/projects/:projectId/lead
//    Proje alti (hepsi /api/projects/:pid/...):
//        fields         (GET/POST/DELETE)
//        requirements   (GET/POST/GET:id/PUT:id/DELETE:id)
//        components     (GET/POST/PATCH:id/DELETE:id, POST /reorder,
//                        POST /link-requirements, POST /import-from-pbs,
//                        GET /suggest-part-no)  -> ELLE tanimli bilesen (#138)
//                        + urun agaci: POST :id/move, GET/POST :id/documents,
//                        DELETE :id/documents/:documentId; GET /component-documents,
//                        GET/PUT /component-levels (08-urun-agaci-tasarimi)
//        part-numbers   (POST /ensure, GET /check)  -> Parca No (#135)
//        part-no-config (GET/PUT)  -> Parca No bicimi (PM)
//        testcases      (GET/POST/PUT:id/DELETE:id)
//                        :id/runs (GET/POST), :id/runs/:runId (GET)  -> K7 kosum kaydi
//        testruns       (GET)  -> proje geneli kosum listesi (K7)
//        glossary       (GET/POST/PUT:id/DELETE:id)
//        links          (GET/POST/DELETE:id)
//        documents      (GET/POST/GET:id/download/DELETE:id)
//        comments       (GET/POST/DELETE:id)  -> generic entityType+entityId
//        audit          (GET/POST)
//        snapshots      (GET/POST/GET:id/PATCH:id/DELETE:id,
//                        :id/restore-preview, :id/restore)  -> #8, #128
//                        POST gövdesi `modules` ile MODUL baseline'i alir.
//        baseline-sets  (GET)  -> modul baseline'larini toplayan setler (#128)
//        snapshots-diff (GET ?from=&to=)  -> baseline farki (#128)
//        entity-baselines (GET :entityType/:entityId[/:snapshotId])
//                        -> kaydin icinde oldugu baseline'lar + alan farki (#128)
//        recompute      (POST)  -> tum durumlari yeniden hesaplar (cascade)
// ============================================================================
// OPS-15: backend/.env (yalniz gelistirme) diger modullerden ONCE yuklenir.
import './env.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { Prisma } from '@prisma/client';
import { createPrismaClient, verifySecuritySchema } from './db.js';
import { logger, requestLogger } from './logger.js';
import {
  STATUS,
  REQ_TYPES,
  TEST_TYPES,
  LINK_TYPES,
  LINK_TYPE_LABELS,
  SATISFIES_PARENT_OF,
  SATISFIES_ALLOWED_PARENTS,
  VERIFIES_TARGET_TYPES,
  ASSIGNABLE_REQ_TYPES,
  isValidClearanceLevel,
} from './constants.js';
// 1b: tip / bag tipi / kural sorulari tek cozumleyiciden (dataModel.js). constants.js
// yalniz /api/taxonomy (yerlesik) ve tohum icindir.
import { applyConsensusAutomationsTx } from './workflowAutomation.js';
import {
  componentKeyOf,
  currentModel,
  dataModelScope,
  getModel,
  TREE_LINK_TYPE,
  VERIFICATION_LINK_TYPE,
} from './dataModel.js';
import { dataModelRouter } from './dataModelRoutes.js';
import { verificationRouter } from './verification.js';
import { testResultImportRouter } from './testResultImport.js';
import { hazardRouter } from './hazardRoutes.js';
import { metricsRouter, runDailySnapshots, runDueScheduledReports } from './metrics.js';
import { overviewRouter } from './overview.js';
import {
  projectTemplateRouter,
  projectTemplateSaveRouter,
  loadUsableTemplate,
  applyProjectTemplateTx,
} from './projectTemplates.js';
import {
  loadPasswordPolicy,
  savePasswordPolicy,
  normalizePasswordPolicy,
  assertPasswordPolicy,
  assertNotReused,
  recordPasswordChangeTx,
  passwordAge,
  describePolicy,
  isDefaultPolicy,
  DEFAULT_PASSWORD_POLICY,
} from './passwordPolicy.js';
import { workflowRouter, assertWorkflowAllowsEditTx, applyApprovalResetTx } from './workflowRoutes.js';
import { searchRouter, meSearchRouter } from './search.js';
import { queryRouter, visibleSuspectCounts } from './queryRoutes.js';
import { cellEditRouter } from './cellEdit.js';
import { assertMapItemLink } from './mapItemLinks.js';
import { registerLinkOps, bulkLinkRouter, linkEndpointReadable, linkPermitted, linkRemovalScope } from './linkOps.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import {
  listTadRequirements,
  prepareTadUpdateTx,
  withTadWriteScope,
  hasTadLinkInput,
  tadImportCodes,
} from './tadLinks.js';
import { matchesTadSeries } from './tadImport.js';
import { itemTimelineRouter } from './itemTimeline.js';
import { sinceLastVisitRouter, meSinceLastVisitRouter } from './sinceLastVisit.js';
import { meShellRouter } from './meShell.js';
import { docInsightsRouter } from './docInsights.js';
import { verificationActivityRouter } from './verificationActivityRoutes.js';
import {
  AUDIT_COLUMNS,
  AUDIT_EXPORT_MAX,
  AUDIT_WIDTHS,
  auditRows,
  historyFileName,
  infoRows,
  streamHistoryXlsx,
  tooLarge as auditTooLarge,
} from './auditExport.js';
import { archivableActivityAuditWhere, exportAuditMetadata, projectAuditReader } from './verificationActivityAudit.js';
import { nonHazardAuditRow } from './hazardAuditScope.js';
// Adim 13: denetim paketi + amac bazinda kanit tablosu (sozlesme 21).
import { auditPackageRouter, startAuditPackageJobWorker } from './auditPackages.js';
import { reportRetentionRouter, startReportRetentionWorker } from './reportRetention.js';
import { auditObjectiveRouter } from './auditObjectives.js';
import { seedDataModel } from './dataModelProfiles.js';
import { PREFIX_RE as ITEM_TYPE_PREFIX_RE } from './dataModelRoutes.js';
import { validateLink, validateParentType } from './logic.js';
import { withTadDefs, tadValues } from './tadFields.js';
import { prepareTadText } from './tadText.js';
import { recomputeStatusesBulk, getRequiredVoters } from './cascade.js';
// K7 (TRC-07/08/22, DOM-01): test tanimi (onay ekseni) <-> kosum (dogrulama ekseni).
import {
  normalizeTestDefinition,
  testRunErrorCode,
  TEST_CONTENT_FIELDS,
  TEST_DEFINITION_FIELDS,
  createTestRun,
  listRunsOfTest,
  listProjectRuns,
  LIMITS as TEST_RUN_LIMITS,
  getRun,
} from './testRuns.js';
// Issue #126: oylarin (approve/reject/changes/pending davet) tek yorumlama noktasi.
import {
  summarizeApprovals,
  DECISION,
  VOTE_DECISIONS,
  CHANGES_COMMENT_MIN,
  decisionOf,
  resetVotes,
  authorizeVote,
  authorizeSignedAction,
  consensusOptions,
  NO_SIGNATURE,
  reconcileApprovalPool,
  reconcileApprovalPoolAll,
  projectsOfUser,
  projectsOfRole,
  APPROVAL_ERROR_CODES,
} from './approvals.js';
import approvalPolicyRoutes, { lockedLeadScope } from './approvalPolicy.js';
import { approvalFlowRouter, notifyReturnedTx } from './approvalFlow.js';
import { qdmsWorkflowRouter } from './qdmsWorkflow.js';
import { qdmsLegacyApprovalGuard } from './qdmsGuard.js';
import { canEditTree, componentWrite, archiveBranch, deletedBranches, restoreBranch } from './componentRecovery.js';
import { qdmsWriteError } from './chainCommon.js';
import { documentApprovalRouter } from './documentApproval.js';
import { runApprovalReminders, clearDeadlinesTx } from './approvalDeadlines.js';
import { runLocalReviewReminders } from './localReviewReminders.js';
import { assertCurrentAdmin } from './adminMutationGuard.js';
import { VERIFIED_STATUS } from './verifiedDefinition.js';
import {
  documentPlacementOf,
  listedApprovers,
  approverSelection,
  approverSelectionOf,
  freezeApproversTx,
  approvedRequiredIds,
  needsFreeze,
} from './approverLists.js';
import {
  requireAuth,
  requirePM,
  requireAdmin,
  makeProjectAccessGuard,
  hashPassword,
  verifyPassword,
  validatePassword,
  signAccessToken,
  bumpTokenVersion,
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenWhere,
  setRefreshCookie,
  clearRefreshCookie,
  refreshTokenFromRequest,
  configurePassport,
  passport,
  REFRESH_TOKEN_TTL_MS,
  createDbLoginThrottle,
  PgRateLimitStore,
  parseTrustProxy,
  flagDefaultCredentialAccounts,
  LOGIN_IP_MAX_FAILURES,
  LOGIN_IP_WINDOW_MS,
  PASSWORD_MIN_LENGTH,
} from './auth.js';
import { cleanRichText } from './sanitize.js';
import {
  ensureSystemRoles,
  resolveUserRole,
  isAdminRole,
  isReservedRoleName,
  warnLegacyRoleRecords,
  normalizePermissions,
  sortRoles,
  roleGroupOf,
  isLegacyRole,
  isDefaultRoleName,
  isDefaultRoleDescription,
  PROJECT_DUTY_KEYS,
  PROJECT_DUTY_NAMES,
  OVERSIGHT_ROLE,
} from './systemRoles.js';
import { isMeaningfulReason, normalizeReason, optionalChangeNote, requireReason, scopeReason } from './reason.js';
import { resolveActorNames } from './actorNames.js';
import {
  assertPermission,
  requirePermission,
  readTypeWhere,
  userPermissions,
  permits,
  resolveRequestRole,
  canChangeTextId,
  assertExecuteTest,
  isProjectLead,
  canClassify,
} from './permissions.js';
import {
  PROJECT_LEAD_ROLE,
  effectiveRoleKey,
  activeRoleMap,
  projectRolePermissions,
  canApproveComponent,
  assertAssignableRole,
  assertNotLastLead,
  activeLeads,
  projectsWhereSoleLead,
  capabilitiesOf,
  suggestCodePrefix,
  resolveProjectRole,
} from './projectRoles.js';
import {
  addCarriedRole,
  assertHeld,
  assertHoldsRole,
  grantedRoleKeys,
  heldRoles,
  loadRoleRows,
  lockRoleHolder,
  planUserRoles,
  projectRoleKeys,
  reconcileUserRoles,
  revokeRoleHolders,
  ROLE_ERROR_CODES,
  ROLE_ROWS,
  roleInputOf,
  roleUsage,
  soleProjectRole,
  writeUserRoles,
} from './userRoles.js';
import {
  listViews,
  createView,
  updateView,
  deleteView,
  setDefaultView,
  loadWritable,
  migrateLegacyTestStatusFilters,
} from './views.js';
import traceabilityRoutes from './traceability.js';
import docExportRoutes from './docExport.js';
import documentRoutes from './documents.js';
import aiProxyRoutes, { testDraftSourceFrom, withTestDraftSource } from './aiProxy.js';
import commentRoutes from './comments.js';
import { getImpactTree, getTestImpactTree } from './impact.js';
import { impactRouter } from './impactRoutes.js';
import { whatIfRouter } from './whatIfRoutes.js';
import { clearSuspectTx, closeCausesForLinksTx, CLEAR_RESOLUTIONS } from './suspectEngine.js';
import { changeRequestRouter, changeRequestGateTx, markTargetImplementedTx } from './changeRequests.js';
import { getTreeChildren, getTreeAncestorPath } from './tree.js';
import { nextTextId as nextTextIdShared, validateClientTextId, isTextIdUsed, registerTextId } from './idGen.js';
import { nextTdk28Ids } from './tdk28.js';
import { splitRequirement, mergeRequirements } from './treeOps.js';
import {
  CHILD_POLICIES,
  setParentTx,
  ensurePrimaryLinkTx,
  adoptParentFromLinkTx,
  undoAdoptedParentTx,
  beforePrimaryLinkRemovalTx,
  applyChildPolicyTx,
  checkHierarchy,
  reconcileHierarchyTx,
} from './hierarchy.js';
import { LOCKED_ADD_MESSAGE, assertLinkEndsOpen, removeBlocks } from './linkStage.js';
import { TRASH_MODELS, softDeleteTx, restoreTx, purgeTx, findDeleted, trashPlacements } from './softDelete.js';
import {
  assertItemReviewReasonTx,
  itemDocumentsTx,
  itemRemovalReasonRequiredTx,
  lastDocuments,
} from './placementHistory.js';
import {
  getNavLayout,
  createGroup as createNavGroup,
  updateGroup as updateNavGroup,
  deleteGroup as deleteNavGroup,
  createItem as createNavItem,
  updateItem as updateNavItem,
  deleteItem as deleteNavItem,
  ensureMaterialized as ensureNavMaterialized,
} from './nav.js';
import { setProjectCodePrefix } from './textIdPrefix.js';
import {
  createSnapshotForScope,
  buildRestorePlan,
  restoreSnapshot,
  diffSnapshots,
  assertDeletable,
  updateSnapshotMeta,
  listWithIntegrity,
  listRecordBaselines,
  recordBaselineDetail,
  listBaselineSets,
  lockProject,
  pruneSnapshots,
  snapshotDetail,
} from './baselines.js';
import { scopeSummary } from './modules.js';
import { ensurePartNumbers, setPartNo, setPartNoBlock, checkPartNumbers } from './partNumbers.js';
import {
  listComponents,
  createComponent,
  updateComponent,
  deleteComponent,
  deleteImpact,
  reorderComponents,
  suggestPartNo as suggestComponentPartNo,
  importFromPbs as importComponentsFromPbs,
  moveComponent,
  listComponentDocumentPairs,
  listDocumentsOfComponent,
  linkDocuments as linkComponentDocuments,
  unlinkDocument as unlinkComponentDocument,
  getComponentLevels,
  setComponentLevels,
} from './components.js';
import { parsePartNoFormat, configOf as partNoConfigOf, allocatePartNo, PART_NO_AUDIT_FIELD } from './partNo.js';
import { labelOf } from './label.js';
import { bulkCreateRequirements } from './bulkRequirements.js';
import { bulkBatchStore, batchTag } from './batchContext.js';
import { bulkEditRouter } from './bulkEdit.js';
import { itemOpsRouter } from './itemOps.js';
import { viewExportRouter } from './viewExport.js';
// Faz 1 (belge zinciri)
import {
  specDocumentRouter,
  documentProfilesRouter,
  normalizeDocumentTypeNames,
  applyDocumentTypeNamesTx,
  ensureRulesAfterPlacementTx,
  loadDocumentForWrite,
  nodePhrase,
} from './specDocuments.js';
import { publicProject } from './systemInfo.js';
import { projectAccessRequestsRouter, settleMembershipRequest } from './projectAccessRequests.js';
import { systemInfoRouter } from './systemInfoRoutes.js';
// Belge haritasi: belgeler arasi baglar + tuval konumlari.
import { documentMapRouter } from './documentMap.js';
import { interfacesRouter } from './interfaces.js';
import { trashPlusRouter } from './trashPlus.js';
import { fileIntentRouter } from './fileIntentRoutes.js';
import { importUndoRouter } from './importUndo.js';
import {
  assertDocumentSnapshotRead,
  docBaselineRouter,
  withoutLoggedPeople,
  withoutVersionPeople,
} from './docBaselines.js';
import { itemVersionRouter } from './itemVersions.js';
import { editLockRouter, assertEditable, assertEditableMany, releaseEditLock, editLockOf } from './editLocks.js';
import { ingestionRouter } from './ingestion.js';
import { documentTemplateRouter } from './documentTemplates.js';
import { captureRuleRouter } from './captureRuleRoutes.js';
import { reimportRouter } from './reimport.js';
import { roundTripRouter } from './roundTrip.js';
import { euroOfficeRouter, euroOfficeServerRouter } from './euroOffice.js';
import { startReviewDelivery } from './qdmsOutbox.js';
import { qdmsReadRouter } from './qdmsReadApi.js';
import { richTextRouter, prepareRichText } from './richRefs.js';
import { richPlainText } from './richText.js';
import { qualityRouter, assertQualityGate, startQualityJobWorker } from './qualityRoutes.js';
import { qualityCandidateRouter, startQualityCandidateJobWorker } from './qualityCandidateRoutes.js';
import { glossaryUsageRouter } from './glossaryRoutes.js';
import { assertGlossaryTermFree, createGlossaryTermTx } from './glossaryWrite.js';
import { assertChangeNoteTx, assertReviewReasonTx } from './changeNotePolicy.js';
import { derivationRouter } from './derivation.js';
import { complianceRouter, COMPLIANCE_STATUSES, COMPLIANCE_LABELS } from './compliance.js';
import { chainReportsRouter } from './chainReports.js';
import { linkMatrixRouter } from './linkMatrixRoutes.js';
import {
  PROFILE_KEYS,
  DEFAULT_PROFILE,
  seedProfile,
  NODE_KINDS,
  DOCUMENT_ROLES,
  DOCUMENT_STATUSES,
} from './docProfiles.js';
import { normalizePlannedMethod, PLANNED_METHODS, METHOD_LABELS, METHOD_CODES } from './chainCommon.js';
import { keyAfter } from './sortKey.js';
import { requirementImportRouter } from './requirementImport.js';
// Faz 2 (gozden gecirme): yorum zincirleri, degisiklik onerileri, kampanyalar,
// bildirimler, gorev kutusu, e-posta.
import { registerItemUpdater } from './itemUpdaters.js';
import { setVersionMeta, versionSourceOf } from './versionMeta.js';
import { proposalRouter, afterItemChangeTx } from './proposals.js';
import { threadRouter, migrateCommentThreads } from './threads.js';
import {
  reviewRouter,
  runReviewReminders,
  CAMPAIGN_STATUSES,
  FINDING_TYPES,
  SEVERITIES,
  FINDING_STATUSES,
  DISPOSITIONS,
  VERDICTS,
} from './reviews.js';
import { reviewGateRouter, assertReviewGate, reviewGateBulk, reviewGateEnabled } from './reviewGate.js';
import { projectInboxRouter, meInboxRouter } from './inbox.js';
import { meNotificationRouter, watchRouter, smtpSettings, notify, NOTIFICATION_TYPES } from './notifications.js';
import { startBackgroundLoop } from './mailer.js';
// Adim 11: dis sistem baglantilari (OpenProject) ve klasik DOORS esleme profili.
import { integrationAdminRouter } from './integrationEndpoints.js';
import { integrationProjectRouter } from './integrationRoutes.js';
import { INTEGRATION_ADAPTERS } from './integrationOpenProject.js';
import { runIntegrationSync } from './integrationSync.js';
import { doorsRouter } from './doorsInterchange.js';
import {
  adminPlusRouter,
  projectPlusRouter,
  archivedProjectGuard,
  markBackgroundTick,
  visibleAccountAudit,
  resolveResetRequestTx,
} from './adminPlus.js';
import { memberOpenWork, handOverWorkTx } from './memberWork.js';
import { activeProjectIds } from './activeProjects.js';
import { isValidAddress } from './smtp.js';
import { PROPOSAL_STATUSES } from './proposals.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { syncDirectoryUser } from './directoryUsers.js';
import {
  accessScope,
  assertClearance,
  assertFullProjectClearance,
  currentClearance,
  setScopeValue,
  withAccessScope,
} from './access.js';
import { finalizeProjectTx } from './txHooks.js';
import { withItemDocumentGrant, documentRoundOfItem, assertGrantContentOnly } from './documentRounds.js';
import { assertQdmsItemEdit, assertQdmsItemMove } from './qdmsGuard.js';
import {
  listDefs,
  validateAndMergeAttributes,
  extractAttributeInput,
  seedDefaultAttributeDefinitions,
  normalizeDefinitionInput,
  assertDefinitionKeyFree,
  flatten,
  flattenAll,
  coerceValue,
} from './attributes.js';
import {
  contentFieldsChanged,
  nextHistoryVersion,
  SUSPECT_CLEARED,
  suspectDirection,
  markSuspectForContentChange,
  suspectContentChangedTx,
} from './versioning.js';
import {
  resolveAssigneeIds,
  setAssignees,
  getAssigneeIds,
  withAssigneeIds,
  withAssigneeIdsAll,
  auditAssignment,
  backfillAssignees,
  resyncLegacyAssignee,
  getAssigneeIdsMap,
  applyAssignMode,
  sameAssignees,
  setAssigneesBulk,
  auditAssignmentsBulk,
  assignableComponents,
  ASSIGN_MODES,
} from './assignees.js';

const prisma = createPrismaClient();
const ldapSettings = createLdapSettingsService(prisma);
const app = express();
// Asama 0: yonlendirme buyuk/kucuk harf ve sondaki "/" duyarli. Router ilk
// app.use'ta bu ayarlarla kurulur — bu yuzden HER middleware'den ONCE.
// Boylece `/Requirements/:id`, `/batch-delete/` gibi varyantlar asagidaki
// "structural" clearance guard'ini atlatip bir handler'a ulasamaz.
app.set('case sensitive routing', true);
app.set('strict routing', true);
app.disable('x-powered-by');
// AUTH-05: req.ip (ve onunla anahtarlanan TUM hiz sinirlari) yalniz bu ayara
// gore X-Forwarded-For'u dikkate alir. TRUST_PROXY ortam degiskeni; varsayilan 1
// (compose: nginx -> backend). 'true' reddedilir (bkz. auth.js parseTrustProxy).
app.set('trust proxy', parseTrustProxy());
// API yalnizca JSON/dosya doner (HTML servis etmez): helmet'in varsayilan
// basliklari uygundur (CSP JSON yanitlarinda zararsiz; frontend API'yi
// axios/CORS ile cagirir, no-cors gomme yapmaz).
app.use(helmet());
// OPS-18: istek kimligi + JSON istek gunlugu govde ayristiricidan ONCE: bozuk
// JSON / buyuk govde istekleri de gunluge duser ve hata yanitlari requestId tasir.
app.use(requestLogger);
const ALLOWED_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
app.use(cors({ origin: ALLOWED_ORIGIN, credentials: true }));
app.use(express.json({ limit: '2mb' }));
// Govde ayristirma hatalari (bozuk JSON, limit asimi) BURADA, kimlik dogrulama
// ve app.param('pid') guard'indan ONCE yanitlanir; aksi halde hata, guard'a
// req.auth olmadan ulasip 401'e donusur ya da HTML yigin izi doner.
app.use(bodyErrorHandler);

// --- Passport.js kurulumu (Issue #86) --------------------------------------
//  Stratejiler tek paylasilan PrismaClient'i kullanir (server.js'teki prisma).
configurePassport(prisma, { directorySettings: ldapSettings });
app.use(passport.initialize());

// --- Guvenlik: kimlik dogrulama + proje sinirlama --------------------------
//  Girisin kendisi (login/passcode/refresh/logout/register) haric TUM /api
//  yollari gecerli bir JWT ister (bkz. auth.js). Deneme-yanilma saldirilarina
//  karsi auth uclarina ayrica hiz siniri uygulanir. Login/register/passcode
//  (bilgi dogrulama) 20 istek/15dk; refresh/logout (legit frontend refresh'i
//  etkilenmesin) ayri ve daha yuksek bir limit kullanir.
// Test ortaminda TUM test dosyalari AYNI surecte (node --test), dolayisiyla
// AYNI bellek-ici sayac deposunu paylasarak calisir — supertest'in gercek
// istemci IP'si (loopback) tum dosyalarda ortaktir. Bu yuzden onlarca test
// dosyasinin toplam login/passcode cagrisi, tek bir dosyanin kendi testleri
// tamamlanmadan limiti (20/15dk) tuketebilir; bu bir GUVENLIK acigi DEGIL,
// paylasilan test surecinin bir yan etkisidir. Ozel olarak izin verilen tek
// istisna: loopback IP'den gelen istekler test ortaminda sayilmaz. Rate
// limit davranisinin KENDISINI dogrulayan test (issue85-auth-infra.test.js)
// bunu ETKILENMEZ — o test kasitli olarak sahte X-Forwarded-For IP'leri
// (203.0.113.x) kullanir, tam da gercek loopback IP'nin paylasimli oldugunu
// bildigi icin; skip burada SADECE loopback'i muaf tutar, sahte IP'leri degil.
const isTestLoopback = (req) =>
  process.env.NODE_ENV === 'test' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);

// AUTH-05: limiter'lar uclar arasinda PAYLASILMAZ (her biri kendi deposu).
// Asama 5: depolar PostgreSQL'dedir (PgRateLimitStore, LoginThrottle tablosu) —
// yeniden baslatmada sifirlanmaz, birden cok backend ornegi ayni sayaci gorur. Kurallarin tamami: auth.js "GIRIS KISITLAMA KURALLARI".
// K10: 429 govdeleri makine kodu tasir (ileti ve Retry-After basligi aynen).
const RATE_MESSAGE = {
  error: 'Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.',
  code: 'RATE_LIMITED',
};
// Kimligi dogrulanmis uclarda anahtar kullanici kimligidir (ofis NAT'i paylasilmaz);
// kimliksizse yalniz req.ip (trust proxy'ye gore cozulmus) kullanilir.
const userOrIpKey = (req) => (req.auth?.userId ? `u:${req.auth.userId}` : ipKeyGenerator(req.ip || ''));
// Giris: kaynak (IP) basina yalniz BASARISIZ denemeler sayilir.
const loginLimiter = rateLimit({
  store: new PgRateLimitStore(prisma, { prefix: 'login' }),
  windowMs: LOGIN_IP_WINDOW_MS,
  limit: LOGIN_IP_MAX_FAILURES,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  skip: isTestLoopback,
  message: RATE_MESSAGE,
});
const registerLimiter = rateLimit({
  store: new PgRateLimitStore(prisma, { prefix: 'register' }),
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: isTestLoopback,
  message: RATE_MESSAGE,
});
// Admin hassas islemleri (LDAP ayarlari/testi, admin parola): kullanici basina.
const adminSensitiveLimiter = rateLimit({
  store: new PgRateLimitStore(prisma, { prefix: 'admin-sensitive' }),
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  skip: isTestLoopback,
  message: RATE_MESSAGE,
});
// Self-servis parola degistirme: kullanici basina 10 BASARISIZ deneme / 15 dk
// (calinmis oturumla mevcut parolanin tahmin edilmesine karsi).
const changePasswordLimiter = rateLimit({
  store: new PgRateLimitStore(prisma, { prefix: 'change-password' }),
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: RATE_MESSAGE,
});
const refreshLimiter = rateLimit({
  store: new PgRateLimitStore(prisma, { prefix: 'refresh' }),
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  skip: isTestLoopback,
  legacyHeaders: false,
  message: { error: 'Çok fazla istek yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.', code: 'RATE_LIMITED' },
});
// AUTH-03: (hesap + kaynak) cifti kilidi + hesap geneli yavaslatma.
// Asama 5: kalici ve paylasilan (PostgreSQL, LoginThrottle tablosu).
export const loginThrottle = createDbLoginThrottle(prisma);

// --- Issue #85 / OPS-18: istek gunlugu yukarida (requestLogger, logger.js) ---
//  req.ip `trust proxy` ayarina gore X-Forwarded-For'dan turetilir; JSON satiri
//  requestId, userId, projectId, status ve sureyi tasir (govde/belirtec yok).

// Only the two signed server-to-server endpoints use the dedicated outbox key.
// The browser routes below remain under normal authentication and project scope.
app.use('/api/euro-office', euroOfficeServerRouter());
// Separate credential, namespace and deny-by-default router. Never accepts a UI token.
app.use('/api/qdms/v1', qdmsReadRouter(prisma));
app.use('/api/ext/v1', cmsExtRouter());
app.use(requireAuth);
// K4: audit aktoru istek baglamindan okunur (bkz. audit()).
app.use((req, _res, next) => auditCtx.run({ userId: req.auth?.userId ?? null }, next));
app.use(accessScope);
app.use('/api/project-access', projectAccessRequestsRouter(prisma));
// Y-8: kod oneki onerisi (proje adindan; ASCII buyuk harf bas harfler, <= 8).
// `/api/projects/:pid` ara katmanlarindan (yapisal guard, :pid guard) ONCE
// kaydedilir: aksi halde guard "prefix-suggestion"i proje kimligi sanip 403
// donerdi. (wrap henuz tanimli olmadigi icin hata yakalama burada yerel.)
app.get('/api/projects/prefix-suggestion', (req, res) => {
  try {
    const name = typeof req.query.name === 'string' ? req.query.name.slice(0, TEXT_FIELD_MAX.name) : '';
    const suggestion = suggestCodePrefix(name);
    res.json({ name, suggestion, valid: cleanCodePrefix(suggestion) === suggestion });
  } catch (e) {
    fail(res, e);
  }
});
// :pid iceren HER route icin otomatik calisir — personel yalnizca kendi
// atandigi projeye erisebilir, PM her projeye erisebilir (IDOR korumasi).
// Issue #103: guard artik fabrika — PrismaClient enjekte edilir ve uyelik
// her istekte DB'den (ProjectMember) canli dogrulanir.
app.param('pid', makeProjectAccessGuard(prisma));
// Whole-project operations must not silently snapshot/restore/delete only the
// visible portion of a classified project. Ordinary row reads stay scoped.
app.use('/api/projects/:pid', (req, res, next) => {
  // Asama 0: yol, kucuk harfe cevrilip sondaki "/"'lar atilarak eslenir.
  // Uygulama yonlendirmesi zaten harf/"/" duyarli; ancak alt router'lar
  // (traceability/documents/comments) varsayilan olarak duyarsizdir — guard
  // `/Traceability/IMPORT` gibi varyantlarla atlatilmasin.
  let p = req.path.toLowerCase();
  let end = p.length;
  while (end > 1 && p.charCodeAt(end - 1) === 47) end--;
  p = p.slice(0, end);
  const structural =
    req.method !== 'GET' &&
    (/^\/(snapshots|part-numbers|part-no-config|recompute|hierarchy)(\/|$)/.test(p) ||
      // REQ-24 (Asama 6): tekil/toplu gereksinim SILME ve TASIMA artik tum
      // proje seviyesi istemez; yalniz ilgili alt agacta gorunmeyen cocuk
      // varsa 403 HIDDEN_DESCENDANTS (hierarchy.js). Gorunmeyen kayda giden
      // bag, test silmedeki gibi (TRC-10) cop kutusundaki kayda isaret ederek
      // kalir: kaskad/etki analizi yok sayar, kalici silme temizler.
      /^\/requirements\/(merge|[^/]+\/split)$/.test(p) ||
      /^\/trash\/requirement\//.test(p) ||
      // Urun agaci: belge bagini kaldirmak (DELETE /components/:id/documents/:docId) bag duzeyindedir;
      // iki ucun gorunurlugu yeterli (components.js unlinkDocument), tum proje seviyesi istenmez.
      (req.method === 'DELETE' && /^\/components(\/|$)/.test(p) && !/^\/components\/[^/]+\/documents\//.test(p)) ||
      /^\/traceability\/import/.test(p) ||
      (req.method === 'PATCH' && /^\/components\//.test(p)) ||
      // Urun agaci: tasima PATCH parentId ile ayni yapisal kural (tum alt agac gorunmeli).
      (req.method === 'POST' && /^\/components\/(?:[^/]+\/move|reorder|deletions\/[^/]+\/restore)$/.test(p)) ||
      (req.method === 'DELETE' && p === '/'));
  if (!structural) return next();
  assertFullProjectClearance(prisma, req.params.pid).then(
    () => next(),
    (e) => fail(res, e),
  );
});
// Madde 42: arsivdeki projede TUM yazma yollari tek yerden 409 PROJECT_ARCHIVED (adminPlus.js).
app.use('/api/projects/:pid', archivedProjectGuard);

// 1b: projenin veri modeli (madde/bag tipleri, kurallar) istek kapsamina konur;
// componentKeyOf / validateLink / prefixFor vb. model verilmezse bunu kullanir.
app.use('/api/projects/:pid', dataModelScope(prisma));
app.use('/api/projects/:pid/spec-documents/:docId/qdms', qdmsWorkflowRouter());
app.use(
  ['approval', 'reopen', 'participants'].map((suffix) => '/api/projects/:pid/spec-documents/:docId/' + suffix),
  qdmsLegacyApprovalGuard,
);
app.use(
  ['request', 'vote', 'comment', 'invite', 'reject', 'unlock'].map(
    (suffix) => '/api/projects/:pid/approvals/' + suffix,
  ),
  qdmsLegacyApprovalGuard,
);
app.use('/api/projects/:pid', dataModelRouter());
// 5b: yasam dongusu (tanim yonetimi manage_data_model; gecis ucu normal kapilardan)
app.use('/api/projects/:pid', workflowRouter());
// Gorev tanimi 27: "Onaya gonder" (gecisle ayni yetki; bildirim + denetim).
app.use('/api/projects/:pid', approvalFlowRouter());
app.use('/api/projects/:pid', documentApprovalRouter({ recompute: (...a) => recomputeApprovalTx(...a) }));

app.use('/api/projects/:pid/requirements/import', requirementImportRouter(prisma));

// Traceability router — mounted under :pid so app.param('pid', projectAccessGuard)
app.use('/api/projects/:pid/traceability', traceabilityRoutes);
app.use('/api/projects/:pid/export', docExportRoutes);
// Dokuman kutuphanesi (PDF/Excel yukleme) — ayni sekilde :pid altinda.
app.use('/api/projects/:pid/documents', documentRoutes);
app.use('/api/projects/:pid/ai', aiProxyRoutes);
// Yorumlar (ana varliklar uzerinde ekip ici iletisim) — ayni sekilde :pid altinda.
app.use('/api/projects/:pid/comments', commentRoutes);
app.use('/api/projects/:pid/approval-policy', approvalPolicyRoutes);
// Faz 1 (belge zinciri): belge tipleri/kaplari/dugumleri, madde kilitleri,
// musteri belgesi ice alma, turetme + kapsama, uyum matrisi, matris raporlari.
app.use('/api/document-profiles', documentProfilesRouter());
app.use('/api/projects/:pid', editLockRouter());
// Faz 3: etki yollari belge baseline yollarindan ONCE (…/baselines/impact-report,
// …/baselines/:baselineId ile golgelenmesin).
app.use('/api/projects/:pid', impactRouter());
app.use('/api/projects/:pid', whatIfRouter());
app.use('/api/projects/:pid', docBaselineRouter());
app.use('/api/projects/:pid', itemVersionRouter());
// 7a: belge tipi Word sablonu + cikti profili.
app.use('/api/projects/:pid', documentTemplateRouter());
app.use('/api/projects/:pid', systemInfoRouter());
app.use('/api/projects/:pid', specDocumentRouter());
app.use('/api/projects/:pid/cms', cmsBridgeRouter());
app.use('/api/projects/:pid', documentMapRouter());
app.use('/api/projects/:pid', interfacesRouter());
app.use('/api/projects/:pid', trashPlusRouter());
app.use('/api/projects/:pid', fileIntentRouter());
app.use('/api/projects/:pid', importUndoRouter());
app.use('/api/projects/:pid', captureRuleRouter());
app.use('/api/projects/:pid', ingestionRouter());
app.use('/api/projects/:pid', derivationRouter());
app.use('/api/projects/:pid', complianceRouter());
// 2b-2 (toplu ve tablo isleri): toplu alan degistirme, cogaltma, ilgili madde, gorunum Excel'i.
app.use('/api/projects/:pid', bulkEditRouter());
app.use('/api/projects/:pid', itemOpsRouter());
app.use('/api/projects/:pid', viewExportRouter());
// 7a: yeniden ice aktarmada fark (tablo, ReqIF).
app.use('/api/projects/:pid', reimportRouter());
// 7a (IP-7.8): Word gidis-donus (dis inceleme).
app.use('/api/projects/:pid', roundTripRouter());
app.use('/api/projects/:pid', euroOfficeRouter());
// Asama 6: zengin metin (ic atif cozumu, kutuphane gorseli, geri atiflar, kirik atiflar).
app.use('/api/projects/:pid', richTextRouter());
// Asama 6: yazim kalitesi + sozluk kullanimi.
app.use('/api/projects/:pid', qualityRouter());
app.use('/api/projects/:pid', qualityCandidateRouter());
app.use('/api/projects/:pid', glossaryUsageRouter());
app.use('/api/projects/:pid', chainReportsRouter());
// V6: Bag matrisi (katalog, satirlar, disa aktarim; tek okuma kapisi withMatrixReadScope).
app.use('/api/projects/:pid', linkMatrixRouter());
// Faz 2 (gozden gecirme): yorum zincirleri, degisiklik onerileri, kampanyalar +
// bulgular + kayit, belge onayi, gorev kutusu, izleme; kullanici bildirimleri.
app.use('/api/projects/:pid', threadRouter());
app.use('/api/projects/:pid', proposalRouter());
app.use('/api/projects/:pid', reviewRouter());
app.use('/api/projects/:pid', reviewGateRouter());
app.use('/api/projects/:pid', projectInboxRouter());
app.use('/api/projects/:pid', watchRouter());
// Faz 3 (uctan uca etki): genel etki grafigi + disa aktarma, supheli nedenleri
// ve temizleme, degisiklik talebi, baseline araligi etki raporu.
app.use('/api/projects/:pid', changeRequestRouter());
// Adim 10 (Asama 4 kalani): test plani / dongu / ortam, kusur kaydi, coklu ek.
app.use('/api/projects/:pid', verificationRouter());
app.use('/api/projects/:pid', testResultImportRouter());
// Adim 10 (IP-9.7): tehlike / risk modulu (proje bazinda acilir; varsayilan kapali).
app.use('/api/projects/:pid', hazardRouter());
// Adim 10 (Asama 8): olcum anlik goruntuleri, pano, zamanlanmis rapor.
app.use('/api/projects/:pid', metricsRouter());
app.use('/api/projects/:pid', overviewRouter());
// Adim 10: proje yapisi sablonu (kaydetme proje kapsamli, liste/kullanma kurum duzeyi).
app.use('/api/projects/:pid', projectTemplateSaveRouter());
app.use('/api/project-templates', projectTemplateRouter());
// Adim 11: dis sistem uclari (yonetici), proje baglamasi + dis baglar, DOORS esleme profili.
app.use(
  '/api/admin/integrations',
  requireAdmin,
  integrationAdminRouter({ adapters: INTEGRATION_ADAPTERS, writeLimiter: adminSensitiveLimiter }),
);
app.use('/api/projects/:pid', integrationProjectRouter());
app.use('/api/projects/:pid', doorsRouter());
// Tur 2 (A2-1): e-posta degisiminde mevcut parola denemeleri parola degistirme sinirina sayilir.
app.use('/api/me', meNotificationRouter({ emailChangeLimiter: changePasswordLimiter }));
app.use('/api/me', meInboxRouter());
// 2b-3: tam metin arama (proje ici ve kullanicinin projeleri arasi).
app.use('/api/projects/:pid/search', searchRouter);
app.use('/api/me/search', meSearchRouter);
// Adim 12: gelismis sorgu dili + kullanim destekleri (sozlesme 19).
app.use('/api/projects/:pid', queryRouter());
app.use('/api/projects/:pid', cellEditRouter());
app.use('/api/projects/:pid', itemTimelineRouter());
app.use('/api/projects/:pid', sinceLastVisitRouter());
app.use('/api/me', meSinceLastVisitRouter());
// Kabuk+: sik kullanilanlar + kullanici dili.
app.use('/api/me', meShellRouter());
app.use('/api/projects/:pid', docInsightsRouter());
app.use('/api/projects/:pid', verificationActivityRouter());
app.use('/api/projects/:pid', bulkLinkRouter());
// Adim 13: denetim paketi (belge baseline'indan tek ZIP) + amac katalogu.
app.use('/api/projects/:pid', auditObjectiveRouter());
app.use('/api/projects/:pid', auditPackageRouter());
// 50 madde (38-43): sifremi unuttum, sistem denetimi/durumu, yedek, arsiv, icerikli kopya (adminPlus.js).
app.use('/api/projects/:pid', projectPlusRouter());
app.use(
  '/api/admin/document-permissions',
  requireAdmin,
  (await import('./adminDocumentPermissions.js')).adminDocumentPermissionsRouter(activeAdmin),
);
app.use(
  '/api',
  adminPlusRouter({ requireAdmin, activeAdmin, loginThrottle, ldapSettings, adminLimiter: adminSensitiveLimiter }),
);

// BSL-14: siradan mutasyon transaction'lari baseline restore ile AYNI proje
// kilidini (pg_advisory_xact_lock, baselines.js lockProject) transaction'in EN
// BASINDA alir -> restore ve esz. duzenleme siralanir. Kilit beklemesi
// transaction suresine dahil oldugu icin zaman asimi genis tutulur.
const PROJECT_TX_OPTIONS = { maxWait: 10000, timeout: 60000 };
function projectTx(pid, fn) {
  return prisma.$transaction(async (tx) => {
    await lockProject(tx, pid);
    const out = await fn(tx);
    await finalizeProjectTx(tx);
    return out;
  }, PROJECT_TX_OPTIONS);
}

// OPS-07 (Asama 5): PORT yalniz 1-65535 tam sayi (aksi halde cwd'de UNIX soketi
// acilirdi); gecersizse acilista durur.
export function parsePort(raw = process.env.PORT) {
  if (raw === undefined || raw === '') return 4001;
  const n = Number(raw);
  if (!/^\d+$/.test(String(raw).trim()) || !Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`PORT gecersiz: "${String(raw).slice(0, 20)}" (1-65535 arasinda tam sayi olmali)`);
  }
  return n;
}
const PORT = parsePort();
const HIERARCHY_ERROR_CODES = [
  'HAS_CHILDREN',
  'REPARENT_INVALID',
  'INVALID_PARENT_TYPE',
  'HIERARCHY_CYCLE',
  'INVALID_CHILD_POLICY',
  'LOCKED_DESCENDANT',
  'HIDDEN_DESCENDANTS',
  'LOCKED_PARENT',
];
const ATTRIBUTE_ERROR_CODES = new Set([
  'INVALID_ATTRIBUTE_DEFINITION',
  'INVALID_ATTRIBUTE_VALUE',
  'UNKNOWN_ATTRIBUTE',
  'ATTRIBUTE_REQUIRED',
  'ATTRIBUTE_KEY_CONFLICT',
  'ATTRIBUTE_DEFAULT_INVALID',
]);
const DATA_MODEL_ERROR_CODES = [
  'TAD_LINKS_STALE',
  'DOCUMENT_LINK_REQUIRED',
  'DOCUMENT_PURPOSE_INVALID',
  'LINK_RULE_FORBIDDEN',
  'LINK_TYPE_INACTIVE',
  'ITEM_TYPE_INACTIVE',
  'SELF_LINK',
  'INVALID_LINK_ENDPOINT',
  'LOCKED_ENDPOINT',
];
const PHASE7_ERROR_CODES = [
  'LAST_PROJECT_LEAD',
  'CREATE_PROJECT_DENIED',
  'PROJECT_LEAD_REQUIRED',
  'INVALID_PROJECT_ROLE',
  'ROLE_REQUIRED',
  'UNKNOWN_LINK_TYPE',
  'CODE_PREFIX_REQUIRED',
  // Proje olusturulurken madde tipi onekleri.
  'INVALID_PREFIX',
  'DUPLICATE_PREFIX',
  'UNKNOWN_ITEM_TYPE',
  // Proje olusturulurken belge adlari / kisaltmalari.
  'INVALID_DOCUMENT_TYPE_NAMES',
  'UNKNOWN_DOCUMENT_TYPE',
  'DUPLICATE_SHORT_CODE',
];
const PHASE8_ERROR_CODES = [
  'RESET_REQUEST_CLOSED',
  'MEMBER_HAS_OPEN_WORK',
  'INVALID_REPLACEMENT',
  // 5a: belge baseline'i proje uclarindan gecmez; imzali baseline silinmez.
  'DOCUMENT_BASELINE',
  'BASELINE_SIGNED',
  'APPROVAL_MEMBERSHIP_REQUIRED',
  'APPROVAL_INVITEE_INELIGIBLE',
  'REQUIREMENT_CLEARANCE_DENIED',
  'SOURCE_CLEARANCE_REQUIRED',
  'DIRECTORY_FIELDS_MANAGED',
  'SELF_DEACTIVATION_DENIED',
  'SELF_DEMOTION_DENIED',
  'LAST_ADMIN',
  'SELF_DELETION_DENIED',
  'ADMIN_DELETION_DENIED',
  'SELF_PASSWORD_VERIFICATION_REQUIRED',
  'ADMIN_CREATE_PROJECT_FORBIDDEN',
  'SYSTEM_ROLE_DEACTIVATION_DENIED',
  'SYSTEM_ROLE_DELETION_DENIED',
  'ROLE_IN_USE',
  'PROJECT_MEMBER_INELIGIBLE',
  'PROJECT_LEAD_INELIGIBLE',
  'REGISTRATION_DISABLED',
  'ACCOUNT_CHANGED',
  'BUILTIN_ATTRIBUTE_DELETE_DENIED',
  'INVALID_METHOD',
  'INVALID_PROFILE',
  'DOCUMENT_NOT_FOUND',
  'NODE_NOT_FOUND',
  'ALREADY_PLACED',
  'INVALID_NODE_PARENT',
  'INVALID_POSITION',
  'INVALID_TYPE',
  'INVALID_FIELD',
  'INVALID_PARENT_TYPE',
  'LOCKED_PARENT',
  'INVALID_CLEARANCE',
  'COMPONENT_NOT_FOUND',
  'NOT_FOUND',
  // L12 / D1 (eksik listesi): uzman modul anahtari, bag gerekcesi uzunlugu.
  'UNKNOWN_EXPERT_MODULE',
  'RATIONALE_TOO_LONG',
  // Tur 3 (belge onayi): cop kutusu / belge hakki kapilari (ayrinti govdede: documentId, code, nodeId).
  'DOCUMENT_APPROVED',
  'DOCUMENT_OWNER_ONLY',
  'QDMS_OWNER_ONLY',
  'QDMS_CONTENT_LOCKED',
  'REMOVAL_VIA_DOCUMENT',
  'DOCUMENT_GRANT_CONTENT_ONLY',
  'DUPLICATE_COMPONENT_LEVELS',
  'INVALID_COMPONENT_LEVELS',
];
// Faz 3: uctan uca etki / supheli / degisiklik talebi kodlari (guncelleme yollari).
const PHASE14_ERROR_CODES = [
  'COSMETIC_NOT_ALLOWED',
  'CHANGE_REQUEST_REQUIRED',
  'CHANGE_REQUEST_NOT_FOUND',
  'CHANGE_REQUEST_NOT_IMPLEMENTABLE',
  'CHANGE_REQUEST_SCOPE',
  'PERMISSION_DENIED',
  'INVALID_FIELD',
  'REASON_REQUIRED',
  'CAUSE_NOT_FOUND',
];
const PHASE9_ERROR_CODES = [
  'REVIEW_REQUIRED',
  'SMTP_CONFIG',
  'SMTP_DISABLED',
  'SMTP_ADDRESS',
  'SMTP_SEND_FAILED',
  'SMTP_STARTTLS_UNAVAILABLE',
  'SMTP_TLS',
  'SMTP_CONNECT',
  'SMTP_TIMEOUT',
  'SMTP_REJECTED',
  'SMTP_SETTINGS_UNREADABLE',
  'INVALID_EMAIL',
];
const NATIVE_FIELD_VALIDATION = Symbol('nativeFieldValidation');
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => fail(res, e));

function fail(res, e) {
  e = qdmsWriteError(e) ?? e;
  if (e && e.code === 'P2002')
    return res.status(409).json({ code: 'UNIQUE_VIOLATION', error: 'Benzersizlik ihlali (kod zaten kullanımda).' });
  if (e && e.code === 'P2025') return res.status(404).json({ error: 'Kayıt bulunamadı.' });
  const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
  // AUTH-25: okunamayan LDAP ayari bilincli bir 503'tur (admin arayuzu sifirlama sunar).
  if (e?.code === 'LDAP_SETTINGS_UNREADABLE') return res.status(503).json({ error: e.message, code: e.code });
  // Asama 0: 5xx'te ic hata metni (Prisma, TypeError...) istemciye DONMEZ;
  // ayrintisi yalnizca sunucu logunda. 4xx mesajlari (bilincli is kurali
  // hatalari) aynen kalir.
  if (status >= 500) {
    logger.error('api.unhandled_error', {
      requestId: res.req?.id,
      method: res.req?.method,
      path: String(res.req?.originalUrl || '').split('?')[0],
      userId: res.req?.auth?.userId ?? null,
      err: e,
    });
    return res.status(status).json({ error: 'Sunucu hatası.' });
  }
  const body = { error: e?.message || 'Geçersiz istek.' };
  if (e?.code === 'VERSION_CONFLICT') Object.assign(body, { code: e.code, currentVersion: e.currentVersion });
  if (e?.code === 'TEXT_ID_CONFLICT') body.code = e.code;
  // Toplu olusturma (atomic): satir bazli dogrulama sonuclari.
  if (Array.isArray(e?.results)) body.results = e.results;
  if (APPROVAL_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.documentId) body.documentId = e.documentId;
  }
  // K7: makine-okur kodlar (istemci dogru akisa yonlendirsin).
  if (['VERDICT_REQUIRES_RUN', 'TEST_RUN_IMMUTABLE'].includes(e?.code)) body.code = e.code;
  // K10: yenileme belirteci reddi (bilinmeyen / iptal / suresi dolmus / yeniden kullanilmis ayni govde).
  if (['REFRESH_TOKEN_INVALID', 'CSRF_HEADER_REQUIRED'].includes(e?.code)) body.code = e.code;
  if (
    [
      'AI_SOURCE_STALE',
      'AI_BAD_INPUT',
      'PROJECT_ACCESS_DENIED',
      'ADMIN_REQUIRED',
      'SESSION_REVOKED',
      'PASSWORD_CHANGE_REQUIRED',
    ].includes(e?.code)
  )
    body.code = e.code;
  // Asama 5: kanit saklama (kosumlu testin kalici silinmesi acik onay ister).
  if (e?.code === 'PURGE_EVIDENCE_REQUIRED') Object.assign(body, { code: e.code, details: e.details });
  // AUTH-10 / izin: makine-okur kodlar.
  if (
    [
      'CURRENT_PASSWORD_INVALID',
      'PASSWORD_UNCHANGED',
      'DIRECTORY_ACCOUNT',
      'INVALID_CHANGE_NOTE',
      'ASSIGNEE_CANNOT_EDIT',
      'EXPORT_TOO_LARGE',
    ].includes(e?.code)
  )
    body.code = e.code;
  // K13: hiyerarsi kurallari (istemci dogru akisa yonlendirsin; details = liste).
  if (HIERARCHY_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.details) body.details = e.details;
  }
  // PERF-07: sayfalama parametre hatalari.
  if (e?.code === 'INVALID_PAGINATION') body.code = e.code;
  // Faz 0: proje bazli rol / proje acma / bag tipi / onek kodlari.
  if (PHASE7_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (Array.isArray(e.projects)) body.projects = e.projects;
  }
  // Tek rol modeli (userRoles.js): sayilar ve proje listesi govdede.
  if (ROLE_ERROR_CODES.includes(e?.code)) Object.assign(body, { code: e.code }, e.extra);
  // Asama 5: alan / sozluk tekilligi ve kullanim kurallari.
  if (['FIELD_EXISTS', 'FIELD_IN_USE', 'GLOSSARY_TERM_EXISTS', 'UNIQUE_VIOLATION'].includes(e?.code))
    body.code = e.code;
  // Faz 1: madde duzenleme kilidi + belge zinciri kodlari.
  if (e?.code === 'ITEM_LOCKED') {
    body.code = e.code;
    body.holder = e.holder;
    if (e.retryAfterSec) res.setHeader('Retry-After', String(e.retryAfterSec));
  }
  if (PHASE8_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  }
  // 1b: veri modeli kurallari (bag kurali, pasif tip) — kural govdede (rule).
  if (['BULK_TOO_LARGE', 'NAV_GROUP_EXISTS', 'VIEW_NAME_EXISTS', 'VIEW_LIMIT_REACHED'].includes(e?.code))
    body.code = e.code;
  if (!body.code && ATTRIBUTE_ERROR_CODES.has(e?.attributeCode)) body.code = e.attributeCode;
  if (DATA_MODEL_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  }
  // Faz 2: gozden gecirme kapisi ve SMTP / bildirim kodlari.
  if (PHASE9_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  }
  if (PHASE14_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  }
  // Asama 6: zengin metin, kalite kapisi, degisiklik notu politikasi.
  if (PHASE16_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  }
  // Adim 10: durum bazli kurallar, parola politikasi, proje sablonu, test dongusu.
  if (PHASE18_ERROR_CODES.includes(e?.code)) {
    body.code = e.code;
    if (e.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  }
  if (COMPONENT_TREE_ERROR_CODES.includes(e?.code) || e?.code === 'REASON_TOO_LONG') body.code = e.code;
  if (!body.code && e?.[NATIVE_FIELD_VALIDATION]) body.code = e[NATIVE_FIELD_VALIDATION];
  const testRunCode = testRunErrorCode(e);
  if (!body.code && testRunCode) body.code = testRunCode;
  return res.status(status).json(body);
}

const COMPONENT_TREE_ERROR_CODES = [
  'APPROVAL_LOCKED',
  'COMPONENT_HAS_DEPENDENTS',
  'COMPONENT_NAME_INVALID',
  'COMPONENT_NAME_REQUIRED',
  'COMPONENT_NAME_TOO_LONG',
  'BASELINE_FROZEN',
  'BASELINE_MODULE_REQUIRED',
  'BASELINE_SAFETY_COPY',
  'BASELINE_SET_MODULES_REQUIRED',
  'BASELINE_SET_NAME_EXISTS',
  'BASELINE_SET_NAME_REQUIRED',
  'DANGLING_RELATION',
  'EMPTY_OBJECT',
  'INVALID_BASELINE_MODULE',
  'INVALID_BASELINE_SCOPE',
  'INVALID_SELECTION',
  'SNAPSHOT_COMPARE_SAME_VERSION',
  'SNAPSHOT_CONCURRENT_CHANGE',
  'SNAPSHOT_INTEGRITY_FAILED',
  'SNAPSHOT_NAME_EXISTS',
  'SNAPSHOT_NAME_REQUIRED',
  'SNAPSHOT_NO_CHANGES',
  'SNAPSHOT_NOT_FOUND',
  'SNAPSHOT_RESTORE_CONFLICT',
  'DUPLICATE_PART_NO',
  'INVALID_COMPONENT_ORDER',
  // Urun agaci (08-urun-agaci-tasarimi)
  'COMPONENT_CYCLE',
  'COMPONENT_RECOVERY_MISSING',
  'COMPONENT_RESTORE_CONFLICT',
  'COMPONENT_PARENT_MISSING',
  'COMPONENT_NUMBER_IN_USE',
  'COMPONENT_DEPTH',
  'INVALID_MOVE',
  'INVALID_DOCUMENT_SELECTION',
  'COMPONENT_DOCUMENT_NOT_FOUND',
  'INVALID_COMPONENT_LEVELS',
  'INVALID_MERGE_SELECTION',
  'INVALID_PART_NO',
  'INVALID_PART_NO_BLOCK',
  'INVALID_PART_NO_BLOCK_STEP',
  'INVALID_PART_NO_FORMAT',
  'PART_NO_ASSIGN_CONFLICT',
  'PART_NO_CONFIG_EMPTY',
  'PART_NO_EXHAUSTED',
  'INVALID_SPLIT_TITLE',
  'MAX_DEPTH',
  'MERGE_LIMIT_EXCEEDED',
  'MERGE_PARENT_MISMATCH',
  'MERGE_TYPE_MISMATCH',
  'PARENT_MISSING',
  'PART_NO_RETIRED',
  'REQUIREMENT_SELECTION_REQUIRED',
  'SPLIT_LIMIT_EXCEEDED',
  'SPLIT_TITLE_REQUIRED',
];

const PHASE18_ERROR_CODES = [
  'WORKFLOW_STATE_ROLE',
  'WORKFLOW_REQUIRED_FIELDS',
  'PASSWORD_POLICY',
  'PASSWORD_REUSED',
  'INVALID_PASSWORD_POLICY',
  'TEMPLATE_NOT_FOUND',
  'TEMPLATE_INTEGRITY',
  'CYCLE_NOT_FOUND',
  'CYCLE_CLOSED',
  'NOT_IN_PLAN',
];

const PHASE16_ERROR_CODES = [
  'RICH_TEXT_TOO_LARGE',
  'REFERENCE_NOT_FOUND',
  'IMAGE_NOT_FOUND',
  'IMAGE_TYPE',
  'IMAGE_TOO_LARGE',
  'IMAGE_CLEARANCE',
  'QUALITY_REQUIRED',
  'CHANGE_NOTE_REQUIRED',
  'SUBTREE_TOO_LARGE',
  'SUBTREE_TOO_DEEP',
  'HIDDEN_DESCENDANTS',
  // 5b: yasam dongusu icerik kilidi (guncelleme yollari)
  'WORKFLOW_LOCKED',
];

// Merkezi 4 argumanli hata ara katmani (body-parser hatalari + yakalanmamis
// hatalar). JSON doner; HTML yigin izi ASLA.
function bodyErrorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed')
    return res.status(400).json({ code: 'INVALID_JSON', error: 'Geçersiz JSON gövdesi.' });
  if (err?.type === 'entity.too.large')
    return res.status(413).json({ code: 'REQUEST_BODY_TOO_LARGE', error: 'İstek gövdesi çok büyük.' });
  if (err?.status >= 400 && err.status < 500 && err.expose) {
    return res.status(err.status).json({ error: 'Geçersiz istek gövdesi.' });
  }
  return fail(res, err);
}

// Istege bagli metin alanlari: verilmisse (null/undefined degilse) string
// olmali. Aksi halde `.trim()` TypeError'i 500'e donusurdu.
// REQ-20 (Asama 5): metin alanlarinin karakter ust sinirlari (tek tablo).
// Zengin metin (description/definition) gomulu gorsel tasiyabildigi icin genis;
// govde zaten 2 MB ile sinirli.
export const TEXT_FIELD_MAX = Object.freeze({
  title: 500,
  name: 200,
  term: 200,
  field: 100,
  codePrefix: 40,
  username: 64,
  description: 1_000_000,
  definition: 200_000,
});
const invalidNativeField = (message, code = 'INVALID_FIELD') =>
  Object.assign(bad(message), { [NATIVE_FIELD_VALIDATION]: code });

function assertStrings(b, keys) {
  for (const k of keys) {
    const v = b?.[k];
    if (v !== undefined && v !== null && typeof v !== 'string')
      throw invalidNativeField(`"${k}" alanı metin olmalıdır.`);
    const max = TEXT_FIELD_MAX[k];
    if (typeof v === 'string' && max && v.trim().length > max)
      throw invalidNativeField(`"${k}" en fazla ${max} karakter olabilir.`);
  }
}

// REQ-21 (Asama 5): kod oneki her yolda (olusturma / PATCH / code-prefix) ayni
// kurala tabidir (textIdPrefix.js ile ayni desen).
const CODE_PREFIX_RE = /^[A-Za-z0-9ĞÜŞİÖÇğüşıöç._-]+$/;
function cleanCodePrefix(value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (v.length > TEXT_FIELD_MAX.codePrefix)
    throw bad(`Kod öneki en fazla ${TEXT_FIELD_MAX.codePrefix} karakter olabilir.`);
  if (!CODE_PREFIX_RE.test(v))
    throw invalidNativeField('Kod öneki yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.');
  return v;
}

// Only the displayed code can be renamed. UUID links, old revisions and the registry stay intact.
async function applyTextIdChange(tx, req, pid, body, current, data, kind) {
  if (body.text_id == null || (typeof body.text_id === 'string' && body.text_id.trim() === current.text_id)) return;
  if (!(await canChangeTextId(tx, req, pid))) throw invalidNativeField('text_id değiştirilemez.', 'IMMUTABLE_TEXT_ID');
  if (body.expectedTextId !== current.text_id)
    throw bad('Kayıt kimliği değişti. Yenileyip tekrar deneyin.', 409, 'TEXT_ID_CONFLICT');
  const next = validateClientTextId(body.text_id);
  if (!next) throw invalidNativeField('ID boş bırakılamaz.');
  if (body.cosmetic === true) throw invalidNativeField('ID değişikliği biçimsel düzeltme olarak kaydedilemez.');
  if (kind === 'testcase') {
    const placement = await tx.documentNode.findFirst({
      where: { projectId: pid, testCaseId: current.id },
      select: { parent: { select: { attributes: true } } },
    });
    const category = placement?.parent?.attributes?.tadCategory;
    if (category?.role === 'cases' && !matchesTadSeries(next, category))
      throw invalidNativeField('Test ID’si bağlı olduğu kategorinin numara aralığında olmalıdır.');
  }
  if (kind === 'requirement') {
    // These fields store literal codes. Never rewrite another (possibly locked) document implicitly.
    const referenced = await tx.testCase.findMany({
      where: {
        projectId: pid,
        OR: ['tad_steprefs', 'tad_refs', 'tad_addressed'].map((key) => ({
          attributes: { path: [key], string_contains: current.text_id },
        })),
      },
      select: { attributes: true },
    });
    if (referenced.some((test) => tadImportCodes(test.attributes).includes(current.text_id)))
      throw bad(
        'ID bir test metninde veya adımında kullanılıyor. Önce ilgili referansları güncelleyin.',
        409,
        'TEXT_ID_REFERENCED',
      );
  }
  data.text_id = await resolveTextId(pid, next, current.type || kind, kind === 'testcase', tx);
}

// Serbest metin `role` (display) yetkili rol adlarini (PM/Admin) tasiyamaz:
// yetki YALNIZ roleKey ile verilir.
function cleanFreeRole(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') throw bad('role alanı metin olmalıdır.', 400, 'INVALID_FIELD');
  const role = value.trim();
  if (!role) return fallback;
  if (isReservedRoleName(role))
    throw bad('Yetkili rol adı serbest metin olarak atanamaz. roleKey kullanın.', 400, 'INVALID_FIELD');
  return role;
}
const bad = (msg, status = 400, code, extra) =>
  Object.assign(new Error(msg), { status, ...(code ? { code } : {}), ...(extra || {}) });
// Faz 3: supheli temizleme cozumu ('gozden gecirildi, etkilenmiyor' | 'guncellendi').
function clearResolutionOf(req) {
  const r = req.body?.resolution;
  if (r === undefined || r === null || r === '') return 'not_affected';
  if (!CLEAR_RESOLUTIONS.includes(r))
    throw bad(`resolution değeri şunlardan biri olmalıdır: ${CLEAR_RESOLUTIONS.join(' | ')}.`, 400, 'INVALID_FIELD');
  return r;
}
// Faz 3: "anlami degistirmeyen duzeltme" isareti (supheli yayilimi yok) —
// manage_change_requests izni ister. Yanit: true | false.
async function cosmeticFlagOf(req, b) {
  if (b?.cosmetic === undefined || b?.cosmetic === false || b?.cosmetic === null) return false;
  if (b.cosmetic !== true) throw bad('cosmetic değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'manage_change_requests'))
    throw bad(
      'Anlamı değiştirmeyen düzeltme işareti için yetkiniz yok (manage_change_requests).',
      403,
      'COSMETIC_NOT_ALLOWED',
    );
  return true;
}

// --- AUTHZ-01/02: rol izin matrisi sunucuda (permissions.js) -----------------
//  perm(key[, resolver]) : ara katman; can(req, key, comp) : handler ici kontrol.
//  canEntity : kaydin tipinden bilesen anahtari (componentKeyOf) turetir.
const perm = (key, resolver) => requirePermission(prisma, key, resolver);
const can = (req, key, comp = null) => assertPermission(prisma, req, req.params.pid, key, comp);
const canEntity = (req, key, entityType, entity) => can(req, key, componentKeyOf(entityType, entity?.type));
// Tur 2 (B2-7): alt agac geri yuklemede her torun icin silme yetkisi sorulur.
const restoreGuard = (req, entityType) => async (row) => {
  try {
    if (entityType === 'glossary') await can(req, 'delete');
    else await canEntity(req, 'delete', entityType, row);
    return true;
  } catch (e) {
    if (e?.status === 403) return false;
    throw e;
  }
};
//  Okuma filtresi: kullanicinin `read` bileseninde olmayan tipleri SQL where
//  ile disarida birakir. queryType (?type=) verilmisse onunla kesisir.
async function readTypeFilter(req, entityType, queryType) {
  const rw = await readTypeWhere(prisma, req, entityType);
  if (!rw) return queryType ? { type: queryType } : {};
  return { type: { in: queryType ? rw.type.in.filter((t) => t === queryType) : rw.type.in } };
}
const readTypes = async (req, entityType) => (await readTypeWhere(prisma, req, entityType))?.type.in ?? null;
//  Toplu islemler: secilen her kaydin (tipine gore) bileseninde izin gerekir;
//  biri bile yetkisizse istek tumuyle 403 (kismi uygulama yok).
async function assertRowsPermission(req, key, entityType, rows) {
  for (const t of new Set(rows.map((r) => r.type))) await canEntity(req, key, entityType, { type: t });
}
//  `read` bileseni disinda kalan gereksinim/test id'leri (tum tipler aciksa null).
//  Bag/etki gibi tipsiz listelerde SQL where (notIn) olarak kullanilir.
async function hiddenEntityIds(req) {
  const [rw, tw] = [await readTypeWhere(prisma, req, 'requirement'), await readTypeWhere(prisma, req, 'testcase')];
  if (!rw && !tw) return null;
  const ids = [];
  if (rw)
    ids.push(
      ...(
        await prisma.requirement.findMany({
          where: { projectId: req.params.pid, type: { notIn: rw.type.in } },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
  if (tw)
    ids.push(
      ...(
        await prisma.testCase.findMany({
          where: { projectId: req.params.pid, type: { notIn: tw.type.in } },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
  return ids;
}
//  K9: cop kutusundaki gereksinim/test id'leri — polimorfik (entityId) satirlar
//  (Approval) icin; bu satirlar korunur ama normal listelerde gorunmez.
async function trashedEntityIds(pid) {
  const where = { projectId: pid, deletedAt: { not: null } };
  const [r, t] = await Promise.all([
    prisma.requirement.findMany({ where, select: { id: true } }),
    prisma.testCase.findMany({ where, select: { id: true } }),
  ]);
  return [...r, ...t].map((x) => x.id);
}
//  Bag izni (UI LinkManager/Glossary ile ayni kural):
//   Satisfies  : link_satisfies, uclardan birinin (alt ya da ust) bileseni
//                (LinkManager hem "ust sec" hem "alt sec" sunar; izin satirin
//                kendi bileseninden okunur).
//   Verifies   : link_verifies, testin (to) bileseni.
//   Assigned To: link_assigned (UI bilesensiz denetler: Glossary.jsx).
async function assertLinkPermission(req, type, fromR, toR) {
  const perms = await userPermissions(prisma, req);
  if (type === VERIFICATION_LINK_TYPE && (!linkEndpointReadable(perms, fromR) || !linkEndpointReadable(perms, toR)))
    throw bad('Bağlantının bir veya iki ucu bulunamadı.', 404, 'NOT_FOUND');
  // 1b: bag tipinin izin anahtari (permissionKey) yerlesik uc kuraldan birini secer;
  // ozel bag tipleri matrisi patlatmaz (varsayilan link_satisfies davranisi).
  const lt = currentModel().linkType(type);
  const key = lt?.permissionKey;
  let ok;
  if (key === 'link_satisfies') {
    const comps = [fromR, toR]
      .filter((r) => r?.kind === 'requirement')
      .map((r) => componentKeyOf('requirement', r.node.type));
    ok = comps.length ? comps.some((c) => permits(perms, 'link_satisfies', c)) : permits(perms, 'link_satisfies');
  } else if (key === 'link_verifies') {
    ok =
      toR?.kind === 'test'
        ? permits(perms, 'link_verifies', componentKeyOf('testcase', toR.node.type))
        : permits(perms, 'link_verifies');
  } else if (key === 'link_assigned') {
    ok = permits(perms, 'link_assigned');
  } else assertKnownLinkType(type);
  if (!ok) throw bad('Bu bağlantı türü için yetkiniz yok.', 403, 'PERMISSION_DENIED');
}

// Y-11: tanimsiz bag tipi bir YETKI sorunu degil, gecersiz istektir -> 400
// (izin denetiminden ONCE).
function assertKnownLinkType(type) {
  const model = currentModel();
  if (!model.linkType(type)) {
    const keys = model.linkTypeKeys();
    throw Object.assign(
      bad(`Bilinmeyen bağlantı türü: "${String(type).slice(0, 40)}". Geçerli türler: ${keys.join(', ')}.`, 400),
      { code: 'UNKNOWN_LINK_TYPE' },
    );
  }
}
//  Bilesen (Component) sayfasi: UI `canManageComponents` ile ayni kural —
//  herhangi bir gereksinim bileseninde izin yeterli (Components.jsx).
const REQ_COMPONENT_KEYS = ['req-user', 'req-system', 'req-subsystem'];
const permAnyReq = (key) => async (req, res, next) => {
  try {
    const perms = await userPermissions(prisma, req);
    if (!REQ_COMPONENT_KEYS.some((c) => permits(perms, key, c))) throw bad('Bu işlem için yetkiniz yok.', 403);
    next();
  } catch (e) {
    fail(res, e);
  }
};

// --- Kaynak izlenebilirligi (dokumandan metin secerek gereksinim olusturma) --
//  Istemciden gelen kaynak bilgisini dogrular ve saklanacak hale getirir.
//  Dokuman ayni PROJEYE ait olmali (IDOR); degilse kaynak sessizce yok sayilmaz,
//  hata verilir. Alinti ve dokuman adi ANLIK KOPYA olarak yazilir: dokuman
//  sonradan silinse de (bag SetNull ile bosa duser) UI "kaynak dokuman
//  silinmis: <ad>" diyebilsin.
async function resolveSource(pid, body) {
  const docId = body?.sourceDocumentId;
  if (!docId) return {};
  const doc = await prisma.projectDocument.findFirst({
    where: { id: String(docId), projectId: pid },
    select: { id: true, fileName: true, clearanceLevel: true },
  });
  if (!doc) throw bad('Kaynak doküman bulunamadı.', 400, 'DOCUMENT_NOT_FOUND');
  const toInt = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
  const start = toInt(body.sourceStart);
  const end = toInt(body.sourceEnd);
  return {
    sourceLevel: doc.clearanceLevel ?? 1,
    sourceDocumentId: doc.id,
    sourceDocumentName: doc.fileName,
    sourceStart: start,
    sourceEnd: end !== null && start !== null && end > start ? end : null,
    sourceQuote:
      String(body.sourceQuote || '')
        .trim()
        .slice(0, 5000) || null,
  };
}

// --- Bilesen bagi (Issue #138) ---------------------------------------------
//  Gereksinimin baglandigi ELLE tanimli bilesen. Bos/null bag KALDIRIR.
//  Baska projenin bileseni kabul edilmez (IDOR).
async function resolveComponentId(pid, value) {
  if (value === null || value === undefined || value === '') return null;
  const row = await prisma.component.findFirst({ where: { id: String(value), projectId: pid }, select: { id: true } });
  if (!row) throw Object.assign(bad('Bileşen bulunamadı.', 404), { [NATIVE_FIELD_VALIDATION]: 'COMPONENT_NOT_FOUND' });
  return row.id;
}

// --- Faz 1: yeni gereksinimin belgeye yerlestirilmesi (istege bagli) ---------
//  POST /requirements govdesinde documentId (+ parentNodeId) verilirse kayit
//  ayni transaction'da o belgenin sonuna (ya da basligin altina) eklenir.
async function resolvePlacement(req, pid, b) {
  if (!b.documentId) return null;
  const doc = await prisma.document.findFirst({ where: { id: String(b.documentId), projectId: pid } });
  if (!doc) throw Object.assign(bad('Doküman bulunamadı.', 404), { code: 'DOCUMENT_NOT_FOUND' });
  await can(req, 'manage_documents');
  let parent = null;
  if (b.parentNodeId) {
    parent = await prisma.documentNode.findFirst({ where: { id: String(b.parentNodeId), documentId: doc.id } });
    if (!parent || parent.kind === 'text')
      throw Object.assign(bad('Üst başlık bu dokümanda bulunamadı.'), { code: 'INVALID_NODE_PARENT' });
  }
  return { doc, parent };
}
async function placeRequirementTx(tx, pid, { doc, parent }, created, actor) {
  await assertReviewReasonTx(tx, doc.id);
  const sibs = await tx.documentNode.findMany({
    where: { documentId: doc.id, parentNodeId: parent?.id ?? null },
    select: { sortKey: true },
  });
  const last = sibs
    .map((x) => x.sortKey)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .pop();
  const node = await tx.documentNode.create({
    data: {
      projectId: pid,
      documentId: doc.id,
      parentNodeId: parent?.id ?? null,
      sortKey: keyAfter(last),
      kind: 'requirement',
      requirementId: created.id,
      createdBy: actor,
    },
  });
  await audit(
    pid,
    {
      action: 'NODE_ADD',
      entityType: 'document-node',
      entityId: node.id,
      textId: created.text_id,
      actor,
      message: `Dokümana eklendi (${doc.code}): ${nodePhrase(node, created, doc.clearanceLevel)}.`,
    },
    tx,
  );
}

// Etki analizinde kullanilan "ilgili dokuman" etiket listesini temizler.
function normalizeDocuments(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((s) => String(s ?? '').trim()).filter(Boolean))];
}

// --- Audit yardimcisi -------------------------------------------------------
//  Asama 1 (K4/BSL-23/BSL-24):
//   - `actor` HER ZAMAN oturumdaki kullanicidir: acikca verilmediyse istek
//     baglamindan (auditCtx) okunur — NULL aktorlu satir kalmaz.
//   - Hata YUTULMAZ: audit yazilamazsa istek basarisiz olur. Is degisikligiyle
//     ayni transaction'da yazmak icin ucuncu arguman olarak `tx` verilir; o
//     zaman audit hatasi tum degisikligi geri sarar.
const auditCtx = new AsyncLocalStorage();
const currentActor = () => auditCtx.getStore()?.userId ?? null;
async function audit(projectId, entry, client = prisma) {
  const actor = entry.actor ?? currentActor();
  // 2b-2: toplu guncelleme (bulkEdit.js) ayni istegin tum denetim satirlarina TEK batch kimligi
  // yazar; sema degismeden mesajin sonuna "[toplu:<kimlik>]" eklenir (BULK_UPDATE ozet satirinin
  // entityId'si ayni kimliktir).
  const batch = bulkBatchStore.getStore();
  // Gerekçesi ayrıca verilmeyen satır, isteğin değişiklik gerekçesini taşır (chainCommon.js audit ile aynı).
  const data = { projectId, ...entry, actor, reason: entry.reason || scopeReason() };
  if (batch && data.message) data.message = `${data.message} ${batchTag(batch.batchId)}`;
  return client.auditLog.create({ data });
}

// Audit'te saklanan metin degerleri: uzun metin 2000 karakterde kesilir.
const AUDIT_VALUE_MAX = 2000;
function auditValue(v) {
  if (v === undefined || v === null) return null;
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  return text.length > AUDIT_VALUE_MAX ? `${text.slice(0, AUDIT_VALUE_MAX)}…` : text;
}
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Alan duzeyi fark (REQ-11/BSL-24). `keys` dogrudan kolonlar; `attributes`
 * torbasi anahtar bazinda (`attributes.<key>`) karsilastirilir.
 * Donus: { fields: [..], oldValue, newValue } — degisiklik yoksa null.
 * Bicim (TUTARLI): field = degisen alan adlari (virgulle), oldValue/newValue
 * = { alan: deger } JSON'u (her deger 2000 karakterde kesilir).
 */
function fieldDiff(before, data, keys) {
  const changes = [];
  for (const k of keys) {
    if (data[k] !== undefined && !sameValue(before[k], data[k])) changes.push([k, before[k], data[k]]);
  }
  if (data.attributes !== undefined) {
    const oldA = before.attributes || {};
    const newA = data.attributes || {};
    for (const k of new Set([...Object.keys(oldA), ...Object.keys(newA)])) {
      if (!sameValue(oldA[k], newA[k])) changes.push([`attributes.${k}`, oldA[k], newA[k]]);
    }
  }
  if (changes.length === 0) return null;
  const oldValue = {};
  const newValue = {};
  for (const [k, o, n] of changes) {
    oldValue[k] = auditValue(o);
    newValue[k] = auditValue(n);
  }
  return {
    fields: changes.map(([k]) => k),
    field: changes.map(([k]) => k).join(','),
    oldValue: JSON.stringify(oldValue),
    newValue: JSON.stringify(newValue),
  };
}

// Kaydi olusturan yazar SUNUCUDA belirlenir (istemcinin `author`'u yok sayilir).
async function authorNameOf(req, db = prisma) {
  const userId = req.auth?.userId;
  if (!userId) return 'unknown';
  const u = await db.user.findUnique({ where: { id: userId }, select: { name: true, username: true } });
  return (u?.name || '').trim() || u?.username || userId;
}

// "PM" yetkisi (kilit acma, kilitli kayda bag vb.) Faz 0'dan beri PROJE
// LIDERI demektir: oturum kullanicisinin BU projedeki uyelik rolu 'pm'.
// Guard (req.projectAccess) uyeligi her istekte DB'den okur.
async function isRequestPM(req) {
  return isProjectLead(req);
}

// K8/REQ-09: istemcinin bildigi surum. Yoksa undefined (geriye uyum).
function expectedVersionOf(b) {
  const v = b?.expectedVersion;
  if (v === undefined || v === null) return undefined;
  if (!Number.isInteger(v) || v < 1) throw invalidNativeField('expectedVersion pozitif bir tam sayı olmalıdır.');
  return v;
}
const versionConflict = (currentVersion) =>
  Object.assign(new Error('Kayıt başka biri tarafından değiştirildi.'), {
    status: 409,
    code: 'VERSION_CONFLICT',
    currentVersion,
  });

// Kimlik listesi (ids) dogrulamasi: dizi + metin elemanlar; aksi 400.
function assertIdList(ids, label = 'ids') {
  if (!Array.isArray(ids) || ids.length === 0) throw invalidNativeField(`En az bir ${label} değeri zorunludur.`);
  if (!ids.every((id) => typeof id === 'string' && id))
    throw invalidNativeField(`${label} metin kimliklerden oluşmalıdır.`);
}
const assertIdString = (v, label) => {
  if (typeof v !== 'string' || !v) throw invalidNativeField(`${label} alanı zorunludur ve metin olmalıdır.`);
};

// Satiri FOR UPDATE ile kilitleyip guncel halini okur (REQ-10). Ham SQL kendi
// clearance kosulunu tasir; gorunmeyen satir 404.
async function lockRow(tx, table, label, id) {
  const level = currentClearance() ?? 5;
  const hit =
    table === 'Requirement'
      ? await tx.$queryRaw`SELECT id FROM "Requirement" WHERE id = ${id} AND "clearanceLevel" <= ${level} AND "deletedAt" IS NULL FOR UPDATE`
      : await tx.$queryRaw`SELECT id FROM "TestCase" WHERE id = ${id} AND "clearanceLevel" <= ${level} AND "deletedAt" IS NULL FOR UPDATE`;
  const model = table === 'Requirement' ? 'requirement' : 'testCase';
  const row = hit.length ? await tx[model].findUnique({ where: { id } }) : null;
  if (!row) throw bad(`${label === 'requirement' ? 'Gereksinim' : 'Test'} bulunamadı.`, 404);
  return row;
}

// A4/A5 + K9: tekil silme = SOFT-DELETE (cop kutusu, bkz. softDelete.js).
// Baglar kaldirilir (anlik goruntusu DELETE audit'inde), kayit + history/yorum/
// onay/atama yerinde kalir; hepsi TEK transaction — audit yazilamazsa geri sarilir.
function deleteEntityTx(pid, entityType, before, req, message) {
  return projectTx(pid, async (tx) =>
    softDeleteTx(tx, pid, entityType, [before], {
      reason: await removalReasonTx(tx, req, entityType, [before.id]),
      actor: actorOf(req),
      messageOf: () => message,
      documentGate: {},
    }),
  );
}

/**
 * Silme gerekçesi. Kişinin kendi, hiç gönderilmemiş dokümanındaki maddede zorunlu değildir, yazılmışsa
 * yine kaydedilir. Karar proje kilidi altında verilir, çünkü doküman bu arada gönderilmiş olabilir.
 */
async function removalReasonTx(tx, req, entityType, ids) {
  const required =
    !scopeReason() && (entityType === 'glossary' || (await itemRemovalReasonRequiredTx(tx, ids, req.auth?.userId)));
  return requireReason(req, { required }) ?? scopeReason();
}

// K13: gereksinim silme — cocuklar icin acik karar (childPolicy). Govdede ya
// da sorguda: childPolicy = 'reject' (varsayilan) | 'reparent' | 'cascade';
// reparent icin istege bagli newParentId (yoksa silinen dugumun ustu).
function childPolicyOf(req) {
  const raw = req.body?.childPolicy ?? req.query?.childPolicy ?? 'reject';
  if (typeof raw !== 'string' || !CHILD_POLICIES.includes(raw))
    throw Object.assign(bad('Geçersiz childPolicy (reject | reparent | cascade).'), { code: 'INVALID_CHILD_POLICY' });
  const np = req.body?.newParentId ?? (req.query?.newParentId === undefined ? undefined : req.query.newParentId);
  if (np !== undefined && np !== null && typeof np !== 'string')
    throw invalidNativeField('newParentId metin olmalıdır.');
  return { policy: raw, newParentId: np === '' ? null : np };
}

// Politikayi uygular + (gerekirse alt agacla birlikte) cop kutusuna tasir;
// hepsi TEK transaction. messageOf(row) null donerse alt agac mesaji yazilir.
function deleteRequirementsTx(pid, rows, { policy, newParentId }, req, messageOf) {
  const actor = actorOf(req);
  const reasonFor = (tx, list) =>
    removalReasonTx(
      tx,
      req,
      'requirement',
      list.map((r) => r.id),
    );
  return projectTx(pid, async (tx) => {
    const reason = await reasonFor(tx, rows);
    const { extraRows, reparented } = await applyChildPolicyTx(tx, pid, rows, { policy, newParentId, actor, reason });
    // Alt ağaçta başkasının ya da gönderilmiş bir dokümanın maddesi varsa gerekçe yine zorunludur.
    if (extraRows.length) await reasonFor(tx, extraRows);
    const roots = new Map(rows.map((r) => [r.id, r]));
    const all = new Map([...rows, ...extraRows].map((x) => [x.id, x]));
    const rootOf = new Map();
    for (const r of extraRows) {
      let p = r.parentId;
      while (p && !roots.has(p) && all.has(p)) p = all.get(p).parentId;
      rootOf.set(r.id, roots.get(p) ?? rows[0]);
    }
    await softDeleteTx(tx, pid, 'requirement', [...rows, ...extraRows], {
      reason,
      actor,
      documentGate: {},
      messageOf: (r) =>
        (roots.has(r.id) && messageOf(r)) ||
        `Alt ağaçla birlikte silindi (kök: ${rootOf.get(r.id)?.text_id ?? '?'}): "${labelOf(r)}".`,
      extraOf: (r) => (rootOf.has(r.id) ? { cascadeRoot: rootOf.get(r.id).id } : {}),
    });
    return {
      childPolicy: policy,
      cascaded: extraRows.map((r) => ({ id: r.id, text_id: r.text_id })),
      reparented,
    };
  });
}

// TRC-02: oy sifirlama izi.
function auditApprovalReset(tx, pid, entityType, row, count, actor, why = 'içerik değişti') {
  return audit(
    pid,
    {
      action: 'APPROVAL_RESET',
      entityType,
      entityId: row.id,
      textId: row.text_id,
      actor,
      oldValue: String(count),
      message: `${count} onay/ret oyu geçersiz kılındı (${why}). Onay durumu Beklemede.`,
    },
    tx,
  );
}

// --- Onay yorumu temizleyici (Issue #126) ----------------------------------
//  Onay yorumu DUZ METINDIR (zengin metin degil): kirpilir, uzunlugu sinirlanir,
//  bos ise null'a duser (panelde "yorum yok" olarak gorunur).
const APPROVAL_COMMENT_MAX = 1000;
function cleanComment(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().slice(0, APPROVAL_COMMENT_MAX);
  return text === '' ? null : text;
}

/** "Duzenleme iste" oyu (ve yorumu) neyin degisecegini soylemek zorundadir. */
function assertChangesComment(value) {
  if ((cleanComment(value)?.length ?? 0) < CHANGES_COMMENT_MIN)
    throw bad('Neyin değişmesini istediğinizi yazın (en az 3 karakter).', 400, 'CHANGES_COMMENT_REQUIRED');
}

/** Oy denetim satirinin eylemi ve metni. Duzenleme isteginin metni gecmiste kalir. */
function voteAuditEntry(decision, voterName, comment, batchId = null) {
  const tag = batchId ? ` [Toplu işlem: ${batchId}]` : '';
  if (decision === DECISION.CHANGES)
    return { action: 'APPROVAL_CHANGES_VOTE', message: `Düzenleme istendi: ${voterName}. "${comment}"${tag}` };
  if (decision === DECISION.REJECT)
    return { action: 'APPROVAL_REJECT_VOTE', message: `Reddedildi: ${voterName}.${tag}` };
  return { action: 'APPROVAL_VOTE', message: `Onaylandı: ${voterName}.${tag}` };
}

/** Toplu işlem kimliği (istemci üretir): isteğe bağlı, kısa ve yalnız harf/rakam/`-_.:`. */
const BATCH_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
function cleanBatchId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !BATCH_ID_RE.test(value))
    throw bad('batchId en çok 64 karakterlik kısa bir kimlik olmalıdır.', 400, 'INVALID_FIELD');
  return value;
}

// --- Sistem geneli (proje-bagimsiz) denetim (Issue #86) --------------------
//  Auth olaylari (login/refresh/logout/lock) proje-ceperli AuditLog'dan AYRI,
//  global SystemAuditLog tablosuna yazilir. Kimlik dogrulanamadiginda userId
//  null olabilir (orn. basarisiz login — kullanici henuz bilinmiyor).
// Tur 2 (B2-5): parola baska bir yoldan degisince (self-servis, admin) o kullanicinin bekleyen
// sifirlama istekleri kapanir ve canli baglantisi gecersizlesir (sifirlama tamamlamadaki kural).
async function expirePasswordResetsTx(tx, userId) {
  const now = new Date();
  await tx.passwordResetRequest.updateMany({
    where: { userId, status: { in: ['pending', 'duplicate'] } },
    data: { status: 'superseded', resolvedAt: now, tokenExpiresAt: now },
  });
}

async function auditSystem(action, { userId = null, ...metadata } = {}) {
  try {
    await prisma.systemAuditLog.create({ data: { userId, action, metadata } });
  } catch (e) {
    logger.error('audit.system_write_failed', { err: e });
  }
}

// Request ceiling is operation-scoped. Project access and record permissions are enforced separately.
function clearanceFilter(req) {
  const level = req.auth?.clearanceLevel ?? 1;
  return { clearanceLevel: { lte: level } };
}

// ===========================================================================
//  PERF-07: opt-in keyset sayfalama + sunucu tarafi arama/suzgec.
//  `limit` (1..PAGE_MAX) verilirse yanit { data, nextCursor, total? } olur;
//  `cursor` bir onceki yanitin nextCursor'idir (opak, base64url JSON). total
//  yalniz ilk sayfada (cursor yokken) hesaplanir. Siralama her uc icin sabit
//  ve tekildir (son anahtar daima `id`) -> sayfalar arasi atlama/tekrar yok.
//  `limit` YOKSA davranis eskisiyle ayni (dizi) — yalniz guvenlik tavani
//  (LIST_HARD_LIMIT) asilirsa liste kirpilir ve X-List-Truncated / Warning
//  basliklari doner (hata yerine uyari). Tum sorgular istek kapsamli Prisma
//  ile calisir: clearance + cop kutusu suzgecleri SQL'de uygulanmaya devam eder.
// ===========================================================================
const PAGE_MAX = 500;
const LIST_HARD_LIMIT = Math.max(1, Number(process.env.LIST_HARD_LIMIT) || 20000);
const pageError = (msg) => Object.assign(bad(msg), { code: 'INVALID_PAGINATION' });
// Hosgorulu tam sayi sorgu parametresi (docInsights.js ile ayni desen): tam sayiya
// cevrilir (2.5 -> 2), 0 / gecersiz -> varsayilan, sonra [min, max] araligina kirpilir.
const clampIntParam = (raw, def, min, max) => Math.min(max, Math.max(min, Number.parseInt(raw, 10) || def));

function parsePage(req) {
  const q = req.query || {};
  if (q.limit === undefined) {
    if (q.cursor !== undefined) throw pageError('cursor yalniz limit ile kullanilabilir.');
    return null;
  }
  const limit = Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX)
    throw pageError(`limit 1-${PAGE_MAX} arasinda bir tam sayi olmali.`);
  let cursor = null;
  if (q.cursor !== undefined && q.cursor !== '') {
    try {
      cursor = JSON.parse(Buffer.from(String(q.cursor), 'base64url').toString('utf8'));
    } catch {
      cursor = null;
    }
    if (!Array.isArray(cursor) || cursor.length === 0) throw pageError('Gecersiz cursor.');
  }
  return { limit, cursor };
}

// keys: [[alan, 'asc'|'desc', 'date'?], ...] — son anahtar tekil olmali (id).
function keysetWhere(keys, cursor) {
  if (!cursor) return null;
  if (cursor.length !== keys.length) throw pageError('Gecersiz cursor.');
  const vals = keys.map(([, , kind], i) => {
    const v = cursor[i];
    if (kind === 'date') {
      const d = new Date(v);
      if (typeof v !== 'string' || Number.isNaN(d.getTime())) throw pageError('Gecersiz cursor.');
      return d;
    }
    if (typeof v !== 'string') throw pageError('Gecersiz cursor.');
    return v;
  });
  const or = keys.map(([field, dir], i) => {
    const clause = {};
    for (let j = 0; j < i; j += 1) clause[keys[j][0]] = vals[j];
    clause[field] = { [dir === 'desc' ? 'lt' : 'gt']: vals[i] };
    return clause;
  });
  return { OR: or };
}

const cursorOf = (row, keys) =>
  Buffer.from(
    JSON.stringify(keys.map(([f, , kind]) => (kind === 'date' ? new Date(row[f]).toISOString() : row[f]))),
  ).toString('base64url');

/**
 * Ortak liste yurutucusu. map(rows) -> yanit satirlari (async olabilir).
 * legacyTake: sayfalamasiz modda eski sabit tavan (audit: 1000) — verilirse
 * eski davranis aynen korunur.
 */
// REQ-23 (Asama 5): kod (text_id) dogal sirasi — sayisal sonek sayi olarak.
const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' });
const naturalByTextId = (a, b) =>
  naturalCollator.compare(a.text_id ?? '', b.text_id ?? '') || String(a.id).localeCompare(String(b.id));

async function listRows(
  req,
  res,
  { model, reader = prisma[model], where, keys, map = (r) => r, legacyOrderBy, legacyTake },
) {
  const page = parsePage(req);
  const orderBy = keys.map(([f, dir]) => ({ [f]: dir }));
  if (!page) {
    const take = legacyTake ?? LIST_HARD_LIMIT + 1;
    const rows = await reader.findMany({ where, orderBy: legacyOrderBy ?? orderBy, take });
    // Sayfasiz (tam liste) modda text_id sirali listeler dogal siraya cevrilir.
    // (Imlecli sayfalama DB'nin metin sirasini korur — imlec kararliligi icin.)
    if (keys[0]?.[0] === 'text_id' && keys[0][1] === 'asc') rows.sort(naturalByTextId);
    if (legacyTake === undefined && rows.length > LIST_HARD_LIMIT) {
      rows.length = LIST_HARD_LIMIT;
      res.set('X-List-Truncated', 'true');
      res.set('X-List-Limit', String(LIST_HARD_LIMIT));
      res.set(
        'Warning',
        `199 gitsis "Liste ${LIST_HARD_LIMIT} kayitta kirpildi; tamami icin ?limit=&cursor= ile sayfalayin."`,
      );
    }
    return map(rows);
  }
  const kw = keysetWhere(keys, page.cursor);
  // Ust duzey anahtarlar korunur (orn. cop kutusunun `deletedAt` kacisi db.js'te
  // yalniz ust duzeyde taninir); imlec kosulu AND listesine eklenir.
  const prevAnd = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  const rows = await reader.findMany({
    where: kw ? { ...where, AND: allOf([...prevAnd, kw]) } : where,
    orderBy,
    take: page.limit + 1,
  });
  const hasMore = rows.length > page.limit;
  if (hasMore) rows.length = page.limit;
  const out = { data: await map(rows), nextCursor: hasMore ? cursorOf(rows[rows.length - 1], keys) : null };
  if (!page.cursor) out.total = await reader.count({ where });
  return out;
}

// Kosul birlesimi. NOT: db.js istek-kapsamli genisletme ust duzey `AND`'i
// `[where.AND, policy]` diye sarar; dizi verilirse ic ice dizi olusur ve Prisma
// reddeder. Bu yuzden ust duzeyde AND daima TEK nesnedir.
const allOf = (parts) => ({ AND: parts.length === 1 ? parts[0] : { AND: parts } });

// Sorgu degeri: tek deger ya da virgulle ayrilmis liste -> Prisma kosulu.
function listParam(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const parts = (Array.isArray(v) ? v : String(v).split(','))
    .map((x) => String(x).trim())
    .filter(Boolean)
    .slice(0, 50);
  if (parts.length === 0) return undefined;
  return parts.length === 1 ? parts[0] : { in: parts };
}
// Serbest metin aramasi (?q=): verilen alanlarda buyuk/kucuk harf duyarsiz.
function textSearch(q, fields, maxLength = 200) {
  if (typeof q !== 'string' || !q.trim()) return null;
  const term = q.trim().slice(0, maxLength);
  return { OR: fields.map((f) => ({ [f]: { contains: term, mode: 'insensitive' } })) };
}
// Ortak gereksinim/test suzgecleri (status, approvalStatus, assignee, component).
function entityFilters(req, { component = false } = {}) {
  const q = req.query || {};
  const and = [];
  const status = listParam(q.status);
  if (status !== undefined) and.push({ status });
  const approvalStatus = listParam(q.approvalStatus);
  if (approvalStatus !== undefined) and.push({ approvalStatus });
  if (q.verificationStatus !== undefined && !component) {
    const v = listParam(q.verificationStatus);
    if (v !== undefined) and.push({ verificationStatus: v });
  }
  const assignee = listParam(q.assignee);
  if (assignee !== undefined)
    and.push(assignee === 'none' ? { assignees: { none: {} } } : { assignees: { some: { userId: assignee } } });
  if (component) {
    const comp = listParam(q.component);
    if (comp !== undefined) and.push({ componentId: comp === 'none' ? null : comp });
  }
  return and;
}

function assertRequirementVisible(req, row) {
  const level = req.auth?.clearanceLevel ?? 1;
  if (row && row.clearanceLevel != null && row.clearanceLevel > level) {
    throw bad('Bu gereksinime erişim yetkiniz yok.', 403);
  }
}

// --- Sorumlu personel (is atama) -------------------------------------------
//  Atama artik COKLUDUR (bir kayda birden fazla sorumlu) ve tum mantik
//  src/assignees.js icindedir: dogrulama (proje sinirini asma korumasi),
//  ara tabloya yazma, legacy `assigneeId` kolonunu senkron tutma ve ASSIGN
//  audit kaydi. Buradaki sarmalayicilar yalnizca prisma/audit'i baglar.
//  Issue #97/A: atanan kisi Personel degil USER'dir (uyelik ProjectMember).
const assigneeIdsFrom = (body, pid) => resolveAssigneeIds(prisma, pid, body);
const logAssignment = (pid, entry, client = prisma) =>
  auditAssignment(client, (p, e) => audit(p, e, client), pid, entry);

// --- text_id ureteci: idGen.js'e tasindi (Issue #9 / Adim 3) — split'in yeni
//  text_id'leri de ayni kara-liste garantisiyle, interaktif transaction
//  icinden uretebilmesi icin paylasilabilir hale getirildi.
// Istemcinin verdigi text_id: bicim dogrulanir, daha once (silinmis kayitlar
// dahil) kullanilmissa reddedilir ve "kullanildi" defterine yazilir; verilmediyse
// sunucu sayactan uretir (REQ-02: kimlik asla yeniden kullanilmaz).
async function resolveTextId(projectId, given, type, isTest, db = prisma) {
  const clientId = validateClientTextId(given);
  if (!clientId) return nextTextIdShared(db, projectId, type, isTest);
  if (await isTextIdUsed(db, projectId, clientId))
    throw bad('Bu kod zaten kullanılmış (silinmiş kayıtlar dahil).', 409);
  if (!(await registerTextId(db, projectId, clientId)))
    throw bad('Bu kod zaten kullanılmış (silinmiş kayıtlar dahil).', 409);
  return clientId;
}

// --- Cascade: bir projedeki tum gereksinim durumlarini yeniden hesapla ------
//  Issue #15: N+1 dongu yerine cascade.js'teki toplu SQL yolu (1 okuma +
//  <=3 updateMany + 1 toplu audit). Sadece degisen gereksinimler yazilir.
async function cascade(projectId) {
  return recomputeStatusesBulk(prisma, projectId, { actor: currentActor() });
}

// K7: acilista (HTTP kapsami disi, tum seviyeler) her projede test hukumleri
// kosumlardan, gereksinim durumlari hukumlerden yeniden hesaplanir. Eski
// surumde OYLA 'Approved' (Passed) yapilmis ama hic kosulmamis testler burada
// 'Not Run'a, bagli gereksinimleri 'In Review'a doner (AUTO_* audit'li).
// Arsivdeki proje salt okunurdur: atlanir (activeProjects.js; arsivden cikinca ilk yazmada hesaplanir).
export async function recomputeAllVerdicts() {
  const ids = await activeProjectIds(prisma);
  let changed = 0;
  for (const id of ids) changed += await recomputeStatusesBulk(prisma, id);
  if (changed > 0) logger.info('startup.verdict_pass', { changed });
}

// --- Toplu silme yardimcisi -------------------------------------------------
//  Secilen id'leri (proje kapsaminda) tek islemde cop kutusuna tasir (K9
//  soft-delete): baglar kaldirilir, her biri icin anlik goruntulu DELETE
//  audit kaydi yazilir (silinen text_id kara listede kalir).
async function batchDelete(pid, model, ids, entityType, req) {
  assertIdList(ids);
  const allRows = await prisma[model].findMany({ where: { id: { in: ids }, projectId: pid } });
  if (allRows.length === 0) throw bad('Silinecek kayıt bulunamadı.', 404);
  // AUTHZ-01: gereksinim/testte kaydin bileseninde `delete` izni.
  if (entityType !== 'glossary') await assertRowsPermission(req, 'delete', entityType, allRows);
  // Onaylanip kilitlenmis kayitlar toplu silmeden muaf tutulur.
  const rows = allRows.filter((r) => !r.locked);
  const found = new Set(allRows.map((r) => r.id));
  const skipped = [
    ...[...new Set(ids)].filter((id) => !found.has(id)).map((id) => ({ id, reason: 'not_found' })),
    ...allRows.filter((r) => r.locked).map((r) => ({ id: r.id, reason: 'locked' })),
  ];
  if (rows.length === 0) throw bad('Seçilen kayıtlar onaylanmış ve kilitli. Silinemez.', 403);
  const foundIds = rows.map((r) => r.id);
  // K13: gereksinimlerde cocuk politikasi (silinmeyen cocuk -> varsayilan 409).
  if (entityType === 'requirement') {
    const result = await deleteRequirementsTx(
      pid,
      rows,
      childPolicyOf(req),
      req,
      (r) => `Toplu silme: "${labelOf(r)}" (${r.text_id}).`,
    );
    return { deleted: foundIds.length + result.cascaded.length, skipped, ...result };
  }
  // A4: baglar + kayitlar + DELETE audit'leri TEK transaction (createMany).
  await projectTx(pid, async (tx) =>
    softDeleteTx(tx, pid, entityType, rows, {
      reason: await removalReasonTx(tx, req, entityType, foundIds),
      actor: actorOf(req),
      documentGate: {},
      messageOf: (r) => `Toplu silme: "${labelOf(r)}" (${r.text_id}).`,
    }),
  );
  return { deleted: foundIds.length, skipped };
}

// --- Toplu atama yardimcisi (Issue #120) -----------------------------------
//  Listeden coklu secimle secilen kayitlara TEK istekte atama yapar.
//  Kayit basina PUT atilmaz: secimin tamami sabit sayida sorguyla yazilir
//  (bkz. assignees.js setAssigneesBulk / auditAssignmentsBulk).
//
//  Tek tek duzenlemeyle AYNI kapilardan gecer:
//    - proje siniri  : yalnizca bu projenin kayitlari
//    - ABAC (#87)    : clearance seviyesi ustundeki gereksinimler gorunmez,
//                      dolayisiyla toplu atamaya da girmez (sessizce atlanir;
//                      yanitta sayisi doner)
//    - kilit         : onaylanmis (locked) kayitlar ATLANIR, hata degildir —
//                      cagiran "N guncellendi, M atlandi" diye bildirir
//    - uyelik        : atanan kisi projenin uyesi olmali (resolveAssigneeIds)
async function batchAssign(req, pid, entity, body) {
  const model = entity === 'requirement' ? 'requirement' : 'testCase';
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0) throw bad('En az bir id zorunludur.', 400, 'INVALID_FIELD');

  const mode = body?.mode || 'add';
  if (!ASSIGN_MODES.includes(mode)) throw bad(`Geçersiz mod: "${mode}".`, 400, 'INVALID_FIELD');

  // Atanacak kisiler: 'replace' modunda bos liste "tum atamalari kaldir"
  // demektir; 'add'/'remove' icin bos liste anlamsizdir (islem yapilmaz).
  const assigneeIds = (await resolveAssigneeIds(prisma, pid, body)) ?? [];
  if (assigneeIds.length === 0 && mode !== 'replace') {
    throw bad('En az bir kullanıcı seçilmelidir.', 400, 'INVALID_FIELD');
  }

  const allRows = await prisma[model].findMany({ where: { id: { in: ids }, projectId: pid } });
  if (allRows.length === 0) throw bad('Kayıt bulunamadı.', 404);
  await assertRowsPermission(req, 'write', entity, allRows);

  // ABAC: gorulemeyen gereksinim/test sorgu katmaninda elenir.
  const visible = allRows;
  const skippedHidden = ids.length - visible.length;

  const rows = visible.filter((r) => !r.locked);
  const skippedLocked = visible.length - rows.length;
  if (rows.length === 0) {
    throw bad('Seçilen kayıtların tamamı onaylanmış ve kilitli. Atama yapılamaz.', 403);
  }

  // Mevcut atamalar TEK sorguda (N+1 yok), sonra kayit basina yeni liste.
  const currentMap = await getAssigneeIdsMap(
    prisma,
    entity,
    rows.map((r) => r.id),
  );
  const plan = new Map();
  const changes = [];
  for (const row of rows) {
    const before = currentMap.get(row.id) || [];
    const after = applyAssignMode(before, assigneeIds, mode);
    if (sameAssignees(before, after)) continue; // zaten istenen halde
    plan.set(row.id, after);
    changes.push({ row, before, after });
  }

  if (plan.size > 0) {
    await projectTx(pid, async (tx) => {
      await assertItemReviewReasonTx(tx, [...plan.keys()]);
      await setAssigneesBulk(tx, entity, plan);
      // Denetim satırları atamayla aynı işlemde yazılır ve isteğin gerekçesini taşır.
      const reason = scopeReason();
      const log = {
        user: tx.user,
        auditLog: {
          createMany: ({ data }) => tx.auditLog.createMany({ data: data.map((row) => ({ ...row, reason })) }),
        },
      };
      await auditAssignmentsBulk(log, pid, entity, changes, actorOf(req));
    });
  }

  return {
    ok: true,
    updated: plan.size,
    unchanged: rows.length - plan.size,
    skippedLocked,
    skippedHidden,
  };
}

// --- Issue #57: approve izni denetimi ---------------------------------------
//  Clear-suspect islemleri icin: PM her zaman yetkili; normal kullanici ise
//  yalnizca SystemRole'unde o bilesen icin approve izni varsa yetkilidir
//  (vote handler ile ayni kural, tek kaynak: componentKeyOf + SystemRole
//  permissions.approve). Issue #97: Personnel kalkti, kimlik User.
async function assertApprovePermission(req, pid, entityType, entity) {
  // Rol DB'den cozulur (permissions.js); PM de matris uzerinden (ALL_PERMS).
  const role = await resolveRequestRole(prisma, req);
  // Proje siniri: PM her projeye; normal kullanici yalnizca UYE oldugu projeye
  // (Issue #103: uyelik ProjectMember tablosundan canli okunur).
  // 2.3: üye olmayan Yönetici proje erişim denetiminden geçmiştir (req.projectAccess.oversight).
  if (role.key !== 'pm' && !req.projectAccess?.oversight) {
    const membership = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: pid, userId: role.userId } },
      select: { id: true },
    });
    if (!membership) throw bad('Bu projeye erişim yetkiniz yok.', 403);
  }
  if (!permits(role.permissions, 'approve', componentKeyOf(entityType, entity.type)))
    throw bad('Bu bileşen için onaylama yetkiniz yok.', 403);
}

// --- Aktor (kim degistirdi) -------------------------------------------------
//  Issue #97: tek kimlik dunyasi — her zaman User UUID.
function actorOf(req) {
  return req.auth?.userId || 'unknown';
}

// --- Bir kaydin onay durumunu (consensus) yeniden hesapla -------------------
//  Issue #97: Gerekli oy verenler = PM'ler + projeye atanmis, o bilesende
//  approve izni olan kullanicilar (tek kaynak: cascade.js getRequiredVoters).
//  Hepsi oy verdiyse -> Approved (kilitli). Aksi halde -> Pending.
async function requiredVotersFor(pid, entityType, entity) {
  const compKey = componentKeyOf(entityType, entity.type);
  const voters = await getRequiredVoters(prisma, pid, compKey);
  return { requiredVoters: voters, requiredVoterIds: voters.map((v) => v.id) };
}

//  `reopen`: oy geri cekildi — onayli kayit da guncel kurala gore yeniden degerlendirilir.
async function recomputeApprovalTx(tx, pid, entityType, entityId, { reopen = false } = {}) {
  const model = entityType === 'requirement' ? 'requirement' : 'testCase';
  const entity = await tx[model].findUnique({ where: { id: entityId } });
  if (!entity || entity.projectId !== pid) throw bad('Varlık bulunamadı.', 404);
  // 07-belge-onayi: belgedeki maddenin onayi belge turunundur (madde basi hesap dokunmaz).
  const [placedRow] = await tx.$queryRaw`
    SELECT 1 AS x FROM "DocumentNode" WHERE "projectId" = ${pid}
       AND ("requirementId" = ${entityId} OR "testCaseId" = ${entityId}) LIMIT 1`;
  if (placedRow)
    return {
      approvalStatus: entity.approvalStatus,
      locked: entity.locked,
      status: entityType === 'testcase' ? entity.status : undefined,
      ...(entityType === 'testcase' ? { verificationStatus: entity.verificationStatus } : {}),
    };
  const modelScope = await getModel(tx, pid);
  const requiredVoters = await getRequiredVoters(tx, pid, componentKeyOf(entityType, entity.type, modelScope));
  if (!requiredVoters.length) {
    await tx[model].update({
      where: { id: entityId },
      data: { approvalStatus: 'Pending', locked: false },
    });
    return { approvalStatus: 'Pending', locked: false };
  }
  const approvals = await tx.approval.findMany({ where: { projectId: pid, entityType, entityId } });
  // Issue #126: konsensus kurali approvals.js'te TEK yerde tanimli — panel
  // sayaclari, bu hesap ve cascade.js'teki toplu SQL ayni ozeti uygular.
  const current = reopen ? { id: entity.id, approvalStatus: 'Pending' } : entity;
  const chosen = await approverSelectionOf(tx, pid, entityType, current, approvals);
  const summary = summarizeApprovals(requiredVoters, approvals, {
    ...(await consensusOptions(tx, pid, entityType, entity)),
    ...chosen,
  });
  const approved = summary.consensus;
  // Belge listesiyle onaylanan madde onaylayanlarini korur.
  if (approved && needsFreeze(chosen, approvals))
    await freezeApproversTx(tx, pid, entityType, entityId, approvedRequiredIds(summary));
  const data = { approvalStatus: approved ? 'Approved' : 'Pending', locked: approved };
  // K7 (TRC-07/DOM-01): onay YALNIZ test TANIMINI onaylar. Test sonucu
  // (status / verificationStatus) oylardan ASLA turetilmez — yalniz kosum
  // kaydindan (TestRun, bkz. testRuns.js). Bu yuzden burada cascade da yok.
  const row = await tx[model].update({ where: { id: entityId }, data });
  // Adim 10: oy birligi YENI tamamlandiysa yasam dongusunun `consensus` otomatik gecisi
  // (kural yoksa sorgu yok; varsayilan = bugun).
  if (approved && entity.approvalStatus !== 'Approved') {
    // Tur 2 (B2-4): onay tamamlaninca son tarih kaydi kalmaz; sonraki tur eskiyi devralmasin.
    await clearDeadlinesTx(tx, pid, [{ entityType, entityId }]);
    await applyConsensusAutomationsTx(tx, pid, [{ entityType, entityId, before: entity }]);
  }
  return {
    approvalStatus: data.approvalStatus,
    locked: data.locked,
    status: entityType === 'testcase' ? row.status : undefined,
    ...(entityType === 'testcase' ? { verificationStatus: row.verificationStatus } : {}),
  };
}

// ===========================================================================
//  HEALTH
// ===========================================================================
app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, ts: new Date().toISOString() });
  } catch (e) {
    // OPS-08 (Asama 5): veritabani erisilemiyorsa 503 (ic hata metni sizmaz).
    logger.error('health.db_unreachable', { err: { message: e?.message || String(e) } });
    res.status(503).json({ ok: false, error: 'Veritabanına erişilemiyor.' });
  }
});

// ===========================================================================
//  AUTH / USERS
// ===========================================================================
// Kayit varsayilan olarak KAPALIDIR (UI'dan zaten kaldirildi). Acmak icin
// backend'e PM_REGISTRATION_KEY ortam degiskeni tanimlayip istekte ayni
// degeri 'x-registration-key' basligiyla gondermek gerekir.
app.post(
  '/api/auth/register',
  registerLimiter,
  requirePM,
  wrap(async (req, res) => {
    const expected = process.env.PM_REGISTRATION_KEY;
    if (!expected || req.headers['x-registration-key'] !== expected) {
      throw bad('Kayıt devre dışı bırakıldı.', 403, 'REGISTRATION_DISABLED');
    }
    const { username, password, name, role } = req.body || {};
    assertStrings(req.body, ['username', 'name']);
    if (!username || !password || !name)
      throw bad('username, password ve name alanları zorunludur.', 400, 'INVALID_FIELD');
    validatePassword(password, username);
    // Adim 10: yonetici parola politikasi (varsayilanda ek kural yok).
    assertPasswordPolicy(await loadPasswordPolicy(prisma), password);
    const freeRole = cleanFreeRole(role, 'System Engineer');
    const initials = name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    const user = await prisma.user.create({
      data: {
        username: username.trim(),
        passwordHash: await hashPassword(password),
        passwordChangedAt: new Date(),
        name: name.trim(),
        initials,
        role: freeRole,
      },
    });
    res.status(201).json(safeUser(user));
  }),
);

// AUTH-20: yonetici tarafindan acilan yerel kullanici adlari.
const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]{1,63}$/;

// Tekduze kilit yaniti (AUTH-03/04): cift kilidi, imza kilidi ve var olmayan
// kullanici adinin cift kilidi AYNI govdeyi doner.
const LOCKED_BODY = {
  error: 'Çok fazla başarısız deneme yapıldı. Hesap bu kaynaktan geçici olarak kilitlendi. Daha sonra tekrar deneyin.',
  code: 'account_locked',
};
const INVALID_BODY = { error: 'Kullanıcı adı veya parola yanlış.' };
const auditName = (u) => (typeof u === 'string' ? u.split('\u0000').join('').slice(0, 128) : undefined);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sendLocked(res, retryAfterMs) {
  if (retryAfterMs > 0) res.set('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
  return res.status(423).json(LOCKED_BODY);
}

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  const rawName = typeof req.body?.username === 'string' ? req.body.username : '';
  let gate;
  try {
    gate = await loginThrottle.check(rawName, req.ip);
  } catch (e) {
    return fail(res, e);
  }
  if (gate.locked) {
    auditSystem('login.rejected_locked', {
      username: auditName(rawName.trim()),
      scope: 'account_source',
      ip: req.ip,
    }).catch(() => {});
    return sendLocked(res, gate.retryAfterMs);
  }
  // Hesap geneli tavan: sert kilit yerine yavaslatma (dogru parola da bekler).
  (gate.delayMs > 0 ? sleep(gate.delayMs) : Promise.resolve())
    .then(() =>
      passport.authenticate('local', { session: false }, (err, user, info) => {
        if (err) {
          auditSystem('login.provider_error', { code: err.code || 'authentication_error', ip: req.ip }).catch(() => {});
          return res
            .status(err.status || 503)
            .json({ error: 'Kimlik sağlayıcısı ile giriş tamamlanamadı.', code: err.code || 'authentication_error' });
        }
        handleLogin(req, res, user, info, rawName).catch((e) => fail(res, e));
      })(req, res),
    )
    .catch((e) => {
      // Tur 2 (E11): zincirde atilan hata islenmemis Promise reddine donusmez.
      if (!res.headersSent) fail(res, e);
      else logger.error('login.chain_failed', { err: e });
    });
});

// --- Basarili/basarisiz login sonucunu isle (Issue #86, AUTH-03) ------------
//  Passport local stratejisi SADECE dogrulama yapar (bkz. auth.js). Kisitlama
//  sayaclari (loginThrottle), refresh token uretimi ve audit burada yapilir.
async function handleLogin(req, res, user, info, rawName) {
  if (!user) {
    const reason = info?.message;
    const username = auditName(info?.username ?? rawName.trim());
    if (reason === 'locked') {
      // Oturum sahibinin imza hatalariyla kurulan DB kilidi (signature.js).
      await auditSystem('login.rejected_locked', {
        userId: info.user?.id ?? null,
        username,
        scope: 'account',
        ip: req.ip,
      });
      return sendLocked(res, info.user?.lockedUntil ? info.user.lockedUntil.getTime() - Date.now() : 0);
    }
    if (reason === 'inactive') {
      // Yalniz DOGRU parolayla ulasilir (auth.js); sayaclara yazilmaz.
      await auditSystem('login.rejected_inactive', { userId: info.user?.id ?? null, username, ip: req.ip });
      // K10: parolayi bilen kisiye zaten acik bilgi; yanlis parolali pasif hesap ayni 401 govdesinde kalir.
      return res.status(403).json({ error: 'Bu hesap devre dışı bırakılmış.', code: 'ACCOUNT_INACTIVE' });
    }
    // Basarisiz deneme (yanlis sifre veya bilinmeyen kullanici): sayaclar
    // kullanici adi METNI ile tutulur — varlik ele verilmez.
    const userId = info?.user?.id ?? null;
    const metadata = { username, ip: req.ip, ...(userId ? { userId } : {}) };
    const r = await loginThrottle.recordFailure(rawName, req.ip);
    await auditSystem('login.failed', metadata);
    if (r.slowdownStarted) {
      await auditSystem('login.slowdown', { ...metadata, failures: r.accountFailures });
    }
    if (r.pairLocked) {
      await auditSystem('login.locked', {
        ...metadata,
        scope: 'account_source',
        retryAfterSec: Math.ceil(r.retryAfterMs / 1000),
      });
    }
    return res.status(401).json(INVALID_BODY);
  }
  await loginThrottle.recordSuccess(rawName, req.ip);

  // Basarili giris.
  if (info?.migrated) {
    const newHash = await hashPassword(req.body.password);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: newHash } });
    user.passwordHash = newHash;
  }
  if (user.failedAttempts || user.lockedUntil) {
    await prisma.user.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  }
  // Adim 10: parola suresi (politika maxAgeDays > 0; yalniz yerel hesap). Dolmussa
  // zorunlu degistirme bayragi acilir — sonraki tum istekler 403 PASSWORD_CHANGE_REQUIRED.
  const pwAge = passwordAge(await loadPasswordPolicy(prisma), user);
  if (pwAge.expired && !user.mustChangePassword) {
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    user.mustChangePassword = true;
    await auditSystem('password.expired', { userId: user.id, username: user.username, ip: req.ip });
  }
  // Issue #101: token'da ayri `systemRole`/`isPM` tasinmaz; kanonik tek alan
  // `roleKey`'tir. Asama 0: serbest metin role fallback'i YOK (roleKey=null
  // eski kayitlar PM yetkisi almaz; bkz. systemRoles.warnLegacyRoleRecords).
  const session = await sessionView(user);
  // Issue #103: token'da projectId tasimiyoruz — uyelik guard'da DB'den canli
  // dogrulanir. Asama 5: token oturum surumunu (tv) tasir.
  const accessToken = signAccessToken(user);
  const refreshToken = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });
  await auditSystem('login.success', {
    userId: user.id,
    username: user.username,
    provider: user.authProvider,
    ip: req.ip,
  });
  // AUTH-10: giris BASARILIDIR; bayrak acikken istemci parola degistirme
  // ekranina yonlenmelidir (diger tum uclar 403 PASSWORD_CHANGE_REQUIRED).
  setRefreshCookie(req, res, refreshToken);
  res.json({
    accessToken,
    refreshToken,
    mustChangePassword: mustChange(user),
    // Adim 10: yalniz parola suresi tanimliyken (alanlar eklenir; varsayilanda yanit ayni).
    ...(pwAge.expiresAt
      ? { passwordExpired: pwAge.expired, passwordExpiresAt: pwAge.expiresAt, passwordExpiresSoon: pwAge.warn }
      : {}),
    ...session,
  });
}

/** Giris, yenileme, /me ve parola degisiminde ayni govde: { capabilities, user }. */
async function sessionView(user) {
  const [resolved, capabilities, roleRows] = await Promise.all([
    resolveUserRole(prisma, user),
    capabilitiesOf(prisma, user),
    loadRoleRows(prisma, user.id),
  ]);
  const roles = { ...user, roleRows };
  return {
    capabilities,
    user: safeUser(user, {
      permissions: resolved.permissions || {},
      capabilities,
      roleKeys: grantedRoleKeys(roles),
      carriedRoleKeys: heldRoles(roles)
        .filter((r) => r.carried)
        .map((r) => r.roleKey),
    }),
  };
}

// AUTH-11: ayni refresh token'in esz. sekmelerce yarisli kullanimi icin tolerans.
const REFRESH_REUSE_GRACE_MS = 30 * 1000;

// Tur 2 (O9): rotasyon her yenilemede satir ekler. Suresi 1 gunden uzun once dolmus satirlar ve
// suresi dolmus iptal / dondurulmus satirlar arka plan dongusunde parti parti silinir. Hata
// donguyu durdurmaz (log satiri). Doner: silinen satir sayisi.
export async function pruneRefreshTokens(db = prisma, { now = new Date(), batchSize = 1000, maxBatches = 50 } = {}) {
  const graceCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  let deleted = 0;
  for (let i = 0; i < maxBatches; i++) {
    let n;
    try {
      n = await db.$executeRaw`DELETE FROM "RefreshToken" WHERE id IN (
        SELECT id FROM "RefreshToken"
        WHERE "expiresAt" < ${graceCutoff} OR ("revokedAt" IS NOT NULL AND "expiresAt" < ${now})
        LIMIT ${batchSize})`;
    } catch (e) {
      logger.warn('refresh_tokens.prune_failed', { err: e });
      break;
    }
    deleted += n;
    if (n < batchSize) break;
  }
  return deleted;
}

// --- Refresh (rotasyon) + Logout (Issue #86) -------------------------------
//  Refresh token, body'deki opak belirtec uzerinden dogrulanir (Bearer degil);
//  bu yuzden bu uclar requireAuth'un PUBLIC_PATHS listesindedir (bkz. auth.js).
async function withRefreshAccount(token, fn) {
  const where = refreshTokenWhere(token);
  // This lookup only identifies the row to lock. Never authorize from it.
  const hint = await prisma.refreshToken.findFirst({ where, select: { id: true, userId: true } });
  if (!hint) return fn(null, null);
  return prisma.$transaction(async (tx) => {
    const [account] = await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${hint.userId} FOR NO KEY UPDATE`;
    if (!account) return fn(tx, null);
    const stored = await tx.refreshToken.findFirst({
      where: { ...where, id: hint.id, userId: account.id },
      include: { user: true },
    });
    return fn(tx, stored);
  }, PROJECT_TX_OPTIONS);
}

async function revokeAllRefreshSessions(tx, userId, now) {
  await bumpTokenVersion(tx, userId);
  await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
}

const invalidRefresh = () => bad('Yenileme belirteci geçersiz veya süresi dolmuş.', 401, 'REFRESH_TOKEN_INVALID');

async function rotateRefreshTx(tx, stored) {
  const failure = (error, { event = 'refresh.failed', dropCookie = false, code, lockedUntil } = {}) => ({
    error,
    event,
    dropCookie,
    code,
    lockedUntil,
    userId: stored?.userId ?? null,
  });
  const now = new Date();
  // A just-rotated token can belong to a concurrent tab. Keep its replacement cookie intact.
  if (stored?.rotatedAt && now - stored.rotatedAt > REFRESH_REUSE_GRACE_MS) {
    await revokeAllRefreshSessions(tx, stored.userId, now);
    return failure(invalidRefresh(), { event: 'refresh.reuse_detected', dropCookie: true });
  }
  if (!stored || stored.revokedAt || stored.expiresAt <= now)
    return failure(invalidRefresh(), { dropCookie: !stored?.rotatedAt });
  let user = stored.user;
  if (!user?.isActive) return failure(bad('Hesap devre dışı.', 403), { dropCookie: true });
  if (user.lockedUntil > now) return failure(null, { event: 'refresh.rejected_locked', lockedUntil: user.lockedUntil });

  const { config, directory } = await createLdapSettingsService(tx).current();
  if (user.authProvider === 'ldap') {
    if (!config.enabled) throw bad('Kurumsal giriş devre dışı.', 403);
    try {
      const profile = await directory.refresh(user);
      if (!profile || profile.ldapId !== user.ldapId) throw bad('Kurumsal hesap doğrulanamadı.', 403);
      if (stored.expiresAt <= new Date()) return failure(invalidRefresh(), { dropCookie: true });
      // Directory synchronization already accepts a transaction callback. Reuse this transaction.
      user = await syncDirectoryUser({ $transaction: (sync) => sync(tx) }, profile, hashPassword, { create: false });
    } catch (e) {
      if (e.status === 403) {
        await tx.refreshToken.updateMany({
          where: { userId: stored.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return failure(bad('Kurumsal oturum yenilenemedi.', e.status || 503), {
        event: 'refresh.provider_error',
        dropCookie: e.status === 403,
        code: e.code || 'ldap_account_rejected',
      });
    }
  } else if (config.enabled && !config.localUsers.includes(user.username)) {
    throw bad('Yerel hesapla oturum yenileme devre dışı.', 403);
  }

  const rotatedAt = new Date();
  if (stored.expiresAt <= rotatedAt) return failure(invalidRefresh(), { dropCookie: true });
  const consumed = await tx.refreshToken.updateMany({
    where: { id: stored.id, revokedAt: null, expiresAt: { gt: rotatedAt } },
    data: { revokedAt: rotatedAt, rotatedAt },
  });
  if (consumed.count !== 1) return failure(invalidRefresh());
  const passwordExpired =
    passwordAge(await loadPasswordPolicy(tx), user, rotatedAt).expired && !user.mustChangePassword;
  if (passwordExpired) {
    user = await tx.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
  }
  const newRefresh = generateRefreshToken();
  await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashRefreshToken(newRefresh),
      expiresAt: new Date(rotatedAt.getTime() + REFRESH_TOKEN_TTL_MS),
    },
  });
  return { user, newRefresh, passwordExpired };
}

app.post(
  '/api/auth/refresh',
  refreshLimiter,
  wrap(async (req, res) => {
    // T2-D: once govde (eski akis), yoksa HttpOnly cerez (+ X-Requested-With).
    const { token: refreshToken, viaCookie } = refreshTokenFromRequest(req);
    if (!refreshToken) throw bad('refreshToken alanı zorunludur.', 400, 'INVALID_FIELD');
    const result = await withRefreshAccount(refreshToken, rotateRefreshTx);
    if (result.event) {
      await auditSystem(result.event, {
        userId: result.userId,
        ip: req.ip,
        ...(result.code ? { code: result.code } : {}),
        ...(result.lockedUntil ? { scope: 'account' } : {}),
      });
      if (viaCookie && result.dropCookie) clearRefreshCookie(req, res);
      if (result.lockedUntil) return sendLocked(res, result.lockedUntil.getTime() - Date.now());
      throw result.error;
    }
    const { user, newRefresh, passwordExpired } = result;
    if (passwordExpired)
      await auditSystem('password.expired', { userId: user.id, username: user.username, ip: req.ip });
    const session = await sessionView(user);
    const accessToken = signAccessToken(user);
    await auditSystem('refresh.success', { userId: user.id, ip: req.ip });
    setRefreshCookie(req, res, newRefresh);
    res.json({
      accessToken,
      refreshToken: newRefresh,
      mustChangePassword: mustChange(user),
      ...session,
    });
  }),
);

app.post(
  '/api/auth/logout',
  refreshLimiter,
  wrap(async (req, res) => {
    const { token: refreshToken } = refreshTokenFromRequest(req);
    if (!refreshToken) throw bad('refreshToken alanı zorunludur.', 400, 'INVALID_FIELD');
    // T2-D: cikis her durumda cerezi siler (belirtec govdeyle gelmis olsa da).
    clearRefreshCookie(req, res);
    const logout = await withRefreshAccount(refreshToken, async (tx, stored) => {
      if (!stored) return { userId: null, all: false };
      const now = new Date();
      const all = req.body?.allSessions === true && !stored.revokedAt && stored.expiresAt > now;
      if (all) await revokeAllRefreshSessions(tx, stored.userId, now);
      else if (!stored.revokedAt) await tx.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: now } });
      return { userId: stored.userId, all };
    });
    await auditSystem('logout', { userId: logout.userId, ip: req.ip, ...(logout.all ? { allSessions: true } : {}) });
    res.status(204).end();
  }),
);

// --- AUTH-10: kimlik + self-servis parola degistirme --------------------------
//  Ikisi de zorunlu parola degisimi bekleyen oturuma ACIKTIR
//  (auth.js PASSWORD_CHANGE_ALLOWED_PATHS).
app.get(
  '/api/auth/me',
  wrap(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.auth.userId } });
    if (!user || !user.isActive) throw bad('Kullanıcı bulunamadı veya devre dışı.', 401);
    const session = await sessionView(user);
    res.set('Cache-Control', 'no-store').json({ mustChangePassword: mustChange(user), ...session });
  }),
);

// POST { currentPassword, newPassword } -> 200 { accessToken, refreshToken,
// mustChangePassword:false, user }. Kullanicinin TUM refresh token'lari iptal
// edilir ve bu istemciye yeni bir cift verilir (diger oturumlar yenilenemez).
// Hatalar: 400 (politika / CURRENT_PASSWORD_INVALID / PASSWORD_UNCHANGED),
// 403 DIRECTORY_ACCOUNT (LDAP), 409 (esz. degisim), 429 (10 hata/15 dk).
app.post(
  '/api/auth/change-password',
  changePasswordLimiter,
  wrap(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.auth.userId } });
    if (!user || !user.isActive) throw bad('Kullanıcı bulunamadı veya devre dışı.', 401);
    if (user.authProvider !== 'local') {
      throw Object.assign(bad('Kurumsal hesap parolası dizin hizmetinden değiştirilmelidir.', 403), {
        code: 'DIRECTORY_ACCOUNT',
      });
    }
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 1024) {
      throw bad('Mevcut parola zorunludur.', 400, 'INVALID_FIELD');
    }
    validatePassword(newPassword, user.username);
    if (!/\S/u.test(newPassword)) throw bad('Parola yalnızca boşluktan oluşamaz.', 400, 'PASSWORD_POLICY');
    // Admin hesaplari icin mevcut kural (POST /api/admin/password) korunur: >= 12.
    const minLen = isAdminRole(user) ? Math.max(12, PASSWORD_MIN_LENGTH) : PASSWORD_MIN_LENGTH;
    if ([...newPassword].length < minLen)
      throw bad(`Parola en az ${minLen} karakter olmalıdır.`, 400, 'PASSWORD_POLICY');
    // Adim 10: yonetici parola politikasi (uzunluk, karakter siniflari; varsayilanda ek kural yok).
    const pwPolicy = await loadPasswordPolicy(prisma);
    assertPasswordPolicy(pwPolicy, newPassword, { admin: isAdminRole(user) });
    if (!(await verifyPassword(currentPassword, user.passwordHash)).ok) {
      await auditSystem('password.change_failed', { userId: user.id, ip: req.ip });
      throw Object.assign(bad('Mevcut parola yanlış.'), { code: 'CURRENT_PASSWORD_INVALID' });
    }
    if ((await verifyPassword(newPassword, user.passwordHash)).ok) {
      throw Object.assign(bad('Yeni parola mevcut paroladan farklı olmalıdır.'), { code: 'PASSWORD_UNCHANGED' });
    }
    await assertNotReused(prisma, pwPolicy, user, newPassword);
    const passwordHash = await hashPassword(newPassword);
    const refreshToken = generateRefreshToken();
    await prisma.$transaction(async (tx) => {
      // Compare-and-swap: ayni eski parolayla iki esz. degisim kabul edilmez.
      const changed = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, authProvider: 'local', isActive: true },
        data: { passwordHash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null },
      });
      if (changed.count !== 1) throw bad('Hesap değişti. Yeniden giriş yapın.', 409, 'ACCOUNT_CHANGED');
      await recordPasswordChangeTx(tx, pwPolicy, user.id, user.passwordHash);
      await expirePasswordResetsTx(tx, user.id);
      // Asama 5: diger oturumlarin access token'lari da ANINDA gecersiz.
      await bumpTokenVersion(tx, user.id);
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashRefreshToken(refreshToken),
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        },
      });
      await tx.systemAuditLog.create({
        data: {
          userId: user.id,
          action: 'password.changed',
          metadata: { ip: req.ip, forced: mustChange(user) },
        },
      });
    });
    await loginThrottle.clear(user.username);
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    const session = await sessionView(fresh);
    const accessToken = signAccessToken(fresh);
    setRefreshCookie(req, res, refreshToken);
    res.set('Cache-Control', 'no-store').json({
      accessToken,
      refreshToken,
      mustChangePassword: false,
      ...session,
    });
  }),
);

// --- Issue #88: Admin kullanici yonetimi (yalnizca roleKey='admin') --------
//  API yuzeyi /api/admin/* altinda IZOLEDIR (admin konsolu ayrik UI): kullanici
//  yonetimi proje kaynaklarindan tamamen ayriktir. Signup kapali; kullanicilari
//  yalnizca admin olusturur/yonetir. Admin islemleri de SystemAuditLog'a yazilir
//  (sifre/token ASLA loglanmaz).
// Sensitive account/directory operations also check the live account so an old
// admin JWT cannot retain access after deactivation or a role change.
// Faz 0: kullanici herhangi bir projenin SON aktif lideriyse 409.
async function assertNotSoleLeadAnywhere(userId, db = prisma) {
  const sole = await projectsWhereSoleLead(db, userId);
  if (sole.length) {
    throw Object.assign(
      bad(
        `Kullanıcı ${sole.length} projenin son aktif Proje Yürütücüsü (${sole.map((p) => `"${p.name}"`).join(', ')}). ` +
          'Önce bu projelere başka bir Proje Yürütücüsü atayın.',
        409,
      ),
      { code: 'LAST_PROJECT_LEAD', projects: sole },
    );
  }
}

async function activeAdmin(req) {
  const user = await prisma.user.findUnique({ where: { id: req.auth.userId } });
  const role = await prisma.systemRole.findUnique({ where: { key: 'admin' } });
  if (!user?.isActive || user.roleKey !== 'admin' || role?.isActive === false) {
    throw bad('Bu alan yalnızca aktif Admin hesaplarına açıktır.', 403);
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) throw bad('Hesap geçici olarak kilitlendi.', 423);
  return user;
}

app.get(
  '/api/admin/ldap',
  requireAdmin,
  wrap(async (req, res) => {
    await activeAdmin(req);
    res.set('Cache-Control', 'no-store');
    res.json({
      ...(await ldapSettings.view()),
      directoryUsers: await prisma.user.count({ where: { authProvider: 'ldap' } }),
    });
  }),
);

app.put(
  '/api/admin/ldap',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const actor = await activeAdmin(req);
    const result = await ldapSettings.save(req.body, actor);
    res
      .set('Cache-Control', 'no-store')
      .json({ ...result, directoryUsers: await prisma.user.count({ where: { authProvider: 'ldap' } }) });
  }),
);

// AUTH-33: LDAP testi basarisizliginda yanit alt suresi (ms). Varsayilan 3000 (test ortaminda 0);
// LDAP_TEST_FAILURE_FLOOR_MS ile 0-30000 arasi ayarlanir.
function ldapTestFailureFloorMs() {
  const n = Number(process.env.LDAP_TEST_FAILURE_FLOOR_MS ?? (process.env.NODE_ENV === 'test' ? 0 : 3000));
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), 30000) : 3000;
}
// Denetim icin yalniz hedef sunucu adi (kimlik bilgisi/yol yok).
function ldapTestHost(body) {
  try {
    return typeof body?.url === 'string' ? new URL(body.url).host.slice(0, 255) : undefined;
  } catch {
    return undefined;
  }
}

// AUTH-25: kayitli LDAP ayarini sil (ortam yapilandirmasina don). Anahtar
// degistigi icin OKUNAMAYAN kaydin tek API kurtarma yolu. Gerekce zorunlu.
app.delete(
  '/api/admin/ldap',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const actor = await activeAdmin(req);
    const reason = requireReason(req);
    const result = await ldapSettings.reset(actor, reason);
    res.set('Cache-Control', 'no-store').json(result);
  }),
);

app.post(
  '/api/admin/ldap/test',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    await activeAdmin(req);
    const started = Date.now();
    try {
      await ldapSettings.test(req.body);
    } catch (e) {
      // AUTH-33: basarisiz test yaniti sabit bir alt sureye tamamlanir; "kapali
      // port 8 ms / acik-sessiz port 2 sn" farki ic ag port taramasina
      // donusmesin (uc zaten admin + hiz sinirli).
      const floor = ldapTestFailureFloorMs();
      const wait = floor - (Date.now() - started);
      if (wait > 0) await sleep(wait);
      await auditSystem('admin.ldap.test', {
        userId: req.auth.userId,
        ok: false,
        ip: req.ip,
        host: ldapTestHost(req.body),
      });
      throw e;
    }
    await auditSystem('admin.ldap.test', { userId: req.auth.userId, ok: true, ip: req.ip });
    res.set('Cache-Control', 'no-store').json({ ok: true });
  }),
);

// --- Faz 2 (IP-2.3): ic ag SMTP ayarlari (e-posta bildirimi istege bagli) ------
//  Parola GET'te ve denetimde donmez. Test postasi giden kutusunu kullanmaz,
//  dogrudan YAPILANDIRILMIS sunucuya gonderir (baska hicbir hosta degil).
// ===========================================================================
//  Adim 10: PAROLA POLITIKASI (00 §11, 09 SK-8 b; sozlesme 16 §2). Yonetici
//  okur / degistirir (gerekce zorunlu, SystemAuditLog'a eski -> yeni). Kurallar
//  passwordPolicy.js'te TEK yerde; parola belirleyen her yol uygular.
// ===========================================================================
const policyView = (p) => ({
  policy: p,
  isDefault: isDefaultPolicy(p),
  defaults: DEFAULT_PASSWORD_POLICY,
  rules: describePolicy(p),
});
app.use('/api/admin', reportRetentionRouter({ requireAdmin, writeLimit: adminSensitiveLimiter }));

app.get(
  '/api/admin/password-policy',
  requireAdmin,
  wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(policyView(await loadPasswordPolicy(prisma)));
  }),
);

// `projectIds`: hedefin cikarilabilecegi projeler. Kisi satirindan ONCE, kimlik sirasiyla kilitlenir
// (uyelik uclari da once projeyi, sonra kisiyi kilitler). Kilitlenenler `write`in ikinci argumanidir.
function adminSensitiveWrite(req, write, { targetId, mayDropAdmin = false, projectIds = [] } = {}) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-sensitive-write'))`;
    const memberships = projectIds.length
      ? await tx.projectMember.findMany({
          where: { userId: targetId, projectId: { in: projectIds } },
          select: { projectId: true },
          orderBy: { projectId: 'asc' },
        })
      : [];
    const lockedProjects = memberships.map((m) => m.projectId);
    for (const projectId of lockedProjects) await lockProject(tx, projectId);
    if (targetId) {
      // Lock actor, target and active admins in one order without blocking foreign key references.
      await tx.$queryRaw`SELECT id FROM "User"
        WHERE id IN (${req.auth.userId}, ${targetId})
           OR (${mayDropAdmin} AND "roleKey" = 'admin' AND "isActive")
        ORDER BY id FOR NO KEY UPDATE`;
    }
    await assertCurrentAdmin(tx, req.auth, 'ADMIN_REQUIRED');
    return write(tx, lockedProjects);
  }, PROJECT_TX_OPTIONS);
}

app.put(
  '/api/admin/password-policy',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const b = req.body || {};
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (!/[\p{L}\p{N}].*[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(reason))
      throw Object.assign(bad('Gerekçe zorunludur (en az 3 harf veya rakam).'), { code: 'REASON_REQUIRED' });
    const next = await adminSensitiveWrite(req, async (tx) => {
      const before = await loadPasswordPolicy(tx);
      const incoming = b.reset === true ? { ...DEFAULT_PASSWORD_POLICY } : { ...before, ...(b.policy || {}) };
      let policy;
      try {
        policy = normalizePasswordPolicy(incoming, { strict: true });
      } catch (e) {
        throw Object.assign(bad(e.message), { code: e.code || 'INVALID_PASSWORD_POLICY', extra: e.extra });
      }
      await savePasswordPolicy(tx, policy);
      const changes = {};
      for (const k of Object.keys(policy)) if (before[k] !== policy[k]) changes[k] = { from: before[k], to: policy[k] };
      await tx.systemAuditLog.create({
        data: {
          action: 'password_policy.updated',
          userId: req.auth.userId,
          metadata: { changes, reason: reason.slice(0, 500), ip: req.ip },
        },
      });
      return policy;
    });
    res.json(policyView(next));
  }),
);
// Herkes (zorunlu parola degistirme ekrani dahil) kurallari okuyabilir: icerik yok, ipucu.
app.get(
  '/api/auth/password-policy',
  wrap(async (_req, res) => {
    const p = await loadPasswordPolicy(prisma);
    res.set('Cache-Control', 'no-store').json({
      minLength: p.minLength,
      adminMinLength: p.adminMinLength,
      requireUppercase: p.requireUppercase,
      requireLowercase: p.requireLowercase,
      requireDigit: p.requireDigit,
      requireSymbol: p.requireSymbol,
      minClasses: p.minClasses,
      historyCount: p.historyCount,
      maxAgeDays: p.maxAgeDays,
      maxBytes: 72,
      rules: describePolicy(p),
    });
  }),
);

app.get(
  '/api/admin/smtp',
  requireAdmin,
  wrap(async (req, res) => {
    await activeAdmin(req);
    const [view, outbox] = await Promise.all([
      smtpSettings.view(),
      prisma.outboundMail.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    res
      .set('Cache-Control', 'no-store')
      .json({ ...view, outbox: Object.fromEntries(outbox.map((g) => [g.status, g._count._all])) });
  }),
);
app.put(
  '/api/admin/smtp',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const actor = await activeAdmin(req);
    res.set('Cache-Control', 'no-store').json(await smtpSettings.save(req.body, actor));
  }),
);
app.delete(
  '/api/admin/smtp',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const actor = await activeAdmin(req);
    const reason = requireReason(req);
    res.set('Cache-Control', 'no-store').json(await smtpSettings.reset(actor, reason));
  }),
);
app.post(
  '/api/admin/smtp/test',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const actor = await activeAdmin(req);
    const to = req.body?.to || actor.email;
    try {
      await smtpSettings.sendTest(req.body?.settings, to);
    } catch (e) {
      await auditSystem('admin.smtp.test', { userId: actor.id, ok: false, ip: req.ip, code: e.code || null });
      throw e;
    }
    await auditSystem('admin.smtp.test', { userId: actor.id, ok: true, ip: req.ip });
    res.set('Cache-Control', 'no-store').json({ ok: true, to });
  }),
);
app.get(
  '/api/admin/mail-outbox',
  requireAdmin,
  wrap(async (req, res) => {
    await activeAdmin(req);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const rows = await prisma.outboundMail.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        toAddress: true,
        subject: true,
        status: true,
        attempts: true,
        nextAttemptAt: true,
        lastError: true,
        sentAt: true,
        createdAt: true,
      },
    });
    res.set('Cache-Control', 'no-store').json({ data: rows });
  }),
);

app.post(
  '/api/admin/password',
  requireAdmin,
  adminSensitiveLimiter,
  wrap(async (req, res) => {
    const user = await activeAdmin(req);
    if (user.authProvider !== 'local')
      throw bad('Kurumsal hesap parolası dizin hizmetinden değiştirilmelidir.', 403, 'DIRECTORY_ACCOUNT');
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 1024) {
      throw bad('Mevcut parola zorunludur.', 400, 'INVALID_FIELD');
    }
    if (typeof newPassword !== 'string' || [...newPassword].length < 12 || !/\S/u.test(newPassword)) {
      throw bad('Yeni parola en az 12 karakter olmalıdır.', 400, 'INVALID_FIELD');
    }
    // bcrypt siniri: 72 UTF-8 bayt.
    if (Buffer.byteLength(newPassword, 'utf8') > 72)
      throw bad('Parola çok uzun. Daha kısa bir parola yazın.', 400, 'INVALID_FIELD');
    const pwPolicy = await loadPasswordPolicy(prisma);
    assertPasswordPolicy(pwPolicy, newPassword, { admin: true });
    if (!(await verifyPassword(currentPassword, user.passwordHash)).ok) {
      await auditSystem('admin.password.failed', { userId: user.id, ip: req.ip });
      throw bad('Mevcut parola yanlış.', 400, 'CURRENT_PASSWORD_INVALID');
    }
    if ((await verifyPassword(newPassword, user.passwordHash)).ok)
      throw bad('Yeni parola mevcut paroladan farklı olmalıdır.', 400, 'PASSWORD_UNCHANGED');
    await assertNotReused(prisma, pwPolicy, user, newPassword);
    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction(async (tx) => {
      // Compare-and-swap prevents two concurrent changes accepting the same old password.
      const changed = await tx.user.updateMany({
        where: {
          id: user.id,
          passwordHash: user.passwordHash,
          authProvider: 'local',
          roleKey: 'admin',
          isActive: true,
        },
        data: { passwordHash, failedAttempts: 0, lockedUntil: null, mustChangePassword: false },
      });
      if (changed.count !== 1) throw bad('Hesap değişti. Yeniden giriş yapın.', 409, 'ACCOUNT_CHANGED');
      await recordPasswordChangeTx(tx, pwPolicy, user.id, user.passwordHash);
      await expirePasswordResetsTx(tx, user.id);
      // Asama 5: bu dahil tum access token'lar gecersiz (istemci zaten cikis yapar).
      await bumpTokenVersion(tx, user.id);
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.systemAuditLog.create({
        data: { userId: user.id, action: 'admin.password.changed', metadata: { ip: req.ip } },
      });
    });
    // T2-D: tum oturumlar iptal edildi; bu tarayicinin cerezi de silinir.
    clearRefreshCookie(req, res);
    res.set('Cache-Control', 'no-store').status(204).end();
  }),
);

app.get(
  '/api/admin/users',
  requireAdmin,
  wrap(async (_req, res) => {
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' }, include: { roleRows: ROLE_ROWS } });
    const failures = await loginThrottle.accountFailuresMany(users.map((u) => u.username));
    // Yalniz SAYI doner; admin proje adlarini bu uctan gormez.
    const memberships = await prisma.projectMember.groupBy({ by: ['userId'], _count: { _all: true } });
    const projectCount = new Map(memberships.map((m) => [m.userId, m._count._all]));
    res.json(
      users.map((u) => ({
        ...adminUser(u, failures.get(u.username) || 0),
        projectCount: projectCount.get(u.id) || 0,
      })),
    );
  }),
);

app.post(
  '/api/admin/users',
  requireAdmin,
  wrap(async (req, res) => {
    const b = req.body || {};
    assertStrings(b, ['username', 'name']);
    const username = String(b.username || '').trim();
    const password = b.password;
    const name = String(b.name || '').trim();
    if (!username || !password || !name)
      throw bad('username, password ve name alanları zorunludur.', 400, 'INVALID_FIELD');
    // AUTH-20 (Asama 5): kullanici adi ASCII harf/rakam . _ @ - (2-64), ad <= 200;
    // buyuk/kucuk harf farki ayri hesap acmaz (homoglif / sifir genislik reddi).
    if (!USERNAME_RE.test(username))
      throw bad(
        'Kullanıcı adı 2-64 karakter olmalıdır. Harf (A-Z), rakam, nokta, alt çizgi, @ ve tire kullanılabilir.',
        400,
        'INVALID_FIELD',
      );
    if (name.length > 200) throw bad('Ad en fazla 200 karakter olabilir.');
    if (b.grantRoleKeys !== undefined || b.removeMemberships !== undefined)
      throw bad('Yeni hesapta yalnızca roleKeys alanı kullanılır.', 400, 'INVALID_FIELD');
    // Eski sozlesmede bos roleKey rolsuz hesaptir.
    const roleInput = roleInputOf(b.roleKey || b.roleKeys !== undefined ? b : {});
    const wantsAdmin = b.roleKey === 'admin' || Boolean(roleInput?.roleKeys?.includes('admin'));
    const user = await adminSensitiveWrite(req, async (tx) => {
      const clash = await tx.user.findFirst({
        where: { username: { equals: username, mode: 'insensitive' } },
        select: { id: true },
      });
      if (clash)
        throw bad(
          'Bu kullanıcı adı büyük ve küçük harf farkı gözetilmeksizin zaten kullanılıyor.',
          409,
          'UNIQUE_VIOLATION',
        );
      validatePassword(password, username);
      assertPasswordPolicy(await loadPasswordPolicy(tx), password, { admin: wantsAdmin });
      // Issue #101: roleKey verilmisse SystemRole'den cozumle; display `role`
      // adini sistem rolunden turet (PM tespiti ve izin eslemesi tutarli kalsin).
      // Asama 0: serbest metin role PM/Admin adi tasiyamaz (yetki yalniz roleKey).
      const freeRole = cleanFreeRole(b.role, 'System Engineer');
      const plan = await planUserRoles(tx, { roleKey: null, roleRows: [] }, roleInput);
      // Older clients can still post clearanceLevel. It has no effect on a user account.
      if (b.email != null && b.email !== '' && !isValidAddress(String(b.email)))
        throw Object.assign(bad('E-posta adresi geçersiz.'), { code: 'INVALID_EMAIL' });
      // Issue #103: admin artik proje ATAMAZ — uyelik yalnizca PM'in
      // /projects/:pid/members uclarindan yonetilir (tek dogruluk kaynagi).
      const initials = name
        .trim()
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();
      const created = await tx.user.create({
        data: {
          username,
          passwordHash: await hashPassword(password),
          passwordChangedAt: new Date(),
          name,
          initials,
          role: plan?.roleName ?? freeRole,
          roleKey: plan?.roleKey ?? null,
          email: b.email ? String(b.email).trim() : null,
          // AUTH-10: admin'in belirledigi ilk parola ilk giriste degistirilmeli.
          mustChangePassword: true,
        },
      });
      if (plan) await writeUserRoles(tx, created, plan, { actorId: req.auth.userId });
      await tx.systemAuditLog.create({
        data: {
          action: 'admin.user.create',
          userId: req.auth.userId,
          metadata: {
            targetUserId: created.id,
            targetUsername: created.username,
            roleKey: created.roleKey,
            role: created.role,
            ...(plan ? { changes: { roles: { from: [], to: plan.to } } } : {}),
            ip: req.ip,
          },
        },
      });
      return created;
    });
    res.status(201).json(await adminUserView(user));
  }),
);

app.patch(
  '/api/admin/users/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const b = req.body || {};
    const targetId = req.params.id;
    const mayDropAdmin =
      (b.roleKey !== undefined && b.roleKey !== 'admin') ||
      (b.roleKeys !== undefined && !(Array.isArray(b.roleKeys) && b.roleKeys.includes('admin'))) ||
      b.isActive === false;
    const update = () =>
      adminSensitiveWrite(
        req,
        async (tx, lockedProjects) => {
          const existing = await tx.user.findUnique({ where: { id: targetId }, include: { roleRows: ROLE_ROWS } });
          if (!existing) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
          if (
            existing.authProvider === 'ldap' &&
            ['password', 'role', 'authProvider', 'ldapId', 'ldapDn'].some((k) => b[k] !== undefined)
          ) {
            throw bad(
              'Kurumsal hesabın parolası dizin hizmetinden yönetilir. Rol ataması için roleKey kullanın.',
              400,
              'DIRECTORY_FIELDS_MANAGED',
            );
          }
          const data = {};
          if (b.role != null) data.role = cleanFreeRole(b.role, existing.role);
          const roleInput = roleInputOf(b);
          if (roleInput?.legacy && roleInput.roleKey === null && existing.authProvider === 'ldap')
            throw bad('Kurumsal hesap için etkin bir rol seçin.', 400, 'ROLE_REQUIRED');
          // null: rol alani yok ya da kume ayni (rol adimlarinin hicbiri calismaz).
          const plan = await planUserRoles(tx, existing, roleInput);
          if (plan) {
            // Issue #101: `role` birincil rolun adidir.
            if (plan.mirrorChanged) data.roleKey = plan.roleKey;
            if (plan.roleName) data.role = plan.roleName;
          }
          if (b.systemRole !== undefined) {
            throw bad('systemRole alanı kaldırıldı. Rol ataması için roleKey kullanın.', 400, 'INVALID_FIELD');
          }
          if (b.isActive !== undefined) {
            // Asama 0: yalniz gercek boolean ("false"/0 gibi degerler 400).
            if (typeof b.isActive !== 'boolean')
              throw bad('isActive değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
            // Admin kendi hesabini devre disi birakamaz (kilitlenme korumasi).
            if (req.params.id === req.auth.userId && b.isActive === false) {
              throw bad('Kendi hesabınızı devre dışı bırakamazsınız.', 400, 'SELF_DEACTIVATION_DENIED');
            }
            data.isActive = b.isActive;
          }
          // Issue #103: PATCH'te projectId kabul edilmez (404 yerine sessiz yoksayma
          // yerine acik hata; client'in eski aliskanligini kirariz).
          if (b.projectId !== undefined) {
            throw bad(
              'Proje ataması yönetim konsolundan yapılamaz. Proje Yürütücüsünün üyelik uçlarını kullanın.',
              400,
              'INVALID_FIELD',
            );
          }
          // Faz 2 (IP-2.3): bildirim e-postasi (bos/null kaldirir).
          if (b.email !== undefined) {
            if (b.email !== null && b.email !== '' && !isValidAddress(String(b.email)))
              throw Object.assign(bad('E-posta adresi geçersiz.'), { code: 'INVALID_EMAIL' });
            data.email = b.email ? String(b.email).trim() : null;
          }
          if (b.mustChangePassword !== undefined) {
            if (typeof b.mustChangePassword !== 'boolean')
              throw bad('mustChangePassword değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
            if (existing.authProvider !== 'local')
              throw bad('Kurumsal hesabın parolası dizin hizmetinden yönetilir.', 400, 'DIRECTORY_ACCOUNT');
            data.mustChangePassword = b.mustChangePassword;
          }
          let resetPolicy = null;
          if (b.resetRequestId !== undefined && b.password == null)
            throw bad('İsteği kapatmak için geçici parola yazın.', 400, 'INVALID_FIELD');
          if (b.password != null) {
            if (existing.id === req.auth.userId)
              throw bad(
                'Parolanızı Hesabım bölümünden mevcut parolanızı doğrulayarak değiştirin.',
                400,
                'SELF_PASSWORD_VERIFICATION_REQUIRED',
              );
            validatePassword(b.password, existing.username);
            // Adim 10: politika (uzunluk, siniflar) ve gecmis; sifirlama yine ilk giriste degistirme ister.
            resetPolicy = await loadPasswordPolicy(tx);
            const admin = [existing.roleKey, plan?.roleKey].includes('admin');
            assertPasswordPolicy(resetPolicy, b.password, { admin });
            await assertNotReused(tx, resetPolicy, existing, b.password);
            data.passwordHash = await hashPassword(b.password);
            // AUTH-10: admin sifirlamasi -> hedef kullanici ilk giriste degistirmeli.
            data.mustChangePassword = true;
          }
          if (Object.keys(data).length === 0 && !roleInput) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
          // Kilitlenme korumasi: Admin kendi Admin rolunu kaldiramaz; son aktif Admin'in rolu
          // kaldirilamaz / pasiflestirilemez (kontrol transaction icinde, kilit altinda tekrarlanir).
          const dropsAdmin =
            existing.roleKey === 'admin' &&
            existing.isActive !== false &&
            ((data.roleKey !== undefined && data.roleKey !== 'admin') || data.isActive === false);
          if (dropsAdmin && existing.id === req.auth.userId && data.roleKey !== undefined && data.roleKey !== 'admin')
            throw bad('Kendi Admin rolünüzü kaldıramazsınız.', 400, 'SELF_DEMOTION_DENIED');
          if (dropsAdmin) {
            const others = await tx.user.count({
              where: { id: { not: existing.id }, roleKey: 'admin', isActive: true },
            });
            if (!others)
              throw bad('Son aktif Admin hesabının rolü kaldırılamaz veya devre dışı bırakılamaz.', 409, 'LAST_ADMIN');
          }
          // Faz 0: kullaniciyi pasiflestirmek ya da admin yapmak (admin projeye
          // erisemez) onu SON aktif proje lideri oldugu projelerde lidersiz birakir
          // -> 409 LAST_PROJECT_LEAD (once POST /api/admin/projects/:id/lead).
          if (
            (data.isActive === false && existing.isActive !== false) ||
            (data.roleKey === 'admin' && existing.roleKey !== 'admin')
          ) {
            await assertNotSoleLeadAnywhere(existing.id, tx);
          }
          const removedMemberships = plan
            ? await writeUserRoles(tx, existing, plan, { removeMemberships: lockedProjects, actorId: req.auth.userId })
            : [];
          // Parola sifirlama / pasiflestirme / rol degisimi: eski
          // oturumlar yenilenemesin — kullanicinin TUM refresh token'lari iptal ve
          // (Asama 5) oturum surumu artar -> verilmis access token'lar ANINDA 401.
          const revokeSessions =
            Boolean(data.passwordHash) ||
            data.isActive === false ||
            Boolean(plan?.changed) ||
            (data.roleKey !== undefined && data.roleKey !== existing.roleKey) ||
            (data.role !== undefined && data.role !== existing.role);
          const updated = await tx.user.update({
            where: { id: targetId },
            data: revokeSessions ? { ...data, tokenVersion: { increment: 1 } } : data,
            include: { roleRows: ROLE_ROWS },
          });
          if (data.passwordHash) {
            await recordPasswordChangeTx(tx, resetPolicy, updated.id, existing.passwordHash);
            // Parolayı verme ve isteği kapatma tek işlemdir. İstek kapanmışsa parola da verilmez.
            if (b.resetRequestId !== undefined)
              await resolveResetRequestTx(tx, {
                id: b.resetRequestId,
                user: updated,
                adminId: req.auth.userId,
                note: b.resetNote,
                ip: req.ip,
              });
            await expirePasswordResetsTx(tx, updated.id);
          }
          if (revokeSessions) {
            await tx.refreshToken.updateMany({
              where: { userId: updated.id, revokedAt: null },
              data: { revokedAt: new Date() },
            });
          }
          // AUTH-29: yalniz gercekten degisen alanlar, eski -> yeni degerle (parola ozeti ASLA; degistiyse
          // `fields` icinde yalniz 'password' adi gecer).
          const changed = Object.keys(data).filter((k) => k !== 'passwordHash' && data[k] !== existing[k]);
          const changes = Object.fromEntries(changed.map((k) => [k, { from: existing[k], to: data[k] }]));
          if (plan?.changed) {
            changed.push('roles');
            changes.roles = { from: plan.from, to: plan.to };
          }
          await tx.systemAuditLog.create({
            data: {
              action: 'admin.user.update',
              userId: req.auth.userId,
              metadata: {
                targetUserId: updated.id,
                targetUsername: updated.username,
                fields: data.passwordHash ? [...changed, 'password'] : changed,
                changes,
                ...(plan?.granted.length ? { grantedRoles: plan.granted } : {}),
                ...(removedMemberships.length ? { removedMemberships } : {}),
                sessionsRevoked: revokeSessions,
                ip: req.ip,
              },
            },
          });
          if (removedMemberships.length) await finalizeProjectTx(tx);
          return {
            user: updated,
            poolChanged: data.isActive !== undefined || Boolean(plan),
            removedFrom: removedMemberships.map((m) => m.projectId),
          };
        },
        {
          targetId,
          mayDropAdmin,
          projectIds: [b.removeMemberships ?? []].flat().filter((id) => typeof id === 'string'),
        },
      );
    // Uyelik satirlari kendi seviyesinde gorulur (kullanici silme ile ayni).
    const { user, poolChanged, removedFrom } = await withAccessScope(undefined, update);
    if (poolChanged) {
      const projectIds = [...new Set([...(await projectsOfUser(prisma, user.id)), ...removedFrom])];
      await reconcileApprovalPoolAll(prisma, projectIds, {
        actor: req.auth.userId,
        why: 'Kullanıcının durumu veya rolü değişti.',
      });
    }
    res.json(await adminUserView(user));
  }),
);

app.post(
  '/api/admin/users/:id/unlock',
  requireAdmin,
  wrap(async (req, res) => {
    const targetId = req.params.id;
    const user = await adminSensitiveWrite(
      req,
      async (tx) => {
        const existing = await tx.user.findUnique({ where: { id: targetId }, select: { username: true } });
        if (!existing) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
        const updated = await tx.user.update({
          where: { id: targetId },
          data: { failedAttempts: 0, lockedUntil: null },
          include: { roleRows: ROLE_ROWS },
        });
        // AUTH-03: (hesap + kaynak) cift kilitleri ve hesap geneli yavaslatma da temizlenir.
        await createDbLoginThrottle(tx).clear(existing.username);
        await tx.systemAuditLog.create({
          data: { action: 'admin.user.unlock', userId: req.auth.userId, metadata: { targetUserId: updated.id } },
        });
        return updated;
      },
      { targetId },
    );
    res.json(adminUser(user, 0));
  }),
);

// Hesap silinmeden ya da kapatılmadan önce gösterilen liste. Yöneticinin derecesini aşan doküman
// yalnız sayıya girer.
const OWNED_LIST = 10;
app.get(
  '/api/admin/users/:id/owned-documents',
  requireAdmin,
  wrap(async (req, res) => {
    const where = { ownerId: req.params.id, status: { not: 'obsolete' } };
    const [total, documents] = await Promise.all([
      withAccessScope(undefined, () => prisma.document.count({ where })),
      prisma.document.findMany({
        where,
        select: { code: true, project: { select: { name: true } } },
        orderBy: [{ projectId: 'asc' }, { code: 'asc' }],
        take: OWNED_LIST,
      }),
    ]);
    res
      .set('Cache-Control', 'no-store')
      .json({ total, documents: documents.map((d) => ({ code: d.code, project: d.project.name })) });
  }),
);

// --- Kullanici silme (Issue: admin paneli feedback) ------------------------
//  Guvenlik kuralari:
//    - Admin KENDI hesabini silemez (kilitlenme korumasi).
//    - ADMIN (roleKey='admin') baska bir hesap silinemez (son admin kalmasin).
//  User silinince refreshToken'lari Cascade ile temizlenir; proje verisine
//  dokunulmaz (User yalnizca kimlik/giris kaydidir).
app.delete(
  '/api/admin/users/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const targetId = req.params.id;
    // Project membership removals are visible at the membership's label.
    const { projectIds } = await withAccessScope(undefined, () =>
      adminSensitiveWrite(
        req,
        async (tx) => {
          const target = await tx.user.findUnique({
            where: { id: targetId },
            include: { memberships: { select: { projectId: true } } },
          });
          if (!target) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
          if (target.id === req.auth.userId) throw bad('Kendi hesabınızı silemezsiniz.', 400, 'SELF_DELETION_DENIED');
          if (isAdminRole(target)) throw bad('Admin hesabı silinemez.', 400, 'ADMIN_DELETION_DENIED');
          await assertNotSoleLeadAnywhere(target.id, tx);
          const projectIds = (target.memberships || []).map((m) => m.projectId);
          await tx.refreshToken.updateMany({
            where: { userId: target.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          // AUTH-19: mezar tasi (ad/kullanici adi) ve her projede MEMBER_REMOVE izi
          // kullanici silme ile AYNI transaction'da: denetim satirlarindaki aktor
          // UUID'si sahipsiz kalmaz, uyeligin neden bittigi proje izinde gorunur.
          await tx.userTombstone.upsert({
            where: { id: target.id },
            create: {
              id: target.id,
              username: target.username,
              name: target.name,
              roleKey: target.roleKey ?? null,
              deletedBy: req.auth.userId,
            },
            update: { username: target.username, name: target.name, roleKey: target.roleKey ?? null },
          });
          for (const projectId of projectIds) {
            await tx.auditLog.create({
              data: {
                projectId,
                action: 'MEMBER_REMOVE',
                entityType: 'member',
                entityId: target.id,
                actor: req.auth.userId,
                clearanceLevel: 1,
                message: `Üye çıkarıldı (kullanıcı hesabı silindi): "${target.name}" (${target.username}).`,
              },
            });
          }
          await tx.user.delete({ where: { id: target.id } });
          await tx.systemAuditLog.create({
            data: {
              action: 'admin.user.delete',
              userId: req.auth.userId,
              metadata: { targetUserId: target.id, targetUsername: target.username },
            },
          });
          return { projectIds };
        },
        { targetId },
      ),
    );
    // Issue #114/#115: atamalar USER'a baglidir. Silinen kisi bir kaydin ILK
    // sorumlusuysa legacy `assigneeId` kolonu SetNull ile bosalir; siradaki
    // sorumlu otomatik yerine gecsin diye kolon yeniden senkronlanir.
    for (const projectId of projectIds) await resyncLegacyAssignee(prisma, projectId);
    await reconcileApprovalPoolAll(prisma, projectIds, { actor: req.auth.userId, why: 'Kullanıcı silindi.' });
    res.status(204).end();
  }),
);

// ============================================================================
//  AYRINTILI BILGI (permission debug/rapor icin) — Issue #101.
//  resolveUserRole tek kanonik cozucuyle cozulmus rol + izin dondurur.
//  Backend izin zorlamasi `requirePM`/`projectAccessGuard` uzerinden calisir;
//  bu endpoint SADECE admin konsol raporlamsi icindir.
app.get(
  '/api/admin/resolve-role',
  requireAdmin,
  wrap(async (req, res) => {
    const { username, userId } = req.query || {};
    const user = username
      ? await prisma.user.findUnique({ where: { username: String(username) } })
      : userId
        ? await prisma.user.findUnique({ where: { id: String(userId) } })
        : null;
    if (!user) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
    const resolved = await resolveUserRole(prisma, user);
    res.json({
      username: user.username,
      storedRole: user.role,
      storedRoleKey: user.roleKey || null,
      resolved,
      isPM: grantedRoleKeys({ ...user, roleRows: await loadRoleRows(prisma, user.id) }).includes(PROJECT_LEAD_ROLE),
    });
  }),
);

// ===========================================================================
//  SYSTEM ROLES (Issue #101) — sabit cekirdek roller + izin yonetimi.
//  Yalnizca ADMIN. isSystem roller silinemez (pasiflestirilebilir); ozel
//  roller (isSystem=false) silinebilir. permissions: 12 kademeli izin JSON'u.
// ===========================================================================
function cleanRoleDescription(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw bad('description alanı metin olmalıdır.');
  const t = v.trim();
  if (t.length > 500) throw bad('Rol açıklaması en fazla 500 karakter olabilir.');
  return t;
}

const systemRoleView = (r, usage) => ({
  id: r.id,
  key: r.key,
  name: r.name,
  description: r.description || '',
  permissions: r.permissions || {},
  isSystem: r.isSystem,
  isActive: r.isActive,
  createdAt: r.createdAt,
  group: roleGroupOf(r),
  legacy: isLegacyRole(r),
  isDefaultDescription: isDefaultRoleDescription(r),
  personCount: usage.of(r.key).people,
  projectCount: usage.of(r.key).projects,
});

app.get(
  '/api/admin/system-roles',
  requireAdmin,
  wrap(async (_req, res) => {
    const [rows, usage] = await Promise.all([prisma.systemRole.findMany(), roleUsage(prisma)]);
    res.json(sortRoles(rows).map((r) => systemRoleView(r, usage)));
  }),
);

app.post(
  '/api/admin/system-roles',
  requireAdmin,
  wrap(async (req, res) => {
    const b = req.body || {};
    const key = String(b.key || '')
      .trim()
      .toLowerCase();
    const name = String(b.name || '').trim();
    if (!/^[a-z0-9_-]{2,32}$/.test(key))
      throw bad(
        'Rol anahtarı 2 ile 32 karakter arasında olmalı ve yalnızca a-z, 0-9, alt çizgi veya tire içermelidir.',
        400,
        'INVALID_FIELD',
      );
    if (!name) throw bad('Rol adı zorunludur.', 400, 'INVALID_FIELD');
    const exists = await prisma.systemRole.findUnique({ where: { key } });
    if (exists) throw bad('Bu rol anahtarı zaten kullanılıyor.', 409, 'UNIQUE_VIOLATION');
    if (name.length > 100) throw bad('Rol adı en fazla 100 karakter olabilir.', 400, 'INVALID_FIELD');
    const permissions = b.permissions == null ? {} : normalizePermissions(b.permissions);
    const description = cleanRoleDescription(b.description);
    const role = await prisma.systemRole.create({
      data: { key, name, description: description ?? '', permissions, isSystem: false, isActive: true },
    });
    await auditSystem('admin.system_role.create', { userId: req.auth.userId, roleKey: key, roleName: name });
    res.status(201).json(systemRoleView(role, await roleUsage(prisma)));
  }),
);

app.patch(
  '/api/admin/system-roles/:key',
  requireAdmin,
  wrap(async (req, res) => {
    const b = req.body || {};
    const role = await prisma.systemRole.findUnique({ where: { key: req.params.key } });
    if (!role) throw bad('Rol bulunamadı.', 404, 'NOT_FOUND');
    const data = {};
    if (b.name != null) {
      data.name = String(b.name).trim();
      if (!data.name) throw bad('Rol adı boş olamaz.', 400, 'INVALID_FIELD');
      if (data.name.length > 100) throw bad('Rol adı en fazla 100 karakter olabilir.', 400, 'INVALID_FIELD');
    }
    if (b.permissions != null) {
      // AUTH-27: yalniz bilinen anahtar/bilesen ve boolean `enabled`.
      data.permissions = normalizePermissions(b.permissions);
      // Faz 0: create_project (sistem yetenegi) izin matrisini bilmeyen eski
      // bir istemcinin gonderdigi govdede yoksa MEVCUT deger korunur (aksi
      // halde rol duzenlemek PM'in proje acma yetkisini sessizce silerdi).
      const prev = role.permissions && typeof role.permissions === 'object' ? role.permissions : {};
      if (data.permissions.create_project === undefined && prev.create_project !== undefined) {
        data.permissions.create_project = prev.create_project;
      }
      if (role.key === 'admin' && data.permissions.create_project?.enabled) {
        throw bad(
          'Admin rolü proje açamaz. Bu rol yalnızca yönetim konsolunu kullanabilir.',
          400,
          'ADMIN_CREATE_PROJECT_FORBIDDEN',
        );
      }
    }
    if (b.description !== undefined) data.description = cleanRoleDescription(b.description) ?? '';
    if (b.isActive != null) {
      // AUTH-27: yalniz gercek boolean (0/"false" gibi degerler PM korumasini
      // atlatamaz).
      if (typeof b.isActive !== 'boolean')
        throw bad('isActive değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
      data.isActive = b.isActive;
      // Son aktif PM rolunu pasiflestirmeyi engelle (PM tespiti bozulmasin).
      if ((role.key === 'pm' || role.key === 'admin') && b.isActive === false) {
        throw bad(
          'PM ve Admin rolleri pasifleştirilemez. PM tespiti ve yönetici kurtarma yolu bu rollere bağlıdır.',
          400,
          'SYSTEM_ROLE_DEACTIVATION_DENIED',
        );
      }
    }
    if (Object.keys(data).length === 0) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
    const { updated, closed } = await adminSensitiveWrite(req, async (tx) => {
      const current = await tx.systemRole.findUnique({ where: { key: role.key } });
      if (!current) throw bad('Rol bulunamadı.', 404, 'NOT_FOUND');
      let closed = null;
      if (data.isActive === false && current.isActive) {
        const { activePeople: people, projects } = (await roleUsage(tx)).of(role.key);
        if ((people || projects) && b.confirmInUse !== true)
          throw Object.assign(bad('Bu rol kullanılıyor. Kapatmak için onay gerekir.', 409, 'ROLE_CLOSE_CONFIRM'), {
            extra: { people, projects },
          });
        closed = { people, projects };
        // Asama 5: rolu herhangi bir yoldan tasiyanlarin verilmis token'lari aninda gecersizlesir (izinler
        // zaten her istekte DB'den). Once kisiler, sonra rol satiri: uyelik uclariyla ayni kilit sirasi.
        await revokeRoleHolders(tx, role.key);
      }
      return { updated: await tx.systemRole.update({ where: { key: role.key }, data }), closed };
    });
    if (data.permissions !== undefined || data.isActive !== undefined) {
      await reconcileApprovalPoolAll(prisma, await projectsOfRole(prisma, role.key), {
        actor: req.auth.userId,
        why: 'Rol izni değişti.',
      });
    }
    await auditSystem('admin.system_role.update', {
      userId: req.auth.userId,
      roleKey: role.key,
      fields: Object.keys(data),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      ...(closed || {}),
    });
    res.json(systemRoleView(updated, await roleUsage(prisma)));
  }),
);

app.delete(
  '/api/admin/system-roles/:key',
  requireAdmin,
  wrap(async (req, res) => {
    const role = await adminSensitiveWrite(req, async (tx) => {
      const [role] =
        await tx.$queryRaw`SELECT key, "isSystem" FROM "SystemRole" WHERE key = ${req.params.key} FOR UPDATE`;
      if (!role) throw bad('Rol bulunamadı.', 404, 'NOT_FOUND');
      if (role.isSystem)
        throw bad('Hazır roller silinemez. Yalnızca devre dışı bırakılabilir.', 400, 'SYSTEM_ROLE_DELETION_DENIED');
      // Rolu tasiyan kisi ya da bu rolle proje uyeligi varsa silinmez.
      const { people, members } = (await roleUsage(tx)).of(role.key);
      if (people > 0)
        throw bad(
          `Bu rol ${people} kullanıcı tarafından kullanılıyor. Önce bu kullanıcıların rolünü değiştirin.`,
          400,
          'ROLE_IN_USE',
        );
      if (members > 0)
        throw bad(
          `Bu rol ${members} proje üyeliğinde kullanılıyor. Önce üyelik rollerini değiştirin.`,
          400,
          'ROLE_IN_USE',
        );
      await tx.systemRole.delete({ where: { key: role.key } });
      return role;
    });
    await auditSystem('admin.system_role.delete', { userId: req.auth.userId, roleKey: role.key });
    res.status(204).end();
  }),
);

// --- Issue #88: auth/admin denetim kayitlari (yalnizca ADMIN) ---------------
//  Sifre/token ASLA loglanmaz; metadata yalnizca username/ip gibi guvenli alanlar.
app.get(
  '/api/admin/audit-logs',
  requireAdmin,
  wrap(async (req, res) => {
    const limit = clampIntParam(req.query.limit, 100, 1, 500);
    const where = {};
    if (req.query.action) where.action = String(req.query.action);
    if (req.query.userId) where.userId = String(req.query.userId);
    // AUTH-29 (Asama 5): tarih araligi + keyset sayfalama (?before=<imlec>).
    // Yanit dizi olarak kalir (geri uyum); sonraki sayfa imleci basliktadir:
    // X-Next-Cursor (yoksa son sayfa).
    const range = {};
    for (const [k, op] of [
      ['from', 'gte'],
      ['to', 'lt'],
    ]) {
      if (req.query[k] === undefined || req.query[k] === '') continue;
      const d = new Date(String(req.query[k]));
      if (Number.isNaN(d.getTime())) throw bad(`"${k}" geçerli bir ISO tarihi olmalıdır.`, 400, 'INVALID_FIELD');
      range[op] = d;
    }
    if (Object.keys(range).length) where.createdAt = range;
    if (req.query.before) {
      let cursor;
      try {
        cursor = JSON.parse(Buffer.from(String(req.query.before), 'base64url').toString('utf8'));
      } catch {
        cursor = null;
      }
      if (!Array.isArray(cursor) || cursor.length !== 2 || Number.isNaN(new Date(cursor[0]).getTime()))
        throw bad('Geçersiz imleç.', 400, 'INVALID_PAGINATION');
      const at = new Date(cursor[0]);
      where.OR = [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: String(cursor[1]) } }];
    }
    const rows = await prisma.systemAuditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    if (rows.length > limit) {
      rows.length = limit;
      const last = rows[rows.length - 1];
      res.set(
        'X-Next-Cursor',
        Buffer.from(JSON.stringify([last.createdAt.toISOString(), last.id])).toString('base64url'),
      );
    }
    res.json(
      rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        action: r.action,
        metadata: visibleAccountAudit(r.action, r.metadata),
        createdAt: r.createdAt,
      })),
    );
  }),
);

// Issue #97: passcode/personel girisi KALDIRILDI — tek giris yolu
// /api/auth/login (kullanici adi + sifre). Personnel/Role modelleri de kalkti.

function mustChange(u) {
  return u?.authProvider === 'local' && u?.mustChangePassword === true;
}

const safeUser = (u, extras = {}) => ({
  id: u.id,
  username: u.username,
  name: u.name,
  initials: u.initials,
  role: u.role,
  // Issue #101: sistem rol anahtari — frontend izin eslemesi bunu kullanir.
  roleKey: u.roleKey || null,
  // Tek rol modeli: yoneticinin verdigi roller (birincil once). Yalniz projeden tasinan rol girmez.
  ...(extras.roleKeys ? { roleKeys: extras.roleKeys } : {}),
  // Hesabim sayfasinda gosterilir, yetki vermez.
  ...(extras.carriedRoleKeys?.length ? { carriedRoleKeys: extras.carriedRoleKeys } : {}),
  // Issue #101: izin matrisi SystemRole'den cozulur ve oturuma eklenir.
  // Faz 0: bu SISTEM rolunun izinleridir (geri uyum). Proje icindeki etkin
  // izinler GET /api/projects/:pid/access'ten okunmalidir.
  permissions: extras.permissions ?? null,
  // Faz 0: sistem seviyesi yetenekler ({ createProject, projectDeletions, admin }).
  ...(extras.capabilities ? { capabilities: extras.capabilities } : {}),
  // Issue #85: auth yazilmasi bu alanlari da donderir (passwordHash ASLA).
  authProvider: u.authProvider,
  // AUTH-10: zorunlu parola degisimi (yalniz yerel hesap).
  mustChangePassword: mustChange(u),
  // Kabuk+ (30): kullanici dili ('tr' | 'en' | null = secilmemis).
  language: u.language ?? null,
  // Issue #103: projectId kalkti — uyelikler GET /projects'ten (uyelik filtreli).
});

// Issue #88: admin panelinde gosterilen genis kullanici gorunumu (passwordHash ASLA).
const adminUser = (u, throttleFailures = 0) => {
  const roles = heldRoles(u); // u.roleRows yuklenmis olmalidir
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    initials: u.initials,
    role: u.role,
    roleKey: u.roleKey || null,
    roleKeys: roles.map((r) => r.roleKey),
    carriedRoleKeys: roles.filter((r) => r.carried).map((r) => r.roleKey),
    authProvider: u.authProvider,
    ldapSyncedAt: u.ldapSyncedAt,
    isActive: u.isActive,
    email: u.email ?? null,
    // AUTH-03: giris hatalari kisitlama deposunda (LoginThrottle, hesap geneli);
    // User.failedAttempts yalniz imza hatalarini tutar. Gorunum ikisinin buyugudur.
    failedAttempts: Math.max(u.failedAttempts || 0, throttleFailures),
    lockedUntil: u.lockedUntil,
    mustChangePassword: mustChange(u),
    // Issue #103: projectId kalkti — uyelikler /projects/:pid/members uzerinden.
    createdAt: u.createdAt,
  };
};

async function adminUserView(u) {
  const roleRows = u.roleRows ?? (await loadRoleRows(prisma, u.id));
  return adminUser({ ...u, roleRows }, await loginThrottle.accountFailures(u.username));
}

// ===========================================================================
//  PROJECTS
// ===========================================================================
/** Proje kimligi -> okuyanin gorebildigi dokuman sayisi (istek kapsamli gizlilik suzgeci uygulanir). */
export async function projectDocumentCounts(projectIds) {
  const groups = await prisma.document.groupBy({
    by: ['projectId'],
    where: { projectId: { in: projectIds } },
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [g.projectId, g._count._all]));
}

// Faz 0 (Karar 4): proje listesi YALNIZ uyesi olunan projelerdir (PM rolu dahil
// kimse uyeliksiz proje gormez; admin hicbir projeyi gormez). Her satir
// cagiranin o projedeki rolunu tasir: myRoleKey / myRoleName.
app.get(
  '/api/projects',
  wrap(async (req, res) => {
    if (req.auth.roleKey === 'admin') return res.json([]);
    const memberships = await prisma.projectMember.findMany({
      where: { userId: req.auth.userId },
      select: { projectId: true, roleKey: true, user: { select: { roleKey: true } } },
    });
    // 2.3: Yönetici bütün projeleri görür; üye olmadığı projelerde rolü 'yonetici'.
    const oversight = req.auth.roleKey === 'yonetici';
    if (!memberships.length && !oversight) return res.json([]);
    const roleOf = new Map(memberships.map((m) => [m.projectId, effectiveRoleKey(m, m.user)]));
    const [projects, roleByKey] = await Promise.all([
      prisma.project.findMany({
        where: oversight ? {} : { id: { in: [...roleOf.keys()] } },
        orderBy: { updatedAt: 'desc' },
        include: { _count: { select: { requirements: true, testCases: true, links: true, glossary: true } } },
      }),
      activeRoleMap(prisma),
    ]);
    // Proje kartindaki dogrulama yuzdesi: dogrulanmis gereksinim / tum gereksinim. "Dogrulanmis"
    // tanimi tek yerde: verifiedDefinition.js (kaskadin dogrulayan baglardan turettigi durum).
    // Tek groupBy (istek kapsamli gizlilik/silinmis suzgeci uygulanir); hata olursa alan null kalir.
    const verification = new Map();
    let verificationOk = false;
    try {
      const groups = await prisma.requirement.groupBy({
        by: ['projectId', 'status'],
        where: { projectId: { in: projects.map((p) => p.id) } },
        _count: { _all: true },
      });
      for (const g of groups) {
        const v = verification.get(g.projectId) || { total: 0, verified: 0 };
        v.total += g._count._all;
        if (g.status === VERIFIED_STATUS) v.verified += g._count._all;
        verification.set(g.projectId, v);
      }
      verificationOk = true;
    } catch {
      verification.clear();
    }
    const documentCounts = await projectDocumentCounts(projects.map((p) => p.id)).catch(() => null);
    res.json(
      projects.map((p) => {
        const key = roleOf.get(p.id) ?? (oversight ? 'yonetici' : null);
        const v = verificationOk ? verification.get(p.id) || { total: 0, verified: 0 } : null;
        return {
          ...publicProject(p),
          myRoleKey: key,
          myRoleName: (key && roleByKey.get(key)?.name) || key,
          verifiedRequirements: v ? v.verified : null,
          verifiedPercent: v && v.total > 0 ? Math.round((v.verified / v.total) * 100) : null,
          // Okuma yetkisi olmayan rolde sayi da verilmez.
          documentCount:
            documentCounts && permits(projectRolePermissions(roleByKey, key), 'read')
              ? documentCounts.get(p.id) || 0
              : null,
        };
      }),
    );
  }),
);

// Faz 0: proje acma bir SISTEM yetenegidir (create_project; varsayilan olarak
// PM sablonunda acik, admin baska rollere verebilir). Olusturan, AYNI
// transaction'da proje lideri rolunde uye olur (PROJECT_CREATE + MEMBER_ADD).
/** typePrefixes govdesi -> [[tipAnahtari, ONEK]] (bicim dogrulanir; bos deger = varsayilan kalsin). */
function normalizeTypePrefixes(input) {
  if (input === undefined || input === null) return [];
  if (typeof input !== 'object' || Array.isArray(input))
    throw bad('typePrefixes { "<madde türü>": "ÖNEK" } biçiminde olmalıdır.', 400, 'INVALID_PREFIX');
  const out = [];
  for (const [key, raw] of Object.entries(input).slice(0, 200)) {
    if (raw === null || raw === '') continue;
    const prefix = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
    if (!ITEM_TYPE_PREFIX_RE.test(prefix))
      throw bad(
        `"${key}" için önek 1 ile 12 karakter olmalı ve yalnızca büyük harf, rakam veya tire içermelidir.`,
        400,
        'INVALID_PREFIX',
      );
    out.push([key, prefix]);
  }
  return out;
}
/** Yeni projenin madde tiplerine secilen onekleri yazar; bilinmeyen tip ve cakisan onek reddedilir. */
async function applyTypePrefixesTx(tx, projectId, pairs) {
  if (!pairs.length) return [];
  const types = await tx.itemType.findMany({ where: { projectId }, select: { key: true, prefix: true } });
  const byKey = new Map(types.map((t) => [t.key, t]));
  for (const [key] of pairs)
    if (!byKey.has(key)) throw bad(`"${key}" madde türü bu projede yok.`, 400, 'UNKNOWN_ITEM_TYPE');
  const next = new Map(types.map((t) => [t.key, t.prefix]));
  for (const [key, prefix] of pairs) next.set(key, prefix);
  const seen = new Map();
  for (const [key, prefix] of next) {
    if (seen.has(prefix))
      throw bad(
        `"${prefix}" öneki birden fazla madde türünde kullanılamaz (${seen.get(prefix)}, ${key}).`,
        409,
        'DUPLICATE_PREFIX',
      );
    seen.set(prefix, key);
  }
  const changed = pairs.filter(([key, prefix]) => byKey.get(key).prefix !== prefix);
  // Benzersizlik kisiti ara adimda cakismasin diye once gecici degerler yazilir.
  for (const [i, [key]] of changed.entries())
    await tx.itemType.update({ where: { projectId_key: { projectId, key } }, data: { prefix: `~${i}` } });
  for (const [key, prefix] of changed)
    await tx.itemType.update({ where: { projectId_key: { projectId, key } }, data: { prefix } });
  if (changed.length)
    await tx.project.update({ where: { id: projectId }, data: { dataModelVersion: { increment: 1 } } });
  return changed.map(([key, prefix]) => `${key} → ${prefix}`);
}

// Y-8: codePrefix ZORUNLU — sunucu oneri verir (GET /prefix-suggestion),
// olusturan onaylar ya da degistirir; sabit 'PROJ' varsayilani yok.
app.post(
  '/api/projects',
  wrap(async (req, res) => {
    const creator = await prisma.user.findUnique({ where: { id: req.auth.userId } });
    const caps = await capabilitiesOf(prisma, creator);
    if (!creator?.isActive || !caps.createProject) {
      throw Object.assign(bad('Proje açma yetkiniz yok (create_project).', 403), { code: 'CREATE_PROJECT_DENIED' });
    }
    const { name, description, codePrefix } = req.body || {};
    assertStrings(req.body, ['name', 'description', 'codePrefix', 'profile', 'templateId']);
    const typePrefixes = normalizeTypePrefixes(req.body?.typePrefixes);
    // Ekran gorunurlugu (orn. { engineering: false }); alan yoksa profil varsayilani gecerlidir.
    const expertModules = expertModulesOf(req.body?.expertModules ?? null);
    // Belge adlari / kisaltmalari proje olusturulurken secilebilir (dogrulama belge tipi PATCH ucuyla ayni).
    const documentTypeNames = normalizeDocumentTypeNames(req.body?.documentTypeNames);
    // Adim 10 (IP-9.3): kurum proje sablonu (yerlesik profillerin yaninda). Sablonun profili gecerlidir.
    const template = req.body?.templateId
      ? await loadUsableTemplate(prisma, req.body.templateId, currentClearance() ?? 1)
      : null;
    // Faz 1 (Karar 5): proje profili belge tiplerini tohumlar (varsayilan 'general').
    const profile = template
      ? template.profile
      : req.body?.profile == null || req.body.profile === ''
        ? DEFAULT_PROFILE
        : req.body.profile;
    const explicitProfile = !template && !(req.body?.profile == null || req.body.profile === '');
    if (!PROFILE_KEYS.includes(profile))
      throw Object.assign(bad(`Geçersiz proje profili. Geçerli profiller: ${PROFILE_KEYS.join(', ')}.`), {
        code: 'INVALID_PROFILE',
      });
    if (!name || !name.trim()) throw bad('Proje adı zorunludur.', 400, 'INVALID_FIELD');
    if (name.trim().length > TEXT_FIELD_MAX.name)
      throw bad(`Proje adı en fazla ${TEXT_FIELD_MAX.name} karakter olabilir.`);
    const prefix = cleanCodePrefix(codePrefix);
    if (!prefix) {
      throw Object.assign(
        bad(
          `Kod öneki zorunludur. Öneri: "${suggestCodePrefix(name)}" (GET /api/projects/prefix-suggestion?name=). ` +
            'Kimlikler değişmediği için önek proje açılırken onaylanmalıdır.',
        ),
        { code: 'CODE_PREFIX_REQUIRED' },
      );
    }
    const actor = actorOf(req);
    const project = await prisma.$transaction(async (tx) => {
      const p = await tx.project.create({
        data: {
          name: name.trim(),
          description: (description || '').trim(),
          codePrefix: prefix,
          profile,
          ...(expertModules ? { expertModules } : {}),
        },
      });
      // Her yeni proje, mevcut davranisi koruyan gomulu oznitelik tanimlariyla
      // baslar (Priority, DAL Level). Bkz. src/attributes.js.
      await seedDefaultAttributeDefinitions(tx, p.id);
      // Belge haritasi: proje belge tipi ve belge OLMADAN baslar (belgeler adla/kisa kodla kurulur). Acik `profile`,
      // `documentTypeNames` ya da sablon verilirse eski davranis (profilin belge tipleri) korunur; veri modeli her durumda tohumlanir.
      await seedProfile(tx, p.id, profile, {
        documentTypes: Boolean(template) || explicitProfile || documentTypeNames.length > 0,
      });
      // 1b: profilin veri modeli (madde tipleri, bag tipleri, kurallar) tohumlanir.
      await seedDataModel(tx, p.id, profile);
      // Adim 10: sablonun yapisi tohumun uzerine uygulanir (icerik yok; ayni transaction).
      const fromTemplate = template
        ? await applyProjectTemplateTx(tx, p, { ...template.content, __templateId: template.id }, { actor })
        : null;
      // Madde tipi kimlik onekleri proje olusturulurken secilebilir ({ '<tip anahtari>': 'ONEK' }). Henuz hic
      // kimlik uretilmedigi icin mevcut kayit etkilenmez; kurallar veri modeli ekranindakiyle aynidir.
      const prefixChanges = await applyTypePrefixesTx(tx, p.id, typePrefixes);
      const docNameChanges = await applyDocumentTypeNamesTx(tx, p.id, documentTypeNames);
      await addCarriedRole(tx, creator.id, PROJECT_LEAD_ROLE, { actorId: actor, projectId: p.id });
      const member = await tx.projectMember.create({
        data: { projectId: p.id, userId: creator.id, roleKey: PROJECT_LEAD_ROLE },
      });
      await audit(
        p.id,
        {
          action: 'PROJECT_CREATE',
          entityType: 'project',
          entityId: p.id,
          actor,
          message: `Proje oluşturuldu: "${p.name}" (kod öneki ${p.codePrefix})${
            template ? ` ve proje şablonu: ${template.name} (${template.key})` : ''
          }${prefixChanges.length ? `; madde tipi önekleri: ${prefixChanges.join(', ')}` : ''}${
            docNameChanges.length ? `; doküman adları: ${docNameChanges.join(', ')}` : ''
          }.`,
          ...(fromTemplate
            ? {
                newValue: JSON.stringify({
                  templateId: template.id,
                  contentHash: template.contentHash,
                  summary: fromTemplate,
                }),
              }
            : {}),
        },
        tx,
      );
      await audit(
        p.id,
        {
          action: 'MEMBER_ADD',
          entityType: 'member',
          entityId: member.id,
          field: 'roleKey',
          newValue: PROJECT_LEAD_ROLE,
          actor,
          message: `Üye eklendi: "${creator.name}" (proje lideri ve projeyi oluşturan kullanıcı).`,
        },
        tx,
      );
      return template ? tx.project.findUnique({ where: { id: p.id } }) : p;
    });
    const roleByKey = await activeRoleMap(prisma);
    res.status(201).json({
      ...publicProject(project),
      myRoleKey: PROJECT_LEAD_ROLE,
      myRoleName: roleByKey.get(PROJECT_LEAD_ROLE)?.name || PROJECT_LEAD_ROLE,
    });
  }),
);

app.get(
  '/api/projects/:pid',
  wrap(async (req, res) => {
    const project = await prisma.project.findUnique({ where: { id: req.params.pid } });
    if (!project) throw bad('Proje bulunamadı.', 404);
    const key = req.projectAccess?.roleKey ?? null;
    const role = key ? await prisma.systemRole.findUnique({ where: { key } }) : null;
    res.json({ ...publicProject(project), myRoleKey: key, myRoleName: role?.name || key });
  }),
);

// Faz 0: cagiranin BU projedeki etkin izinleri. `permissions` sekli, eskiden
// girişte kullaniciya eklenen izin nesnesiyle AYNIDIR (frontend dogrudan takar).
app.get(
  '/api/projects/:pid/access',
  wrap(async (req, res) => {
    const role = await resolveRequestRole(prisma, req);
    res.set('Cache-Control', 'no-store').json({
      projectId: req.params.pid,
      roleKey: req.projectAccess?.roleKey ?? null,
      roleName: role.name,
      permissions: {
        ...role.permissions,
        change_text_id: { enabled: await canChangeTextId(prisma, req, req.params.pid) },
      },
      isProjectLead: isProjectLead(req),
      canClassify: canClassify(req),
    });
  }),
);

// ===========================================================================
//  MEMBERS — Faz 0 (Karar 4): uyelik ROLU tasir (ProjectMember.roleKey).
//  Okuma: projenin her uyesi. Ekleme / rol degistirme / cikarma: yalniz proje
//  LIDERI (requirePM proje baglaminda = uyelik rolu 'pm'). Son aktif lider
//  cikarilamaz / dusurulemez: 409 LAST_PROJECT_LEAD. Hepsi denetim izli
//  (MEMBER_ADD / MEMBER_ROLE_CHANGE / MEMBER_REMOVE; eski -> yeni rol).
//  Rol degisimi onay havuzunu uzlastirir (reconcileApprovalPool).
// ===========================================================================
/** Dizin satiri. roleKey = birincil rol; roleKeys = kisinin projede verilebilen acik rolleri. */
function directoryUser(u, roleByKey) {
  const open = new Set(roleByKey.keys());
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    initials: u.initials,
    roleKey: u.roleKey || null,
    roleName: roleByKey.get(u.roleKey)?.name || u.role || null,
    roleKeys: projectRoleKeys(u, open),
    // Projede verilebilen tek rol; birden cok rolde secim gerekir.
    defaultRoleKey: soleProjectRole(u, open),
  };
}

async function memberView(m, roleByKey) {
  const key = effectiveRoleKey(m, m.user);
  return {
    userId: m.userId,
    id: m.userId, // geri uyum (eski yanit `id` = kullanici kimligi)
    memberId: m.id,
    projectId: m.projectId,
    name: m.user?.name ?? null,
    username: m.user?.username ?? null,
    initials: m.user?.initials ?? null,
    roleKey: key,
    roleName: (key && roleByKey.get(key)?.name) || key,
    isProjectLead: key === PROJECT_LEAD_ROLE,
    systemRoleKey: m.user?.roleKey ?? null,
    isActive: m.user?.isActive !== false,
    joinedAt: m.joinedAt,
  };
}

function roleLabel(roleByKey, key) {
  if (!key) return '-';
  const role = roleByKey.get(key);
  const name = PROJECT_DUTY_NAMES[key] && (!role || isDefaultRoleName(role)) ? PROJECT_DUTY_NAMES[key] : role?.name;
  return `${name || key} (${key})`;
}

app.get(
  '/api/projects/:pid/members',
  wrap(async (req, res) => {
    const rows = await prisma.projectMember.findMany({
      where: { projectId: req.params.pid },
      include: { user: true },
      orderBy: { joinedAt: 'asc' },
    });
    const roleByKey = await activeRoleMap(prisma);
    res.json(await Promise.all(rows.map((m) => memberView(m, roleByKey))));
  }),
);

// Atanabilir kisiler (Issue #97/A) — atama User tabanli oldugu icin picker ve
// gosterimler bu listeden beslenir. Projeye erisimi olan herkes (guard gecer)
// okuyabilir. Faz 0: roleKey artik kisinin BU PROJEDEKI rolu.
app.get(
  '/api/projects/:pid/assignees',
  wrap(async (req, res) => {
    const rows = await prisma.projectMember.findMany({
      where: { projectId: req.params.pid },
      include: { user: { select: { id: true, name: true, role: true, roleKey: true, isActive: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    const roles = await activeRoleMap(prisma);
    const people = rows
      .filter((m) => m.user && m.user.isActive !== false)
      .map((m) => ({
        id: m.user.id,
        name: m.user.name,
        role: m.user.role,
        roleKey: effectiveRoleKey(m, m.user),
        // Rolü hangi madde türlerine atanmaya yetiyor. Kişi seçici buna göre süzer.
        assignable: assignableComponents(projectRolePermissions(roles, effectiveRoleKey(m, m.user))),
      }));
    res.json(people);
  }),
);

app.post(
  '/api/projects/:pid/members',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const userId = String(req.body?.userId || '');
    if (!userId) throw bad('userId alanı zorunludur.', 400, 'INVALID_FIELD');
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
    // AUTHZ-04: admin konsol-only hesaptir; proje verisine uye olarak giremez.
    if (isAdminRole(user))
      throw bad('Admin kullanıcılar projeye üye olarak eklenemez.', 400, 'PROJECT_MEMBER_INELIGIBLE');
    if (!user.isActive) throw bad('Devre dışı kullanıcı üye olarak eklenemez.', 400, 'PROJECT_MEMBER_INELIGIBLE');
    const existing = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: pid, userId } },
      include: { user: true },
    });
    const roleByKey = await activeRoleMap(prisma);
    if (existing) {
      // Idempotent: ayni uye tekrar eklenirse mevcut kayit doner (rol degismez;
      // rol degisimi PATCH ile yapilir).
      return res.json({ member: await memberView(existing, roleByKey), alreadyMember: true });
    }
    const member = await projectTx(pid, async (tx) => {
      const holder = await lockRoleHolder(tx, userId);
      // Rol verilmezse yalniz projede verilebilen TEK rolu varsa o alinir.
      const requested = req.body?.roleKey ?? soleProjectRole(holder, new Set((await activeRoleMap(tx)).keys()));
      if (requested === null) throw bad('Kişinin projedeki rolünü seçin.', 400, 'ROLE_REQUIRED');
      const role = await assertAssignableRole(tx, requested);
      assertHeld(holder, role.key);
      const row = await tx.projectMember.create({ data: { projectId: pid, userId, roleKey: role.key } });
      await settleMembershipRequest(tx, row, actorOf(req));
      await audit(
        pid,
        {
          action: 'MEMBER_ADD',
          entityType: 'member',
          entityId: row.id,
          field: 'roleKey',
          newValue: role.key,
          actor: actorOf(req),
          message: `Üye eklendi: "${user.name}" — rol ${roleLabel(roleByKey, role.key)}.`,
        },
        tx,
      );
      return tx.projectMember.findUnique({ where: { id: row.id }, include: { user: true } });
    });
    await reconcileApprovalPool(prisma, pid, { actor: actorOf(req), why: 'Üye eklendi.' });
    res.status(201).json({ member: await memberView(member, roleByKey), alreadyMember: false });
  }),
);

app.patch(
  '/api/projects/:pid/members/:userId',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const userId = req.params.userId;
    const role = await assertAssignableRole(prisma, req.body?.roleKey);
    const roleByKey = await activeRoleMap(prisma);
    const result = await projectTx(pid, async (tx) => {
      const existing = await tx.projectMember.findUnique({
        where: { projectId_userId: { projectId: pid, userId } },
        include: { user: true },
      });
      if (!existing) throw bad('Üyelik kaydı bulunamadı.', 404, 'NOT_FOUND');
      const before = effectiveRoleKey(existing, existing.user);
      if (before === role.key) return { member: existing, changed: false };
      if (before === PROJECT_LEAD_ROLE) await assertNotLastLead(tx, pid, userId);
      await assertHoldsRole(tx, userId, role.key);
      const updated = await tx.projectMember.update({
        where: { id: existing.id },
        data: { roleKey: role.key },
        include: { user: true },
      });
      await audit(
        pid,
        {
          action: 'MEMBER_ROLE_CHANGE',
          entityType: 'member',
          entityId: existing.id,
          field: 'roleKey',
          oldValue: before,
          newValue: role.key,
          actor: actorOf(req),
          message: `Üye rolü değişti: "${existing.user?.name || userId}" ${roleLabel(roleByKey, before)} -> ${roleLabel(roleByKey, role.key)}.`,
        },
        tx,
      );
      return { member: updated, changed: true };
    });
    if (result.changed) await reconcileApprovalPool(prisma, pid, { actor: actorOf(req), why: 'Üyenin rolü değişti.' });
    res.json({ member: await memberView(result.member, roleByKey), changed: result.changed });
  }),
);

app.delete(
  '/api/projects/:pid/members/:userId',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const userId = req.params.userId;
    const roleByKey = await activeRoleMap(prisma);
    const { confirm, replacementId } = req.body ?? {};
    // Karar #9: Approval kayitlarina DOKUNULMAZ — gecmis korunur; matrix
    // 'departed' rozetiyle gosterir, konsensus havuzu aktif uyelerden kurulur.
    const result = await projectTx(pid, async (tx) => {
      const existing = await tx.projectMember.findUnique({
        where: { projectId_userId: { projectId: pid, userId } },
        include: { user: { select: { name: true, roleKey: true } } },
      });
      if (!existing) throw bad('Üyelik kaydı bulunamadı.', 404, 'NOT_FOUND');
      await assertNotLastLead(tx, pid, userId);
      const work = await memberOpenWork(tx, pid, userId);
      if (work.total && confirm !== true)
        throw bad('Bu kişinin projede açık işleri var. Çıkarmak için onaylayın.', 409, 'MEMBER_HAS_OPEN_WORK', {
          extra: { openWork: work },
        });
      const moved = replacementId == null ? null : await handOverWorkTx(tx, req, pid, userId, replacementId);
      const remaining = moved ? await memberOpenWork(tx, pid, userId) : work;
      const before = effectiveRoleKey(existing, existing.user);
      await tx.projectMember.delete({ where: { id: existing.id } });
      // Çıkarılan kişinin düzenleme kilidi süresini beklemeden kalkar.
      await tx.editLock.deleteMany({ where: { projectId: pid, userId } });
      await audit(
        pid,
        {
          action: 'MEMBER_REMOVE',
          entityType: 'member',
          entityId: existing.id,
          field: 'roleKey',
          oldValue: before,
          actor: actorOf(req),
          message: `Üye çıkarıldı: "${existing.user?.name || userId}" (rol ${roleLabel(roleByKey, before)}).${
            work.total ? ` Açık iş: ${work.total}, devredilen: ${work.total - remaining.total}.` : ''
          }`,
        },
        tx,
      );
      return { moved, openWork: remaining };
    });
    await reconcileApprovalPool(prisma, pid, { actor: actorOf(req), why: 'Üye çıkarıldı.' });
    res.json({ ok: true, ...result });
  }),
);

// Uye ekleme listesi icin kullanici dizini. Faz 0: proje acabilen ya da en az
// bir projenin lideri olan herkes okuyabilir; PM rolundekiler de listelenir
// (artik her projeye uye olarak eklenirler). Admin hesaplari listelenmez.
app.get(
  '/api/users/directory',
  wrap(async (req, res) => {
    const me = await prisma.user.findUnique({ where: { id: req.auth.userId } });
    const caps = await capabilitiesOf(prisma, me);
    // projectDeletions = kisiye verilmis 'pm' rolu; yalniz projeden tasinan 'pm' asagidaki uyelikle gecer.
    let allowed = Boolean(me?.isActive) && !caps.admin && (caps.createProject || caps.projectDeletions);
    if (!allowed && me?.isActive && !caps.admin) {
      const lead = await prisma.projectMember.findFirst({
        where: {
          userId: me.id,
          OR: [{ roleKey: PROJECT_LEAD_ROLE }, { roleKey: null, user: { roleKey: PROJECT_LEAD_ROLE } }],
        },
        select: { id: true },
      });
      allowed = Boolean(lead);
    }
    if (!allowed) throw bad('Bu işlem yalnızca Proje Yürütücülerine açıktır.', 403, 'PROJECT_LEAD_REQUIRED');
    const [users, roleByKey] = await Promise.all([
      prisma.user.findMany({
        where: { isActive: true, OR: [{ roleKey: null }, { roleKey: { not: 'admin' } }] },
        orderBy: { name: 'asc' },
        include: { roleRows: ROLE_ROWS },
      }),
      activeRoleMap(prisma),
    ]);
    res.json(users.map((u) => directoryUser(u, roleByKey)));
  }),
);

// Rol sablonlari (rol secici). Her kimligi dogrulanmis kullanici okuyabilir.
// Admin rolu proje rolu olamadigi icin listelenmez.
app.get(
  '/api/roles',
  wrap(async (_req, res) => {
    const [rows, usage] = await Promise.all([
      prisma.systemRole.findMany({ where: { isActive: true, key: { notIn: ['admin', 'yonetici'] } } }),
      roleUsage(prisma),
    ]);
    // Sira: ROLE_ORDER, yoneticinin actigi roller, eski roller.
    res.json(
      sortRoles(rows).map((r) => ({
        key: r.key,
        name: r.name,
        description: r.description || '',
        permissions: r.permissions || {},
        isProjectLead: r.key === PROJECT_LEAD_ROLE,
        group: roleGroupOf(r),
        legacy: isLegacyRole(r),
        inUse: usage.of(r.key).people > 0 || usage.of(r.key).members > 0,
        isDefaultDescription: isDefaultRoleDescription(r),
        duty: PROJECT_DUTY_KEYS.includes(r.key),
        ...(PROJECT_DUTY_NAMES[r.key] ? { dutyName: PROJECT_DUTY_NAMES[r.key] } : {}),
      })),
    );
  }),
);

// Taksonomi (Y-7): gorunen bag adlari. Saklanan deger degismez ('Assigned To').
app.get(
  '/api/taxonomy',
  wrap(async (_req, res) => {
    res.json({
      // 1b: bu uc YERLESIK taksonomiyi doner (geriye uyum). Projenin gercek veri
      // modeli (ozel madde/bag tipleri, kurallar) proje bazlidir:
      dataModelEndpoint: '/api/projects/:pid/data-model',
      linkTypes: LINK_TYPES,
      linkTypeLabels: LINK_TYPE_LABELS,
      // Izinli hedef suzgeci (Y-4): arayuz bu kurallari sunucudan okuyabilir; kural kaynagi
      // constants.js'tir. satisfiesParentOf: agac ustu (tek); satisfiesAllowedParents:
      // Satisfies bagi icin izinli ust tipler; verifiesTargetTypes: test tipi -> dogrulayabilecegi
      // gereksinim tipleri; assignableRequirementTypes: sozluk terimi atanabilecek tipler.
      hierarchy: {
        satisfiesParentOf: SATISFIES_PARENT_OF,
        satisfiesAllowedParents: SATISFIES_ALLOWED_PARENTS,
        verifiesTargetTypes: VERIFIES_TARGET_TYPES,
        assignableRequirementTypes: ASSIGNABLE_REQ_TYPES,
      },
      requirementTypes: REQ_TYPES,
      testTypes: TEST_TYPES,
      // Faz 1 (belge zinciri): kararli anahtarlar + gorunen adlar.
      plannedVerificationMethods: PLANNED_METHODS.map((key) => ({
        key,
        label: METHOD_LABELS[key],
        code: METHOD_CODES[key],
      })),
      complianceStatuses: COMPLIANCE_STATUSES.map((key) => ({ key, label: COMPLIANCE_LABELS[key] })),
      documentNodeKinds: NODE_KINDS,
      documentRoles: DOCUMENT_ROLES,
      documentStatuses: DOCUMENT_STATUSES,
      projectProfiles: PROFILE_KEYS,
      // Faz 2 (gozden gecirme): kararli anahtarlar.
      review: {
        campaignStatuses: CAMPAIGN_STATUSES,
        findingTypes: FINDING_TYPES,
        severities: SEVERITIES,
        findingStatuses: FINDING_STATUSES,
        dispositions: DISPOSITIONS,
        verdicts: VERDICTS,
        proposalStatuses: PROPOSAL_STATUSES,
        threadStatuses: ['open', 'resolved', 'reopened'],
        notificationTypes: NOTIFICATION_TYPES,
      },
    });
  }),
);

// --- Faz 0: admin — lidersiz proje kurtarma (icerik OKUNMAZ) ------------------
//  Rota parametresi bilincli olarak `:projectId` (`:pid` DEGIL): :pid guard'i
//  admin'i reddeder; admin proje verisine erismez, yalniz uyelik/lider atar.
app.get(
  '/api/admin/projects',
  requireAdmin,
  wrap(async (req, res) => {
    await activeAdmin(req);
    const projects = await prisma.project.findMany({
      select: { id: true, name: true, createdAt: true, archivedAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const out = [];
    for (const p of projects) {
      const [leads, memberCount] = await Promise.all([
        activeLeads(prisma, p.id),
        prisma.projectMember.count({ where: { projectId: p.id } }),
      ]);
      out.push({
        id: p.id,
        name: p.name,
        createdAt: p.createdAt,
        memberCount,
        leads: leads.map((m) => ({ userId: m.userId, name: m.user.name, username: m.user.username })),
        orphaned: leads.length === 0,
        archivedAt: p.archivedAt,
      });
    }
    res.json(out);
  }),
);

app.post(
  '/api/admin/projects/:projectId/lead',
  requireAdmin,
  wrap(async (req, res) => {
    await activeAdmin(req);
    const projectId = req.params.projectId;
    const userId = String(req.body?.userId || '');
    if (!userId) throw bad('userId alanı zorunludur.', 400, 'INVALID_FIELD');
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
    if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
    if (isAdminRole(user)) throw bad('Admin kullanıcı Proje Yürütücüsü olamaz.', 400, 'PROJECT_LEAD_INELIGIBLE');
    if (!user.isActive) throw bad('Devre dışı kullanıcı Proje Yürütücüsü olamaz.', 400, 'PROJECT_LEAD_INELIGIBLE');
    // Istek kapsami disinda (uyelik/denetim satiri seviye 1): admin'in gizlilik
    // seviyesi proje icerigine erisim vermez; burada icerik okunmaz.
    const result = await withAccessScope(undefined, () =>
      projectTx(projectId, async (tx) => {
        const existing = await tx.projectMember.findUnique({
          where: { projectId_userId: { projectId, userId } },
          include: { user: true },
        });
        const before = existing ? effectiveRoleKey(existing, existing.user) : null;
        if (existing && before === PROJECT_LEAD_ROLE) return { changed: false, memberId: existing.id };
        await assertHoldsRole(tx, userId, PROJECT_LEAD_ROLE, 'PROJECT_LEAD_INELIGIBLE');
        const row = existing
          ? await tx.projectMember.update({ where: { id: existing.id }, data: { roleKey: PROJECT_LEAD_ROLE } })
          : await tx.projectMember.create({ data: { projectId, userId, roleKey: PROJECT_LEAD_ROLE } });
        await settleMembershipRequest(tx, row, actorOf(req));
        await tx.auditLog.create({
          data: {
            projectId,
            action: existing ? 'MEMBER_ROLE_CHANGE' : 'MEMBER_ADD',
            entityType: 'member',
            entityId: row.id,
            field: 'roleKey',
            oldValue: before,
            newValue: PROJECT_LEAD_ROLE,
            actor: req.auth.userId,
            clearanceLevel: 1,
            message: `Admin proje lideri atadı: "${user.name}" (${user.username}).`,
          },
        });
        return { changed: true, memberId: row.id };
      }),
    );
    if (result.changed) {
      await withAccessScope(undefined, () =>
        reconcileApprovalPool(prisma, projectId, { actor: req.auth.userId, why: 'Yönetici proje lideri atadı.' }),
      );
    }
    await auditSystem('admin.project.lead_assign', {
      userId: req.auth.userId,
      projectId,
      projectName: project.name,
      targetUserId: user.id,
      targetUsername: user.username,
      changed: result.changed,
      ip: req.ip,
    });
    const leads = await activeLeads(prisma, projectId);
    res.json({
      ok: true,
      changed: result.changed,
      projectId,
      leads: leads.map((m) => ({ userId: m.userId, name: m.user.name, username: m.user.username })),
    });
  }),
);

app.patch(
  '/api/projects/:pid',
  requirePM,
  wrap(async (req, res) => {
    const { name, description, codePrefix } = req.body || {};
    assertStrings(req.body, ['name', 'description', 'codePrefix']);
    const data = {};
    if (name != null) {
      // REQ-41 (Asama 5): proje adi bosluga cevrilemez.
      data.name = name.trim();
      if (!data.name) throw bad('Proje adı boş olamaz.', 400, 'INVALID_FIELD');
    }
    if (description != null) data.description = description.trim();
    if (req.body?.documentClassification !== undefined)
      data.documentClassification = normalizeDocumentClassification(req.body.documentClassification);
    // text_id onegi: sonradan degistirilirse YENI kayitlar yeni oneki alir;
    // mevcut kayitlar icin prisma/migrate-text-id-prefix.js calistirilmalidir.
    if (codePrefix != null && codePrefix.trim()) data.codePrefix = cleanCodePrefix(codePrefix);
    if (Object.keys(data).length === 0) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
    const pid = req.params.pid;
    // A queued update must still be authorised once the project lock is held.
    const project = await projectTx(pid, async (tx) => {
      const before = await tx.project.findUnique({ where: { id: pid } });
      if (!before) throw bad('Proje bulunamadı.', 404);
      await lockedLeadScope(tx, req, pid);
      if (before.archivedAt) throw bad('Proje arşivlendi.', 409, 'PROJECT_ARCHIVED');
      const updated = await tx.project.update({ where: { id: pid }, data });
      const diff = fieldDiff(before, data, ['name', 'description', 'codePrefix', 'documentClassification']);
      if (diff) {
        await audit(
          pid,
          {
            action: 'UPDATE',
            entityType: 'project',
            entityId: pid,
            field: diff.field,
            oldValue: diff.oldValue,
            newValue: diff.newValue,
            message: `Proje güncellendi (${diff.fields.join(', ')}): "${updated.name}".`,
          },
          tx,
        );
      }
      return updated;
    });
    res.json(publicProject(project));
  }),
);

// L12 / D19: uzman modullerin PROJE varsayilani sunucuda (Project.expertModules). Deger
// { <modul>: true | false } — yalniz profil varsayilanindan sapmalar; null = sapma yok.
// Anahtarlar frontend/src/utils/expertModules.js EXPERT_MODULE_KEYS ile ayni tutulmalidir.
// Yalniz gorunurluk ayaridir (yetki / gizlilik sunucuda degismez). GET /api/projects ve
// GET /api/projects/:pid satiri alani zaten tasir.
export const EXPERT_MODULE_KEYS = Object.freeze([
  'engineering',
  'tables',
  'productTree',
  'testPlans',
  'impact',
  'hazards',
  'auditPackage',
  'whatIf',
  'metrics',
  'openproject',
  'lifecycle',
  'dataModel',
  'consistency',
  'captureRules',
  'query',
  'ai',
]);
function expertModulesOf(v) {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw bad('expertModules bir nesne ({ modül: true | false }) ya da null olmalıdır.', 400, 'INVALID_FIELD');
  const out = {};
  for (const [k, on] of Object.entries(v)) {
    if (!EXPERT_MODULE_KEYS.includes(k)) throw bad(`Bilinmeyen uzman modül: ${k}.`, 400, 'UNKNOWN_EXPERT_MODULE');
    if (typeof on !== 'boolean') throw bad(`expertModules.${k} true ya da false olmalıdır.`, 400, 'INVALID_FIELD');
    out[k] = on;
  }
  const keys = Object.keys(out).sort();
  return keys.length ? Object.fromEntries(keys.map((k) => [k, out[k]])) : null;
}
app.patch(
  '/api/projects/:pid/expert-modules',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    if (!isProjectLead(req) && !permits(await userPermissions(prisma, req), 'manage_projects'))
      throw bad('Uzman modül varsayılanlarını yalnız Proje Yürütücüsü değiştirebilir.', 403, 'PROJECT_LEAD_REQUIRED');
    const body = req.body || {};
    if (!('expertModules' in body)) throw bad('expertModules alanı zorunludur.', 400, 'INVALID_FIELD');
    const next = expertModulesOf(body.expertModules);
    const saved = await projectTx(pid, async (tx) => {
      const before = await tx.project.findUnique({ where: { id: pid }, select: { expertModules: true } });
      if (!before) throw bad('Proje bulunamadı.', 404);
      const prev = before.expertModules ?? null;
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev;
      const updated = await tx.project.update({
        where: { id: pid },
        data: { expertModules: next ?? Prisma.DbNull },
        select: { expertModules: true },
      });
      await audit(
        pid,
        {
          action: 'UPDATE',
          entityType: 'project',
          entityId: pid,
          field: 'expertModules',
          oldValue: JSON.stringify(prev),
          newValue: JSON.stringify(next),
          message: 'Uzman modüllerin proje varsayılanı değiştirildi.',
        },
        tx,
      );
      return updated.expertModules ?? null;
    });
    res.json({ projectId: pid, expertModules: saved, keys: EXPERT_MODULE_KEYS });
  }),
);

// text_id kod onegini degistirir; istege bagli olarak MEVCUT kayitlari da
// yeni onege tasir (numaralar korunur, eski kodlar audit'te kara listede
// kalir). Yalnizca PM.
app.post(
  '/api/projects/:pid/code-prefix',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { codePrefix, migrateExisting } = req.body || {};
    const before = await prisma.project.findUnique({ where: { id: pid }, select: { codePrefix: true } });
    const result = await setProjectCodePrefix(prisma, pid, codePrefix, {
      authorizeMigration: async (tx) => {
        if (!(await canChangeTextId(tx, req, pid))) throw bad('ID değiştirme yetkiniz yok.', 403, 'PERMISSION_DENIED');
      },
      migrateExisting: Boolean(migrateExisting),
      actor: actorOf(req),
    });
    await audit(pid, {
      action: 'UPDATE',
      entityType: 'project',
      entityId: pid,
      field: 'codePrefix',
      oldValue: before?.codePrefix || null,
      newValue: result.project.codePrefix,
      message: `Kod öneki değiştirildi: "${before?.codePrefix}" -> "${result.project.codePrefix}"${
        result.renamed ? ` (${result.renamed} kayıt taşındı)` : ''
      }.`,
    });
    res.json({ ...result, project: publicProject(result.project) });
  }),
);

app.delete(
  '/api/projects/:pid',
  requirePM,
  wrap(async (req, res) => {
    const project = await prisma.project.findUnique({ where: { id: req.params.pid } });
    if (!project) throw bad('Proje bulunamadı.', 404);
    const reason = requireReason(req);
    // BSL-26: proje silinince AuditLog CASCADE ile gider. Silmeden ONCE, AYNI
    // transaction'da (proje kilidi altinda) denetim izinin TAMAMI aktor adlari
    // yazma aninda cozulerek ArchivedAuditLog'a kopyalanir; silme kaydi ve
    // arsiv birlikte ya kalir ya hic yazilmaz. (Tum proje silme zaten tam
    // proje gizlilik seviyesi ister: yukaridaki structural guard.)
    const actor = actorOf(req);
    const names = await resolveActorNames(prisma, [actor]);
    const deletion = await prisma.$transaction(
      async (tx) => {
        await lockProject(tx, project.id);
        const log = await tx.projectDeletionLog.create({
          data: {
            projectId: project.id,
            projectName: project.name,
            reason,
            actor,
            actorName: names.get(actor)?.name ?? null,
          },
        });
        const archived = await tx.$executeRaw`
          INSERT INTO "ArchivedAuditLog" ("id", "deletionId", "projectId", "clearanceLevel", "action", "entityType",
            "entityId", "textId", "field", "oldValue", "newValue", "message", "reason", "actor", "actorName",
            "actorUsername", "createdAt")
          SELECT a."id", ${log.id}, a."projectId", a."clearanceLevel", a."action", a."entityType", CASE WHEN safe.portable THEN a."entityId" END,
            CASE WHEN safe.portable THEN a."textId" END, CASE WHEN safe.portable THEN a."field" END, CASE WHEN safe.portable THEN a."oldValue" END, CASE WHEN safe.portable THEN a."newValue" END, CASE WHEN NOT safe.portable THEN 'Kapsamlı kayıt' WHEN gitsis_revision_split(a.action,a."entityType",a.field,a."oldValue",a."newValue",a.message) THEN gitsis_revision_split_message(a.message) ELSE a.message END, CASE WHEN safe.portable THEN a."reason" END, a."actor",
            COALESCE(u."name", t."name"), COALESCE(u."username", t."username"), a."createdAt"
          FROM "AuditLog" a LEFT JOIN "WhatIfPublishedArtifact" b ON b."projectId"=a."projectId" AND b."auditId"=a.id
          CROSS JOIN LATERAL (
            SELECT b.id IS NULL AND ${nonHazardAuditRow()}
              AND NOT gitsis_ingestion_audit_carrier(a.action,a."entityType",a."newValue") AS portable
          ) safe
          LEFT JOIN "User" u ON u."id" = a."actor"
          LEFT JOIN "UserTombstone" t ON t."id" = a."actor"
          WHERE a."projectId" = ${project.id} AND ${archivableActivityAuditWhere()}`;
        await tx.archivedAuditLog.create({
          data: {
            id: randomUUID(),
            deletionId: log.id,
            projectId: project.id,
            clearanceLevel: 1,
            action: 'PROJECT_DELETE',
            entityType: 'project',
            entityId: project.id,
            textId: project.name,
            message: `Proje silindi: "${project.name}".`,
            reason,
            actor,
            actorName: names.get(actor)?.name ?? null,
            actorUsername: names.get(actor)?.username ?? null,
            createdAt: new Date(),
          },
        });
        const row = await tx.projectDeletionLog.update({
          where: { id: log.id },
          data: { archivedAuditRows: Number(archived) + 1 },
        });
        await tx.project.delete({ where: { id: project.id } });
        return row;
      },
      { maxWait: 10000, timeout: 300000 },
    );
    res.json({ ok: true, deletionId: deletion.id, archivedAuditRows: deletion.archivedAuditRows });
  }),
);

// Silinen projelerin gerekce gecmisi — proje kapsaminda DEGIL (proje zaten
// yok), o yuzden :pid parametresi ve projectAccessGuard'in disinda; requirePM
// burada da gecerli (isPM disinda hicbir sey req.params.pid'e bakmiyor).
app.get(
  '/api/project-deletions',
  requirePM,
  wrap(async (req, res) => {
    const rows = await prisma.projectDeletionLog.findMany({ orderBy: { deletedAt: 'desc' } });
    res.json(rows);
  }),
);

// --- BSL-26: silinen projelerin ARSIVLENMIS denetim izi (yalniz admin) --------
//  Liste + akisli disa aktarim (CSV / JSONL). Disa aktarimin kendisi sistem
//  denetimine yazilir. Arsiv satirlari degistirilemez (ldap-abac.sql).
app.get(
  '/api/admin/project-deletions',
  requireAdmin,
  wrap(async (req, res) => {
    await activeAdmin(req);
    res.json(await prisma.projectDeletionLog.findMany({ orderBy: { deletedAt: 'desc' } }));
  }),
);

const ARCHIVE_EXPORT_COLUMNS = [
  'createdAt',
  'action',
  'entityType',
  'entityId',
  'textId',
  'field',
  'oldValue',
  'newValue',
  'message',
  'reason',
  'actor',
  'actorName',
  'actorUsername',
  'clearanceLevel',
  'projectId',
  'id',
];
app.get(
  '/api/admin/project-deletions/:id/audit',
  requireAdmin,
  wrap(async (req, res) => {
    const admin = await activeAdmin(req);
    const deletion = await prisma.projectDeletionLog.findUnique({ where: { id: req.params.id } });
    if (!deletion) throw bad('Silme kaydı bulunamadı.', 404, 'NOT_FOUND');
    const format = req.query.format === undefined ? 'jsonl' : String(req.query.format);
    if (!['csv', 'jsonl'].includes(format)) throw bad('format değeri csv veya jsonl olmalıdır.', 400, 'INVALID_FIELD');
    await auditSystem('admin.project_archive.export', {
      userId: admin.id,
      deletionId: deletion.id,
      projectId: deletion.projectId,
      format,
      ip: req.ip,
    });
    res.status(200);
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="archived-audit-${deletion.projectId}.${format}"`);
    const write = (chunk) =>
      new Promise((resolve) => {
        if (res.write(chunk)) resolve();
        else res.once('drain', resolve);
      });
    if (format === 'csv') await write(`\uFEFF${ARCHIVE_EXPORT_COLUMNS.join(',')}\r\n`);
    let cursor = null;
    let total = 0;
    try {
      for (;;) {
        const page = cursor ? Prisma.sql`WHERE ("createdAt",id) > (${cursor.createdAt},${cursor.id})` : Prisma.empty;
        const rows = await prisma.$queryRaw`
          SELECT * FROM gitsis_archived_audit_rows(${deletion.id})
          ${page} ORDER BY "createdAt",id LIMIT ${AUDIT_EXPORT_BATCH}`;
        if (rows.length === 0) break;
        let chunk = '';
        for (const r of rows) {
          const out = { ...r, createdAt: r.createdAt.toISOString() };
          chunk +=
            format === 'csv'
              ? `${ARCHIVE_EXPORT_COLUMNS.map((c) => csvCell(out[c])).join(',')}\r\n`
              : `${JSON.stringify(Object.fromEntries(ARCHIVE_EXPORT_COLUMNS.map((c) => [c, out[c] ?? null])))}\n`;
        }
        await write(chunk);
        total += rows.length;
        if (rows.length < AUDIT_EXPORT_BATCH) break;
        cursor = rows[rows.length - 1];
      }
    } catch (e) {
      logger.error('admin.archive_export_failed', { requestId: req.id, err: e });
      res.destroy(e);
      return;
    }
    if (format === 'jsonl') await write(`${JSON.stringify({ _end: true, rows: total })}\n`);
    res.end();
  }),
);

// ===========================================================================
//  DINAMIK ALANLAR (fields)
// ===========================================================================
app.get(
  '/api/projects/:pid/fields',
  perm('read'),
  wrap(async (req, res) => {
    const fields = await prisma.projectField.findMany({
      where: { projectId: req.params.pid },
      orderBy: { name: 'asc' },
    });
    res.json(fields);
  }),
);

app.post(
  '/api/projects/:pid/fields',
  perm('manage_fields'),
  wrap(async (req, res) => {
    const { name } = req.body || {};
    assertStrings(req.body, ['name']);
    if (!name || !name.trim()) throw bad('Alan adı zorunlu.', 400, 'INVALID_FIELD');
    const field = await projectTx(req.params.pid, async (tx) => {
      // REQ-37 (Asama 5): "Avionik" / "avionik" ayni alandir.
      const dup = await tx.projectField.findFirst({
        where: { projectId: req.params.pid, name: { equals: name.trim(), mode: 'insensitive' } },
        select: { id: true, name: true },
      });
      if (dup) throw Object.assign(bad(`Bu alan zaten var: "${dup.name}".`, 409), { code: 'FIELD_EXISTS' });
      const row = await tx.projectField.create({ data: { projectId: req.params.pid, name: name.trim() } });
      await audit(
        req.params.pid,
        {
          action: 'FIELD_CREATE',
          entityType: 'field',
          entityId: row.id,
          newValue: row.name,
          message: `Alan eklendi: "${row.name}".`,
        },
        tx,
      );
      return row;
    });
    res.status(201).json(field);
  }),
);

app.delete(
  '/api/projects/:pid/fields/:id',
  perm('manage_fields'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.projectField.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Alan bulunamadı.', 404, 'NOT_FOUND');
    const reason = requireReason(req);
    await projectTx(pid, async (tx) => {
      // REQ-37 (Asama 5): kullanimdaki alan silinirse kayitlarda asili deger
      // kalirdi. Kullanim (cop kutusu dahil, TUM gizlilik seviyeleri) varsa 409
      // FIELD_IN_USE; sayi verilmez (gorunmeyen kayit sayisi sizmasin).
      const [use] = await tx.$queryRaw`
        SELECT (EXISTS (SELECT 1 FROM "Requirement" WHERE "projectId" = ${pid} AND "field" = ${before.name})
             OR EXISTS (SELECT 1 FROM "TestCase" WHERE "projectId" = ${pid} AND "field" = ${before.name})) AS used`;
      if (use?.used)
        throw Object.assign(
          bad(`"${before.name}" alanı kayıtlarda kullanılıyor. Önce kayıtlardaki alanı değiştirin.`, 409),
          { code: 'FIELD_IN_USE' },
        );
      await tx.projectField.delete({ where: { id: req.params.id } });
      await audit(
        pid,
        {
          action: 'FIELD_DELETE',
          entityType: 'field',
          entityId: req.params.id,
          oldValue: before.name,
          message: `Alan silindi: "${before.name}".`,
          reason,
          actor: actorOf(req),
        },
        tx,
      );
    });
    res.json({ ok: true });
  }),
);

// ===========================================================================
//  BILESENLER (Issue #138) — ELLE tanimlanan urun kirilimi.
//  Bilesen artik TURETILMEZ; kullanici olusturur. Gereksinim olmadan da var
//  olabilir, kendi altina alt bilesen alabilir ve sirasi KULLANICININ
//  verdigi gibi kalir. Gereksinimler sonradan baglanir (componentId).
//  Mevcut projeler icin tek seferlik ice aktarma: POST /import-from-pbs.
// ===========================================================================
app.get(
  '/api/projects/:pid/components',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await listComponents(prisma, req.params.pid));
  }),
);

// Otomatik numara yalnizca ONERIDIR (#138): form bunu on-doldurur, kullanici
// silebilir ya da degistirebilir.
app.get(
  '/api/projects/:pid/components/suggest-part-no',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await suggestComponentPartNo(prisma, req.params.pid, req.query.parentId || null));
  }),
);

app.post(
  '/api/projects/:pid/components',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const row = await componentWrite(req, (tx) => createComponent(tx, pid, req.body || {}));
    await audit(pid, {
      action: 'CREATE',
      entityType: 'component',
      entityId: row.id,
      textId: row.partNo || null,
      message: `Bileşen oluşturuldu: "${row.name}"${row.partNo ? ` (${row.partNo})` : ''}.`,
      actor: actorOf(req),
    });
    // Parca No izi kara listeye de girer (silinen numara yeniden uretilmesin).
    if (row.partNo) {
      await audit(pid, {
        action: 'UPDATE',
        entityType: 'component',
        entityId: row.id,
        field: PART_NO_AUDIT_FIELD,
        textId: row.partNo,
        newValue: row.partNo,
        message: `Parça No atandı: ${row.partNo} ("${row.name}").`,
        actor: actorOf(req),
      });
    }
    res.status(201).json(row);
  }),
);

app.patch(
  '/api/projects/:pid/components/:id',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.component.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
    const row = await componentWrite(req, (tx) => updateComponent(tx, pid, req.params.id, req.body || {}));
    await audit(pid, {
      action: 'UPDATE',
      entityType: 'component',
      entityId: row.id,
      textId: row.partNo || null,
      message: `Bileşen güncellendi: "${row.name}".`,
      actor: actorOf(req),
    });
    if (row.partNo !== before.partNo) {
      await audit(pid, {
        action: 'UPDATE',
        entityType: 'component',
        entityId: row.id,
        field: PART_NO_AUDIT_FIELD,
        textId: [before.partNo, row.partNo].filter(Boolean).join(' -> '),
        oldValue: before.partNo || null,
        newValue: row.partNo || null,
        message: `Parça No değişti: ${before.partNo || '—'} -> ${row.partNo || '—'} ("${row.name}").`,
        actor: actorOf(req),
      });
    }
    res.json(row);
  }),
);

// Silme ETKISI (onay ekrani icin): kac alt bilesen, kac bagli gereksinim.
app.get(
  '/api/projects/:pid/components/:id/delete-impact',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await deleteImpact(prisma, req.params.pid, req.params.id));
  }),
);

// Silme. Alt kirilim ya da bagli gereksinim varsa `force` ZORUNLU (409 +
// etki ozeti). Bagli gereksinimler SILINMEZ; baglari bosa duser.
app.delete(
  '/api/projects/:pid/components/:id',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const reason = requireReason(req);
    const result = await componentWrite(req, async (tx, ctx) => {
      const impact = await archiveBranch(tx, ctx, req.params.id, reason, () =>
        deleteComponent(tx, pid, req.params.id, { force: req.body?.force === true }),
      );
      await audit(
        pid,
        {
          action: 'DELETE',
          entityType: 'component',
          entityId: impact.component.id,
          message:
            `Bileşen silindi: "${impact.component.name}"` +
            (impact.childCount > 0 ? ` (+${impact.childCount} alt bileşen)` : '') +
            (impact.requirementCount > 0 ? `. ${impact.requirementCount} gereksinimin bağlantısı kaldırıldı` : '') +
            (impact.documentCount > 0 ? `. ${impact.documentCount} belge bağlantısı kaldırıldı` : '') +
            '.',
          reason,
          actor: actorOf(req),
        },
        tx,
      );
      return impact;
    });
    res.json({ ok: true, ...result });
  }),
);

app.get(
  '/api/projects/:pid/components/deletions',
  permAnyReq('write'),
  wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await componentWrite(req, deletedBranches));
  }),
);
app.post(
  '/api/projects/:pid/components/deletions/:archiveId/restore',
  permAnyReq('write'),
  wrap(async (req, res) => {
    res.json(
      await componentWrite(req, (tx, ctx) =>
        restoreBranch(tx, ctx, req.params.archiveId, (fresh, row) => canEntity(fresh, 'write', 'requirement', row)),
      ),
    );
  }),
);

// Kardesler arasi siralama — kullanicinin verdigi sira KALICIDIR.
app.post(
  '/api/projects/:pid/components/reorder',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const b = req.body || {};
    res.json(
      await componentWrite(req, async (tx, ctx) => {
        const result = await reorderComponents(tx, ctx.pid, b.parentId || null, b.ids);
        await audit(
          ctx.pid,
          {
            actor: ctx.actor,
            action: 'UPDATE',
            entityType: 'component',
            entityId: b.parentId || null,
            field: 'sortIndex',
            message: 'Ürün ağacındaki bileşenler sıralandı.',
          },
          tx,
        );
        return result;
      }),
    );
  }),
);

// ===========================================================================
//  URUN AGACI (08-urun-agaci-tasarimi): tasima, kalem <-> belge baglari, seviye adlari.
//  Okuma `read`; yazma bilesen kurali (permAnyReq('write')). Her yazma proje kilidi
//  altindaki transaction'da yapilir ve denetim kaydi ayni transaction'da yazilir.
//  Gizlilik: baglar istegin seviyesiyle suzulur (iki ucu da gorunmeli; db.js).
// ===========================================================================
const componentLabel = (c) => (c ? `"${c.name}"${c.partNo ? ` (${c.partNo})` : ''}` : 'kök');

app.post(
  '/api/projects/:pid/components/:id/move',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    await componentWrite(req, (db) =>
      moveComponent(db, pid, req.params.id, req.body || {}, {
        after: async (tx, r) => {
          if (!r.changed) return;
          const parentChanged = (r.before.parentId ?? null) !== (r.after.parentId ?? null);
          await audit(
            pid,
            {
              action: 'UPDATE',
              entityType: 'component',
              entityId: r.after.id,
              textId: r.after.partNo || null,
              field: parentChanged ? 'parentId' : 'sortIndex',
              oldValue: parentChanged ? (r.before.parentId ?? null) : String(r.before.sortIndex),
              newValue: parentChanged ? (r.after.parentId ?? null) : String(r.index),
              message: parentChanged
                ? `Bileşen taşındı: ${componentLabel(r.after)} — ${componentLabel(r.fromParent)} altından ` +
                  `${componentLabel(r.toParent)} altına (${r.index + 1}. sıra).`
                : `Bileşenin sırası değişti: ${componentLabel(r.after)} — ${componentLabel(r.toParent)} altında ` +
                  `${r.index + 1}. sıra.`,
              actor: actorOf(req),
            },
            tx,
          );
        },
      }),
    );
    res.json({ components: await listComponents(prisma, pid) });
  }),
);

app.get(
  '/api/projects/:pid/component-documents',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await listComponentDocumentPairs(prisma, req.params.pid));
  }),
);

app.get(
  '/api/projects/:pid/components/:id/documents',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await listDocumentsOfComponent(prisma, req.params.pid, req.params.id));
  }),
);

app.post(
  '/api/projects/:pid/components/:id/documents',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { mayPatchDocumentComponent } = await import('./specDocuments.js');
    const result = await linkComponentDocuments(prisma, pid, req.params.id, req.body?.documentIds, {
      actor: actorOf(req),
      mayChangePrimary: (d) => mayPatchDocumentComponent(req, pid, d),
      after: async (tx, r) => {
        if (!r.linked) return;
        // Tur 3 (15): satir kalemin etiketini tasir; daha gizli belgenin kodu yazilmaz (sayisi yazilir).
        const cl = r.component.clearanceLevel ?? 1;
        const shown = r.documents.filter((d) => (d.clearanceLevel ?? 1) <= cl);
        const hiddenCount = r.documents.length - shown.length;
        const codes = shown.map((d) => d.code);
        await audit(
          pid,
          {
            action: 'UPDATE',
            entityType: 'component',
            entityId: r.component.id,
            textId: r.component.partNo || null,
            field: 'documents',
            newValue: auditValue(codes),
            message:
              `Bileşene ${r.linked} belge bağlandı: ${componentLabel(r.component)} — ` +
              `${codes.slice(0, 10).join(', ') || '—'}${codes.length > 10 ? ` (+${codes.length - 10})` : ''}` +
              `${hiddenCount ? ` (+${hiddenCount} daha gizli belge)` : ''}.`,
            actor: actorOf(req),
          },
          tx,
        );
      },
    });
    res.json({ linked: result.linked });
  }),
);

app.delete(
  '/api/projects/:pid/components/:id/documents/:documentId',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    await unlinkComponentDocument(prisma, pid, req.params.id, req.params.documentId, {
      after: async (tx, r) => {
        await audit(
          pid,
          {
            action: 'UPDATE',
            entityType: 'component',
            entityId: r.component.id,
            textId: r.component.partNo || null,
            field: 'documents',
            // Tur 3 (15): kalemden daha gizli belgenin kodu yazilmaz.
            oldValue: (r.document.clearanceLevel ?? 1) <= (r.component.clearanceLevel ?? 1) ? r.document.code : null,
            message: `Bileşenin belge bağlantısı kaldırıldı: ${componentLabel(r.component)} — ${
              (r.document.clearanceLevel ?? 1) <= (r.component.clearanceLevel ?? 1)
                ? r.document.code
                : 'daha gizli bir belge'
            }.`,
            actor: actorOf(req),
          },
          tx,
        );
      },
    });
    res.json({ ok: true });
  }),
);

app.get(
  '/api/projects/:pid/component-levels',
  perm('read'),
  wrap(async (req, res) => {
    const levels = await getComponentLevels(prisma, req.params.pid);
    if (canEditTree(await userPermissions(prisma, req))) levels.canArrange = true;
    res.set('Cache-Control', 'private, no-store').json(levels);
  }),
);

// Seviye adlari: yalniz proje yurutucusu ya da belge yoneticisi (manage_documents).
app.put(
  '/api/projects/:pid/component-levels',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    if (!isProjectLead(req) && !permits(await userPermissions(prisma, req), 'manage_documents'))
      throw bad(
        'Seviye adlarını yalnız proje yürütücüsü ya da belge yöneticisi değiştirebilir.',
        403,
        'PERMISSION_DENIED',
      );
    const result = await setComponentLevels(prisma, pid, req.body?.levels, {
      after: async (tx, r) => {
        if (JSON.stringify(r.before) === JSON.stringify(r.levels)) return;
        await audit(
          pid,
          {
            action: 'UPDATE',
            entityType: 'component',
            entityId: null,
            field: 'componentLevels',
            oldValue: auditValue(r.before),
            newValue: auditValue(r.levels),
            message: `Ürün ağacı seviye adları değişti: ${r.before.join(' / ')} -> ${r.levels.join(' / ')}.`,
            actor: actorOf(req),
          },
          tx,
        );
      },
    });
    res.json({ levels: result.levels, isDefault: false });
  }),
);

// Gereksinim <-> bilesen bagi. componentId=null bagi kaldirir.
app.post(
  '/api/projects/:pid/components/link-requirements',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    // Bagi degisen her gereksinimde, tipinin bileseninde `write` gerekir.
    const targets = Array.isArray(b.requirementIds)
      ? await prisma.requirement.findMany({
          where: { projectId: pid, id: { in: b.requirementIds.map(String) } },
          select: { type: true },
          distinct: ['type'],
        })
      : [];
    for (const r of targets) await canEntity(req, 'write', 'requirement', r);
    // Tur 3 (13): her madde PUT /requirements/:id ile AYNI guncelleme yolundan gecer (onay kilidi, duzenleme
    // kilidi, degisiklik talebi, surum + degisiklik izleme, belge onayinin dusmesi / bekleyen degisiklik);
    // takilan oge atlanir (skipped: { id, textId, code, message, holder? }).
    const ids = [...new Set((Array.isArray(b.requirementIds) ? b.requirementIds : []).map(String))].filter(Boolean);
    if (ids.length === 0) throw bad('En az bir gereksinim seçin.', 400, 'REQUIREMENT_SELECTION_REQUIRED');
    const next = b.componentId ? String(b.componentId) : null;
    if (next) await resolveComponentId(pid, next);
    const found = await prisma.requirement.findMany({
      where: { projectId: pid, id: { in: ids } },
      select: { id: true, text_id: true, componentId: true },
    });
    if (found.length !== ids.length)
      throw bad('Seçilen gereksinimlerden bazıları bu projede bulunamadı.', 404, 'NOT_FOUND');
    // Gerekçe bir kez sorulur: gerekiyorsa hiçbir madde değişmeden tek 400 döner.
    const moving = found.filter((r) => (r.componentId ?? null) !== next).map((r) => r.id);
    if (moving.length && !scopeReason()) await projectTx(pid, (tx) => assertItemReviewReasonTx(tx, moving));
    const result = { count: 0, skipped: [] };
    for (const r of found) {
      if ((r.componentId ?? null) === next) continue; // degismiyor: dokunulmaz
      try {
        await updateRequirementItem(req, pid, r.id, { componentId: next });
        result.count += 1;
      } catch (e) {
        if (!e?.status || e.status >= 500) throw e;
        result.skipped.push({
          id: r.id,
          textId: r.text_id,
          code: typeof e.code === 'string' ? e.code : 'INVALID_VALUE',
          message: e.message,
          ...(e.holder ? { holder: e.holder } : {}),
        });
      }
    }
    if (result.count) await cascade(pid);
    await audit(pid, {
      action: 'UPDATE',
      entityType: 'component',
      entityId: b.componentId || null,
      field: 'componentId',
      message: b.componentId
        ? `${result.count} gereksinim bileşene bağlandı.`
        : `${result.count} gereksinimin bileşen bağlantısı kaldırıldı.`,
      actor: actorOf(req),
    });
    res.json(result);
  }),
);

// Tek seferlik GECIS: bugunku PBS'ten turetilen bilesenleri kalici kayda
// cevirir (idempotent — ikinci calistirma kopya uretmez).
app.post(
  '/api/projects/:pid/components/import-from-pbs',
  permAnyReq('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const result = await importComponentsFromPbs(prisma, pid);
    await audit(pid, {
      action: 'CREATE',
      entityType: 'component',
      message: `Ürün ağacından ${result.created} bileşen içe aktarıldı (${result.linked} gereksinim bağlandı).`,
      actor: actorOf(req),
    });
    res.json(result);
  }),
);

// ===========================================================================
//  PARCA NO (Issue #135) — "Bilesenler" sayfasinin (#129) urun kimligi.
//  Bilesenler PBS agacindan turetildigi icin numara da o dugumun uzerinde
//  (Requirement.partNo) yasar; ayri bir tablo/ekran yoktur.
// ===========================================================================

// Parca No'su olmayan dugumlere numara atar (idempotent). Bilesenler sayfasi
// acildiginda cagirilir: "her bilesene bir numara" kendiliginden saglanir.
app.post(
  '/api/projects/:pid/part-numbers/ensure',
  permAnyReq('write'),
  wrap(async (req, res) => {
    res.json(await ensurePartNumbers(prisma, req.params.pid, actorOf(req)));
  }),
);

// Agac tutarliligi: cakisan/bicimsiz/blok disi numaralar, ayni adli kardesler,
// ustsuz dugum, dongu, derinlik asimi, Parca No'su olmayan bilesen.
app.get(
  '/api/projects/:pid/part-numbers/check',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await checkPartNumbers(prisma, req.params.pid));
  }),
);

// Elle duzenleme. Cakisma veya bicim ihlalinde HICBIR SEY yazilmaz (409/400).
app.patch(
  '/api/projects/:pid/requirements/:id/part-no',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    assertRequirementVisible(req, before);
    await canEntity(req, 'write', 'requirement', before);
    // NOT: `locked` KONTROLU YOK. Parca No gereksinim METNI degil URUN
    // kimligidir; onaylanmis bir kaydin parca numarasi da duzeltilebilmeli
    // ve otomatik atama (ensurePartNumbers) kilitli kayitlari da kapsar.
    const b = req.body || {};
    let row = before;
    if (b.partNo !== undefined) row = await setPartNo(prisma, pid, req.params.id, b.partNo, actorOf(req));
    if (b.partNoBlock !== undefined) {
      row = await setPartNoBlock(prisma, pid, req.params.id, b.partNoBlock, actorOf(req));
    }
    res.json(withAssigneeIds(flatten(row), await getAssigneeIds(prisma, 'requirement', row.id)));
  }),
);

// Parca No bicimi + kok blok adimi — PROJE bazli yapilandirma.
app.get(
  '/api/projects/:pid/part-no-config',
  perm('read'),
  wrap(async (req, res) => {
    const project = await prisma.project.findUnique({ where: { id: req.params.pid } });
    if (!project) throw bad('Proje bulunamadı.', 404);
    res.json(partNoConfigOf(project));
  }),
);

app.put(
  '/api/projects/:pid/part-no-config',
  requirePM,
  wrap(async (req, res) => {
    const b = req.body || {};
    const data = {};
    if (b.format != null) {
      parsePartNoFormat(b.format); // gecersiz bicim => 400, hicbir sey yazilmaz
      data.partNoFormat = String(b.format).trim();
    }
    if (b.blockStep != null) {
      const step = Number(b.blockStep);
      if (!Number.isInteger(step) || step <= 0)
        throw bad('Blok adımı pozitif bir tam sayı olmalıdır.', 400, 'INVALID_PART_NO_BLOCK_STEP');
      data.partNoBlockStep = step;
    }
    if (Object.keys(data).length === 0) throw bad('Güncellenecek ayar yok.', 400, 'PART_NO_CONFIG_EMPTY');
    const project = await prisma.project.update({ where: { id: req.params.pid }, data });
    await audit(req.params.pid, {
      action: 'UPDATE',
      entityType: 'project',
      entityId: project.id,
      field: 'partNoConfig',
      newValue: `${project.partNoFormat} / ${project.partNoBlockStep}`,
      message: `Parça No ayarları güncellendi: ${project.partNoFormat} (blok adımı ${project.partNoBlockStep}).`,
      actor: actorOf(req),
    });
    res.json(partNoConfigOf(project));
  }),
);

// ===========================================================================
//  SOL MENU DUZENI (nav) — proje bazli gruplar + sayfa yerlesimi (Issue #9/6)
//  Okuma herkese acik; degisiklikler yalnizca PM'e (requirePM). Kullanici
//  YALNIZCA gruplama yapar — sayfa anahtarlari sabittir (navDefaults.js).
// ===========================================================================
app.get(
  '/api/projects/:pid/nav',
  wrap(async (req, res) => {
    res.json(await getNavLayout(prisma, req.params.pid));
  }),
);

// Duzenlemeye baslarken varsayilan duzeni DB'ye yazar (idempotent) — boylece
// varsayilan gruplar da id kazanir ve hedef olarak secilebilir.
app.post(
  '/api/projects/:pid/nav/materialize',
  requirePM,
  wrap(async (req, res) => {
    res.json(await ensureNavMaterialized(prisma, req.params.pid));
  }),
);

app.post(
  '/api/projects/:pid/nav/groups',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const group = await createNavGroup(prisma, pid, req.body?.name);
    await audit(pid, {
      action: 'CREATE',
      entityType: 'nav-group',
      entityId: group.id,
      message: `Menü grubu eklendi: "${group.name}".`,
    });
    res.status(201).json(group);
  }),
);

// ===========================================================================
//  ATTRIBUTE DEFINITIONS (modular oznitelikler — Requirement/TestCase JSONB
//  `attributes` alaninin semasini tanimlar; Priority ve DAL Level dahil her
//  proje icin dinamik olarak eklenip/duzenlenip/silinebilir).
// ===========================================================================
app.get(
  '/api/projects/:pid/attributes',
  perm('read'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const where = { projectId: pid };
    if (req.query.entityType) where.entityType = { in: [req.query.entityType, 'both'] };
    const rows = await prisma.attributeDefinition.findMany({
      where,
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    res.json(rows);
  }),
);

app.post(
  '/api/projects/:pid/attributes',
  perm('manage_fields'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const payload = normalizeDefinitionInput(req.body);
    await assertDefinitionKeyFree(prisma, pid, payload.key);
    const row = await prisma.attributeDefinition.create({ data: { projectId: pid, ...payload, system: false } });
    await audit(pid, {
      action: 'ATTRIBUTE_CREATE',
      entityType: 'attribute',
      entityId: row.id,
      message: `Yeni öznitelik tanımlandı: "${row.label}" (${row.entityType}).`,
    });
    res.status(201).json(row);
  }),
);

app.patch(
  '/api/projects/:pid/nav/groups/:id',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const group = await updateNavGroup(prisma, pid, req.params.id, req.body || {});
    await audit(pid, {
      action: 'UPDATE',
      entityType: 'nav-group',
      entityId: group.id,
      message: `Menü grubu güncellendi: "${group.name}".`,
    });
    res.json(group);
  }),
);

app.delete(
  '/api/projects/:pid/nav/groups/:id',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const result = await deleteNavGroup(prisma, pid, req.params.id);
    await audit(pid, {
      action: 'DELETE',
      entityType: 'nav-group',
      entityId: req.params.id,
      message: `Menü grubu silindi. ${result.movedToUngrouped} sayfa grupsuz düzeye taşındı.`,
    });
    res.json(result);
  }),
);

// Sayfa ekleme: gruba yeni bir menu ogesi (sabit temel tip + istege bagli
// ozel ad ve Alan filtresi). Ayni tipten birden fazla sayfa eklenebilir.
app.post(
  '/api/projects/:pid/nav/items',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    const item = await createNavItem(prisma, pid, {
      groupId: b.groupId ?? null,
      pageKey: b.pageKey,
      label: b.label,
      fieldFilter: b.fieldFilter,
      typeFilter: b.typeFilter,
    });
    await audit(pid, {
      action: 'CREATE',
      entityType: 'nav-item',
      entityId: item.id,
      message: `Menü sayfası eklendi: "${item.label || item.pageKey}".`,
    });
    res.status(201).json(item);
  }),
);

app.patch(
  '/api/projects/:pid/nav/items/:id',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const item = await updateNavItem(prisma, pid, req.params.id, req.body || {});
    await audit(pid, {
      action: 'UPDATE',
      entityType: 'nav-item',
      entityId: item.id,
      message: `Menü öğesi güncellendi: "${item.label || item.pageKey}".`,
    });
    res.json(item);
  }),
);

// Menuden kaldirir; gereksinim/test VERILERINE dokunmaz.
app.delete(
  '/api/projects/:pid/nav/items/:id',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const result = await deleteNavItem(prisma, pid, req.params.id);
    await audit(pid, {
      action: 'DELETE',
      entityType: 'nav-item',
      entityId: req.params.id,
      message: `Menü öğesi kaldırıldı: "${result.pageKey}". Sayfa verileri korundu.`,
    });
    res.json(result);
  }),
);

app.patch(
  '/api/projects/:pid/attributes/:id',
  perm('manage_fields'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.attributeDefinition.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Öznitelik bulunamadı.', 404, 'NOT_FOUND');
    // key/entityType/dataType degistirilemez — mevcut veriyle tutarliligi bozar.
    // Yalnizca goruntu/kural alanlari duzenlenebilir.
    const b = req.body || {};
    const data = {};
    if (b.label != null) data.label = String(b.label).trim() || before.label;
    if (b.required != null) data.required = Boolean(b.required);
    if (b.order != null && Number.isFinite(Number(b.order))) data.order = Number(b.order);
    if (b.defaultValue !== undefined)
      data.defaultValue =
        b.defaultValue === '' || b.defaultValue === null
          ? null
          : Array.isArray(b.defaultValue)
            ? JSON.stringify(b.defaultValue)
            : String(b.defaultValue);
    if (before.dataType === 'select' && Array.isArray(b.options)) {
      const options = b.options
        .map((o) => {
          if (typeof o === 'string') return { value: o.trim(), label: o.trim() };
          const value = String(o?.value ?? '').trim();
          const optLabel = String(o?.label ?? value).trim();
          return value ? { value, label: optLabel || value } : null;
        })
        .filter(Boolean);
      if (options.length === 0)
        throw bad('Seçim türündeki öznitelik için en az bir seçenek ekleyin.', 400, 'INVALID_FIELD');
      data.options = options;
    }
    // K2-F1 (REQ-32): varsayilan deger SONUCTAKI tanima (secenekler) gore POST ile ayni kuralla denetlenir.
    // Secenekler degisip varsayilan gonderilmediyse ve saklanan varsayilan artik gecersizse acik 400.
    const nextDefault = data.defaultValue !== undefined ? data.defaultValue : before.defaultValue;
    if (nextDefault != null && (data.defaultValue !== undefined || data.options)) {
      try {
        coerceValue(
          {
            label: data.label ?? before.label,
            dataType: before.dataType,
            options: data.options ?? before.options,
            multiple: before.multiple,
          },
          nextDefault,
        );
      } catch (e) {
        // Hata kodu oznitelik kod kumesinden (ATTRIBUTE_ERROR_CODES) yanitta gorunur.
        const fail = (msg, attributeCode) => Object.assign(new Error(msg), { status: 400, attributeCode });
        if (data.defaultValue !== undefined)
          throw fail(`Varsayılan değer geçersiz: ${e.message}`, 'INVALID_ATTRIBUTE_DEFINITION');
        throw fail(
          `Seçenekler değişti; kayıtlı varsayılan değer (${nextDefault}) artık geçerli değil. Varsayılanı temizleyin ya da yeni seçeneklerden birini verin.`,
          'ATTRIBUTE_DEFAULT_INVALID',
        );
      }
    }
    const row = await prisma.attributeDefinition.update({ where: { id: req.params.id }, data });
    await audit(pid, {
      action: 'ATTRIBUTE_UPDATE',
      entityType: 'attribute',
      entityId: row.id,
      message: `Öznitelik güncellendi: "${row.label}".`,
    });
    res.json(row);
  }),
);

app.delete(
  '/api/projects/:pid/attributes/:id',
  perm('manage_fields'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.attributeDefinition.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Öznitelik bulunamadı.', 404, 'NOT_FOUND');
    if (before.system)
      throw bad('Yerleşik öznitelikler (Priority, DAL Level) silinemez.', 403, 'BUILTIN_ATTRIBUTE_DELETE_DENIED');
    const reason = requireReason(req);
    await prisma.attributeDefinition.delete({ where: { id: req.params.id } });
    await audit(pid, {
      action: 'ATTRIBUTE_DELETE',
      entityType: 'attribute',
      entityId: req.params.id,
      message: `Öznitelik silindi: "${before.label}".`,
      reason,
      actor: actorOf(req),
    });
    res.json({ ok: true });
  }),
);

// ===========================================================================
//  KAYITLI GORUNUMLER (saved views) — filtre + sutun + satir duzeni
//  Kullanici bazli kalici gorunumler; proje geneli (paylasilan) gorunumler
//  scope='project' ile modellenir ve yalnizca PM tarafindan yonetilir.
//  Bkz. src/views.js.
// ===========================================================================
const viewCtx = (req) => ({
  projectId: req.params.pid,
  userId: req.auth?.userId || null,
  // Faz 0: proje geneli gorunumleri bu projenin LIDERI yonetir.
  isPM: isProjectLead(req),
});

app.get(
  '/api/projects/:pid/views',
  wrap(async (req, res) => {
    const { projectId, userId } = viewCtx(req);
    if (!userId) throw bad('Geçersiz kimlik.', 401);
    res.json(await listViews(prisma, projectId, userId, req.query.navKey));
  }),
);

app.post(
  '/api/projects/:pid/views',
  wrap(async (req, res) => {
    const ctx = viewCtx(req);
    if (!ctx.userId) throw bad('Geçersiz kimlik.', 401);
    const view = await createView(prisma, { ...ctx, navKey: req.body?.navKey, body: req.body });
    await audit(ctx.projectId, {
      action: 'VIEW_CREATE',
      entityType: 'view',
      entityId: view.id,
      message: `Görünüm kaydedildi: "${view.name}" (${view.navKey}).`,
      actor: actorOf(req),
    });
    res.status(201).json(view);
  }),
);

app.patch(
  '/api/projects/:pid/views/:id',
  wrap(async (req, res) => {
    const ctx = viewCtx(req);
    if (!ctx.userId) throw bad('Geçersiz kimlik.', 401);
    const view = await updateView(prisma, { ...ctx, id: req.params.id, body: req.body });
    await audit(ctx.projectId, {
      action: 'VIEW_UPDATE',
      entityType: 'view',
      entityId: view.id,
      message: `Görünüm güncellendi: "${view.name}" (${view.navKey}).`,
      actor: actorOf(req),
    });
    res.json(view);
  }),
);

// Varsayilan gorunum: sayfa acildiginda otomatik secilen. Ayni sahip+sayfa
// icin en fazla bir tane olur (bkz. views.js setDefaultView).
app.post(
  '/api/projects/:pid/views/:id/default',
  wrap(async (req, res) => {
    const ctx = viewCtx(req);
    if (!ctx.userId) throw bad('Geçersiz kimlik.', 401);
    const view = await setDefaultView(prisma, { ...ctx, id: req.params.id });
    await audit(ctx.projectId, {
      action: 'VIEW_DEFAULT',
      entityType: 'view',
      entityId: view.id,
      message: `Varsayılan görünüm: "${view.name}" (${view.navKey}).`,
      actor: actorOf(req),
    });
    res.json(view);
  }),
);

app.delete(
  '/api/projects/:pid/views/:id',
  wrap(async (req, res) => {
    const ctx = viewCtx(req);
    if (!ctx.userId) throw bad('Geçersiz kimlik.', 401);
    const before = await loadWritable(prisma, { ...ctx, id: req.params.id });
    await deleteView(prisma, { ...ctx, id: req.params.id });
    await audit(ctx.projectId, {
      action: 'VIEW_DELETE',
      entityType: 'view',
      entityId: before.id,
      message: `Görünüm silindi: "${before.name}" (${before.navKey}).`,
      actor: actorOf(req),
    });
    res.json({ ok: true });
  }),
);

// ===========================================================================
//  REQUIREMENTS
// ===========================================================================
// Faz 0 (Y-2): gereksinim satirina supheli sayaclari eklenir (dogrulama
// hesabi DEGISMEZ; yalniz "yeniden gozden gecirilmeli" gostergesi):
//   suspect.fromChildren : alt gereksinime giden Satisfies, ALT degisti
//                          (degisiklik yukari yayildi) -> suspectUp
//   suspect.fromParent   : ustten gelen Satisfies, UST degisti
//   suspect.verifies     : teste giden supheli Verifies (durum zaten In Review)
//   needsReview          : fromChildren + fromParent > 0
// Yalniz bu satirlarin supheli baglari, tek toplu ham SQL ile okunur.
async function withSuspectCounts(pid, rows, req) {
  if (!rows?.length) return rows;
  // Adim 12 guvenlik duzeltmesi: yalniz okuyanin gorebildigi uclara giden supheli baglar
  // (queryRoutes.visibleSuspectCounts; /query satirlari ve GET /suspects counts ile ayni kural).
  const counts = await visibleSuspectCounts(
    req,
    pid,
    rows.map((r) => r.id),
  );
  return rows.map((r) => {
    const c = counts.get(r.id) || { fromChildren: 0, fromParent: 0, verifies: 0, linked: 0 };
    return {
      ...r,
      suspect: c,
      suspectUp: c.fromChildren,
      needsReview: c.fromChildren + c.fromParent + c.linked > 0,
    };
  });
}

app.get(
  '/api/projects/:pid/requirements',
  perm('read'),
  wrap(async (req, res) => {
    const base = {
      projectId: req.params.pid,
      ...clearanceFilter(req),
      ...(await readTypeFilter(req, 'requirement', req.query.type)),
    };
    // PERF-07: ?limit&cursor&q&status&approvalStatus&assignee&component (opt-in).
    const extra = [
      ...entityFilters(req, { component: true }),
      textSearch(req.query.q, ['text_id', 'title', 'description']),
    ].filter(Boolean);
    res.json(
      await listRows(req, res, {
        model: 'requirement',
        where: extra.length ? allOf([base, ...extra]) : base,
        keys: [
          ['text_id', 'asc'],
          ['id', 'asc'],
        ],
        legacyOrderBy: { text_id: 'asc' },
        map: async (rows) =>
          withSuspectCounts(req.params.pid, await withAssigneeIdsAll(prisma, 'requirement', flattenAll(rows)), req),
      }),
    );
  }),
);

app.post(
  '/api/projects/:pid/requirements',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    if (!b.type) throw bad('Gereksinim türü zorunludur.', 400, 'INVALID_FIELD');
    if (!currentModel().isCreatableType('requirement', b.type))
      throw bad('Geçersiz gereksinim türü.', 400, 'INVALID_FIELD');
    await canEntity(req, 'add_requirement', 'requirement', b);
    assertStrings(b, ['title', 'description', 'field']);
    const unplacedId = b.documentId ? null : await resolveTextId(pid, b.text_id, b.type, false);
    const defs = await listDefs(prisma, pid, 'requirement');
    const attributes = validateAndMergeAttributes(defs, extractAttributeInput(b), {}, { isCreate: true });
    const { sourceLevel = 1, ...source } = await resolveSource(pid, b);
    // Coklu atama: gonderilmediyse bos liste (yeni kayit, onceki atama yok).
    const assigneeIds = (await assigneeIdsFrom(b, pid)) ?? [];
    // Yeni gereksinim: durum daima 'In Review' (henuz bagli test yok, kilitli).
    // ABAC (#87): ust (parentId) belirtilmisse seviye ustten miras alinir;
    // kullanici kendi seviyesinden yuksek bir seviyeye gereksinim olusturamaz.
    const userLevel = req.auth?.clearanceLevel ?? 1;
    const parentId = b.parentId ? String(b.parentId).trim() : null;
    let clearanceLevel = b.clearanceLevel != null ? Number(b.clearanceLevel) : null;
    let parentRow = null;
    if (parentId) {
      const parent = await prisma.requirement.findUnique({ where: { id: parentId } });
      if (!parent || parent.projectId !== pid) throw bad('Üst gereksinim bulunamadı.', 404, 'PARENT_MISSING');
      assertRequirementVisible(req, parent);
      // K13 (REQ-07): agac tip kurali POST'ta da zorlanir (onceden yalniz move'da).
      const check = validateParentType({ type: b.type }, parent);
      if (!check.ok) throw Object.assign(bad(check.error), { code: 'INVALID_PARENT_TYPE' });
      // REQ-27: kilitli (onaylanmis) ustun altina yeni cocuk yalniz PM ekler.
      if (parent.locked && !(await isRequestPM(req)))
        throw Object.assign(
          bad(`Üst gereksinim "${parent.text_id}" onaylandı ve kilitli. Altına gereksinim eklenemez.`, 403),
          { code: 'LOCKED_PARENT' },
        );
      clearanceLevel = parent.clearanceLevel; // miras
      parentRow = parent;
    }
    if (clearanceLevel == null) clearanceLevel = 1;
    // Issue #102: gereksinim seviyesi de 1..5 araliginda olmali (miras dahil).
    if (!isValidClearanceLevel(clearanceLevel))
      throw bad('clearanceLevel 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
    if (clearanceLevel > userLevel)
      throw bad('Bu seviyede gereksinim oluşturamazsınız.', 403, 'REQUIREMENT_CLEARANCE_DENIED');
    // Kaynak dokuman gereksinimden DAHA GIZLI olamaz: alinti ve dosya adi
    // gereksinimle birlikte okunur, dusuk seviyeli kullaniciya sizardi.
    if (sourceLevel > clearanceLevel)
      throw bad(
        `Kaynak belge daha gizli. Gereksinim seviyesi en az ${sourceLevel} olmalıdır.`,
        400,
        'SOURCE_CLEARANCE_REQUIRED',
      );
    // Issue #135: yeni dugum eklenir eklenmez Parca No alir (ustun blogundan
    // siradaki bos numara). Numara uretilemezse (blok dolu / bicim bozuk)
    // gereksinim yine de olusur — numarasi sonra `part-numbers/ensure` ile
    // tamamlanir; urun kimligi yuzunden gereksinim kaybedilmez.
    const project = await prisma.project.findUnique({ where: { id: pid } });
    let partNo;
    try {
      partNo = await allocatePartNo(prisma, pid, parentId, project);
    } catch {
      partNo = null;
    }
    // Issue #138: gereksinim, ELLE tanimlanmis bir bilesene baglanabilir.
    // Bag zorunlu degildir; verilmisse ayni projeye ait olmalidir (IDOR).
    const componentId = await resolveComponentId(pid, b.componentId);
    // Faz 1: planlanan dogrulama yontemi (T/A/D/I) ve istege bagli belge yeri.
    const plannedVerificationMethod = normalizePlannedMethod(b.plannedVerificationMethod) ?? null;
    const placement = await resolvePlacement(req, pid, b);
    // A2: yazar istemciden ALINMAZ — oturumdaki kullanicinin adi.
    const author = await authorNameOf(req);
    const actor = actorOf(req);
    // Asama 6: ic atif / kutuphane gorseli dogrulamasi (yeni hedefler gorunur olmali).
    const richDescription = await prepareRichText(prisma, pid, cleanRichText((b.description || '').trim()), {
      perms: await userPermissions(prisma, req),
      clearanceLevel,
    });
    // A4: kayit + atama + CREATE/PARTNO/ASSIGN audit'leri TEK transaction.
    const row = await projectTx(pid, async (tx) => {
      let text_id = unplacedId;
      if (placement) {
        const doc = await loadDocumentForWrite(pid, placement.doc.id, req, tx);
        const ids = await nextTdk28Ids(tx, pid, doc, { group: b.tdk28Group });
        if (ids && validateClientTextId(b.text_id)) throw bad('TDK 28 numarasını sistem verir.', 400, 'TDK28_INVALID');
        text_id = ids?.[0] ?? (await resolveTextId(pid, b.text_id, b.type, false, tx));
      }
      const created = await tx.requirement.create({
        data: {
          projectId: pid,
          text_id,
          partNo,
          componentId,
          title: (b.title || '').trim(),
          description: richDescription,
          type: b.type,
          field: b.field || null,
          status: STATUS.IN_REVIEW,
          attributes,
          author,
          relatedDocuments: normalizeDocuments(b.relatedDocuments),
          parentId,
          clearanceLevel,
          plannedVerificationMethod,
          ...source,
        },
      });
      const out = assigneeIds.length > 0 ? await setAssignees(tx, 'requirement', created.id, assigneeIds) : created;
      if (placement) {
        await placeRequirementTx(tx, pid, placement, created, actor);
        // Belge haritasi: belgenin belge baglari icin madde kurallari (yeni tip girmis olabilir).
        await ensureRulesAfterPlacementTx(tx, req, pid, placement.doc.id);
      }
      await audit(
        pid,
        {
          action: 'CREATE',
          entityType: 'requirement',
          entityId: out.id,
          textId: out.text_id,
          actor,
          message: source.sourceDocumentId
            ? `Yeni gereksinim: "${labelOf(out)}" (${out.type}) — kaynak: "${source.sourceDocumentName}".`
            : `Yeni gereksinim: "${labelOf(out)}" (${out.type}).`,
        },
        tx,
      );
      // Issue #135: atanan Parca No'nun audit izi. Kara liste (partNo.js
      // usedPartNos) bu satiri okur — kayit SILINSE BILE numara audit'te kalir
      // ve bir daha uretilmez.
      if (out.partNo) {
        await audit(
          pid,
          {
            action: 'PARTNO_ASSIGN',
            entityType: 'requirement',
            entityId: out.id,
            textId: out.partNo,
            field: PART_NO_AUDIT_FIELD,
            newValue: out.partNo,
            message: `Parça No atandı: ${out.partNo} (${out.text_id}).`,
            actor,
          },
          tx,
        );
      }
      await logAssignment(pid, { entity: 'requirement', row: out, before: [], after: assigneeIds, actor }, tx);
      // K13: agac ustu == birincil Satisfies bagi (ayni tx, LINK audit'i).
      if (parentRow) await ensurePrimaryLinkTx(tx, pid, out, { actor, parent: parentRow });
      return out;
    });
    res.status(201).json(withAssigneeIds(flatten(row), assigneeIds));
  }),
);

// Toplu gereksinim olusturma (belge maddelerinden): bkz. bulkRequirements.js.
// Sabit yol, parametreli "/:id" yollarindan ONCE tanimlanir.
app.post(
  '/api/projects/:pid/requirements/bulk',
  wrap(async (req, res) => {
    const out = await bulkCreateRequirements(
      {
        prisma,
        projectTx,
        canEntity,
        isRequestPM,
        authorNameOf,
        actorOf,
        audit,
        assertRequirementVisible,
        isValidClearanceLevel,
      },
      req,
      req.params.pid,
      req.body,
    );
    res.status(201).json(out);
  }),
);

// PBS agaci (Issue #9 / Adim 2): lazy-load cocuk sorgusu + ust-zincir.
// Sabit path'ler ("/tree") parametreli "/:id" route'undan ONCE tanimlanmali,
// yoksa Express "tree"yi :id olarak yakalar.
app.get(
  '/api/projects/:pid/requirements/tree',
  perm('read'),
  wrap(async (req, res) => {
    const parentId = req.query.parentId ? String(req.query.parentId).trim() : null;
    const items = await getTreeChildren(
      req.params.pid,
      parentId,
      req.auth?.clearanceLevel,
      await readTypes(req, 'requirement'),
    );
    res.json({ items });
  }),
);

app.get(
  '/api/projects/:pid/requirements/:id/ancestors',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const target = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!target || target.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    assertRequirementVisible(req, target);
    await canEntity(req, 'read', 'requirement', target);
    const path = await getTreeAncestorPath(
      pid,
      req.params.id,
      req.auth?.clearanceLevel,
      await readTypes(req, 'requirement'),
    );
    if (!path) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    res.json({ path });
  }),
);

app.get(
  '/api/projects/:pid/requirements/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const row = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!row || row.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    assertRequirementVisible(req, row);
    await canEntity(req, 'read', 'requirement', row);
    const [one] = await withSuspectCounts(
      pid,
      [withAssigneeIds(flatten(row), await getAssigneeIds(prisma, 'requirement', row.id))],
      req,
    );
    // Faz 1: duzenleme kilidi + belgedeki yeri.
    const node = await prisma.documentNode.findFirst({
      where: { requirementId: row.id },
      select: { id: true, documentId: true, document: { select: { code: true, title: true } } },
    });
    res.json({
      ...one,
      editLock: await editLockOf(prisma, 'requirement', row.id),
      documentPlacement: node
        ? { documentId: node.documentId, nodeId: node.id, code: node.document.code, title: node.document.title }
        : null,
    });
  }),
);

// Faz 2 (IP-2.4): gereksinim guncellemesinin TEK yolu. PUT /requirements/:id
// ve degisiklik onerisinin kabulu (proposals.js, itemUpdaters.js) bu fonksiyondan
// gecer: ayni dogrulama, onay kilidi, duzenleme kilidi (423), iyimser surum,
// gecmis (oneri kimligiyle), oy sifirlama (APPROVAL_RESET), supheli isaretleme
// ve ayni transaction'da denetim. opts.tx verilirse cagiranin transaction'inda
// calisir; cagiran commit SONRASI post()'u (kaskad) cagirir.
// Yalnız üst maddesi değişen kayıt. Sürükleyerek taşımayla (/move) aynı kural uygulanır.
const MOVE_FIELDS = ['parentId', 'expectedVersion', 'changeNote', 'reason'];
const isMoveOnly = (b) => b.parentId !== undefined && Object.keys(b).every((k) => MOVE_FIELDS.includes(k));

async function updateRequirementItem(req, pid, id, b, opts = {}) {
  const db = opts.tx ?? prisma;
  const before = await db.requirement.findUnique({ where: { id } });
  if (!before || before.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404);
  assertRequirementVisible(req, before);
  // 07-belge-onayi: rol izni ya da maddenin belgesindeki duzenleme hakki (ekleyici).
  const via = await withItemDocumentGrant(
    req,
    pid,
    'requirement',
    before.id,
    () => canEntity(req, 'write', 'requirement', before),
    db,
    isMoveOnly(b) ? () => assertQdmsItemMove(db, pid, before.id, req) : undefined,
  );
  if (via === 'grant')
    assertGrantContentOnly(b, {
      parentId: before.parentId,
      assigneeIds: b.assigneeIds !== undefined ? await getAssigneeIds(db, 'requirement', before.id) : [],
      clearanceLevel: before.clearanceLevel,
    });
  if (before.locked)
    throw bad('Bu gereksinim onaylandı ve kilitli. Düzenlemek için önce PM kilidi açmalıdır.', 403, 'APPROVAL_LOCKED');
  assertStrings(b, ['title', 'description', 'field']);
  // REQ-25 (Asama 5): tip PUT ile degistirilemez — farkli tip sessizce yok
  // sayilmaz, 400 doner (ayni tipin gonderilmesi sorun degildir).
  if (b.type !== undefined && b.type !== null && b.type !== before.type)
    throw bad('Gereksinim türü değiştirilemez. Yeni türde kayıt oluşturup bağlantıyı taşıyın.');
  const data = {};
  for (const k of ['title', 'description', 'field']) {
    if (b[k] != null) data[k] = b[k].trim();
  }
  // REQ-25: alan (disiplin) null / bos metinle temizlenebilir.
  if (b.field === null || data.field === '') data.field = null;
  if (data.description != null)
    data.description = await prepareRichText(db, pid, cleanRichText(data.description), {
      previousHtml: before.description,
      perms: await userPermissions(db, req),
      clearanceLevel: Math.max(before.clearanceLevel || 1, Number(b.clearanceLevel) || 0),
    });
  if (b.relatedDocuments != null) data.relatedDocuments = normalizeDocuments(b.relatedDocuments);
  // Issue #138: bilesen bagi. null gonderilirse bag kaldirilir; alan hic
  // gonderilmediyse dokunulmaz.
  if (b.componentId !== undefined) data.componentId = await resolveComponentId(pid, b.componentId);
  // Faz 1: planlanan dogrulama yontemi (icerik sayilmaz: surum/denetim, gecmis yok).
  if (b.plannedVerificationMethod !== undefined)
    data.plannedVerificationMethod = normalizePlannedMethod(b.plannedVerificationMethod);
  // 7a: musteri revizyonu ice alimi kaynak capasini (sourceQuote vb.) AYNI guncellemede yazar
  // (yalniz icerik de degisiyorsa; capa tek basina surum artirmaz).
  const extraData = opts.extraData && typeof opts.extraData === 'object' ? opts.extraData : null;
  const attrInput = extractAttributeInput(b);
  const attrDefs = Object.keys(attrInput).length > 0 ? await listDefs(db, pid, 'requirement') : null;
  // On dogrulama (400'ler transaction'dan once); asil birlestirme tx icinde.
  if (attrDefs) validateAndMergeAttributes(attrDefs, attrInput, before.attributes || {});
  // Atama: alan gonderilmediyse dokunulmaz; bos gonderilirse kaldirilir.
  // Icerik degisimi SAYILMAZ (history/suspect tetiklemez) — sorumlunun
  // degismesi gereksinimin METNINI degistirmez.
  const nextAssigneeIds = await assigneeIdsFrom(b, pid);
  const prevAssigneeIds = await getAssigneeIds(db, 'requirement', before.id);
  // K13: agac ustu PUT ile de degistirilebilir (move ile ayni kurallar:
  // tip, dongu, gizlilik mirasi, birincil Satisfies bagi + LINK/UNLINK/MOVE).
  // Alan gonderilmediyse dokunulmaz.
  const nextParentId = b.parentId === undefined ? undefined : b.parentId === '' ? null : b.parentId;
  if (nextParentId !== undefined && nextParentId !== null && typeof nextParentId !== 'string')
    throw bad('parentId metin olmalıdır.');
  // Issue #57: yalnizca ICERIK alanlari (title/description/field + attributes
  // icindeki priority/dal_level) degistiginde history + suspect tetiklenir.
  // Status/approvalStatus/locked/updatedAt otomatik cascade tarafindan
  // dogrudan yazilir (PUT'a ugramaz) — bu yuzden burada tetiklenmezler.
  const expectedVersion = expectedVersionOf(b);
  const changeNote = optionalChangeNote(b);
  const actor = actorOf(req);
  const isPM = nextParentId !== undefined ? await isRequestPM(req) : false;
  // Faz 3: degisiklik talebi baglantisi ve "anlami degistirmeyen duzeltme".
  const cosmetic = await cosmeticFlagOf(req, b);
  const changeRequestId = opts.changeRequestId ?? b.changeRequestId;
  let contentChangedOut = false;
  // Kilit + surum + kopyalama + UPDATE + AuditLog tek $transaction.
  // REQ-10: `before` satir kilidi (FOR UPDATE) altinda TRANSACTION ICINDE
  // yeniden okunur; esz. PUT'larda history hep gercek onceki durumu saklar.
  const run = async (tx) => {
    const cur = await lockRow(tx, 'Requirement', 'requirement', before.id);
    if (cur.locked)
      throw bad(
        'Bu gereksinim onaylandı ve kilitli. Düzenlemek için önce PM kilidi açmalıdır.',
        403,
        'APPROVAL_LOCKED',
      );
    // Faz 1: baskasinin duzenleme kilidi (editLock) varsa 423 ITEM_LOCKED.
    await assertEditable(tx, 'requirement', cur.id, req.auth.userId);
    if (expectedVersion !== undefined && expectedVersion !== cur.version) throw versionConflict(cur.version);
    if (attrDefs) data.attributes = validateAndMergeAttributes(attrDefs, attrInput, cur.attributes || {});
    await applyTextIdChange(tx, req, pid, b, cur, data, 'requirement');
    const diff = fieldDiff(cur, data, [
      'text_id',
      'title',
      'description',
      'field',
      'relatedDocuments',
      'componentId',
      'plannedVerificationMethod',
    ]);
    let updated = cur;
    if (diff) {
      // Issue #57: yalnizca ICERIK alanlari (title/description/field + attributes
      // icindeki priority/dal_level) degistiginde history + suspect tetiklenir.
      const contentChanged = data.text_id !== undefined || contentFieldsChanged(cur, data);
      contentChangedOut = contentChanged;
      // 5b: onay disi icerik kilitleyen yasam dongusu durumu (orn. Gecersiz) -> 409 WORKFLOW_LOCKED.
      if (contentChanged)
        await assertWorkflowAllowsEditTx(tx, pid, 'requirement', cur, { req, next: { ...cur, ...data } });
      // Asama 6 kalanlari: proje politikasi changeNoteRequired (400 CHANGE_NOTE_REQUIRED).
      if (contentChanged) await assertChangeNoteTx(tx, pid, 'requirement', cur.id, changeNote, opts);
      else await assertItemReviewReasonTx(tx, [cur.id], changeNote);
      // Faz 3 (IP-3.5): talep kapisi (changeRequestId / changeRequiresRequest).
      const crGate = await changeRequestGateTx(tx, req, pid, 'requirement', cur.id, {
        changeRequestId,
        extendScope: b.extendScope === true || opts.extendScope === true,
        autoLink:
          opts.autoLink ?? (contentChanged && !cosmetic && !opts.versionSource && opts.revertedFromVersion == null),
      });
      // TRC-02: icerik degisince verilmis oylar gecersizlesir.
      const resetCount = contentChanged ? await resetVotes(tx, pid, 'requirement', cur.id) : 0;
      // 5a: surum kaydinin ust verisi (tetikleyici ItemVersion'a yazar).
      await setVersionMeta(tx, {
        itemId: cur.id,
        actor,
        note: changeNote,
        proposalId: opts.proposalId ?? null,
        revertedFromVersion: opts.revertedFromVersion ?? null,
        source: versionSourceOf(opts),
        changeRequestId: crGate?.cr?.id ?? null,
        cosmetic: cosmetic && contentChanged,
      });
      await tx.requirement.updateMany({
        where: { id: cur.id, version: cur.version },
        data: {
          ...data,
          ...(extraData || {}),
          version: { increment: 1 },
          ...(contentChanged ? { approvalStatus: 'Pending', locked: false } : {}),
        },
      });
      updated = await tx.requirement.findUnique({ where: { id: cur.id } });
      const auditRow = await audit(
        pid,
        {
          action: 'UPDATE',
          entityType: 'requirement',
          entityId: updated.id,
          textId: updated.text_id,
          actor,
          field: diff.field,
          oldValue: diff.oldValue,
          newValue: diff.newValue,
          message: `Gereksinim güncellendi (${diff.fields.join(', ')}): "${labelOf(updated)}".${opts.proposalLabel ? ` (${opts.proposalLabel})` : ''}${crGate && !crGate.auto && !opts.protectedProvenance ? ` (${crGate.cr.code})` : ''}${cosmetic && contentChanged ? ' (anlamı değiştirmeyen düzeltme)' : ''}`,
          ...(changeNote ? { reason: changeNote } : {}),
        },
        tx,
      );
      if (resetCount > 0) await auditApprovalReset(tx, pid, 'requirement', updated, resetCount, actor);
      await markTargetImplementedTx(tx, req, crGate, { version: updated.version });
      if (cosmetic && contentChanged)
        await audit(
          pid,
          {
            action: 'CHANGE_COSMETIC',
            entityType: 'requirement',
            entityId: updated.id,
            textId: updated.text_id,
            actor,
            field: diff.field,
            newValue: String(updated.version),
            message: `Anlamı değiştirmeyen düzeltme (şüpheli yayılımı yapılmadı): "${labelOf(updated)}" v${updated.version}.`,
          },
          tx,
        );
      if (contentChanged) {
        // SCD Type 4: degisiklik ONCESI durum, versiyon numarasiyla saklanir.
        await tx.requirementHistory.create({
          data: {
            projectId: pid,
            requirementId: updated.id,
            version: await nextHistoryVersion(tx, updated.id),
            text_id: cur.text_id,
            title: cur.title,
            description: cur.description,
            type: cur.type,
            field: cur.field,
            status: cur.status,
            approvalStatus: cur.approvalStatus,
            locked: cur.locked,
            attributes: cur.attributes || {},
            author: cur.author,
            relatedDocuments: cur.relatedDocuments,
            changedAt: new Date(),
            changedBy: actor,
            changeProposalId: opts.proposalId ?? null,
            auditLogId: auditRow.id,
          },
        });
        // Supheli: asagi (alt gereksinimlere Satisfies + testlere Verifies,
        // suspectFromSource) VE Faz 0 (Y-2) yukari (ust gereksinimden gelen
        // Satisfies, suspectFromTarget) — ust "yeniden gozden gecirilmeli".
        // K1: yalnız biçim değiştiyse bağ şüpheli olmaz.
        if (await suspectContentChangedTx(tx, 'requirement', cur, data))
          await markSuspectForContentChange(tx, pid, [updated.id], 'requirement', {
            actor,
            changeRequestId: crGate?.cr?.id ?? null,
            cosmetic,
            fromVersion: cur.version,
            toVersion: updated.version,
            code: updated.text_id,
          });
        // CMS köprüsü: "İlgili dokümanlar"daki her CMS dokümanı için güncelleme bildirimi kuyruğa (aynı işlem).
        await enqueueDocumentUpdatesTx(tx, {
          pid,
          before: cur,
          updated,
          actor,
          changeNote,
          fields: diff.fields,
          cosmetic,
        });
      }
      // Faz 2: baska yoldan degisen alanin acik onerileri gecersizlesir (superseded);
      // izleyenlere bildirim.
      await afterItemChangeTx(tx, req, pid, 'requirement', updated, { contentChanged, fields: diff.fields, opts });
    }
    if (nextParentId !== undefined && (nextParentId ?? null) !== (updated.parentId ?? null)) {
      updated = (await setParentTx(tx, pid, updated.id, nextParentId, { actor, allowLockedParent: isPM })).row;
    }
    // Değişmeyen atama yeniden yazılmaz: gönderilmiş dokümanda gereksiz yere gerekçe istenirdi.
    const curAssigneeIds = nextAssigneeIds === undefined ? [] : await getAssigneeIds(tx, 'requirement', cur.id);
    if (nextAssigneeIds !== undefined && !sameAssignees(curAssigneeIds, nextAssigneeIds)) {
      await assertItemReviewReasonTx(tx, [cur.id], changeNote);
      updated = await setAssignees(tx, 'requirement', updated.id, nextAssigneeIds);
      await logAssignment(
        pid,
        { entity: 'requirement', row: updated, before: curAssigneeIds, after: nextAssigneeIds, actor },
        tx,
      );
    }
    if (b.releaseLock === true) await releaseEditLock(tx, 'requirement', updated.id, req.auth.userId);
    return updated;
  };
  const row = opts.tx ? await run(opts.tx) : await projectTx(pid, run);
  // TRC-12: icerik degisimi Verifies baglarini supheli yapar; supheli bag
  // dogrulama sayilmadigi icin durum ("Dogrulandi") yeniden hesaplanir.
  const post = async () => {
    if (row.version !== before.version) await cascade(pid);
  };
  if (!opts.tx) await post();
  return {
    row,
    before,
    changed: row.version !== before.version,
    contentChanged: contentChangedOut,
    post,
    assigneeIds: nextAssigneeIds ?? prevAssigneeIds,
  };
}
registerItemUpdater('requirement', updateRequirementItem);

app.put(
  '/api/projects/:pid/requirements/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { row, changed, assigneeIds } = await updateRequirementItem(req, pid, req.params.id, req.body || {});
    const fresh = changed ? await prisma.requirement.findUnique({ where: { id: row.id } }) : row;
    res.json(withAssigneeIds(flatten(fresh ?? row), assigneeIds));
  }),
);

// Issue #57: gereksinimin versiyon gecmisi (SCD Type 4) — salt okunur.
//  GET /api/projects/:pid/requirements/:id/history
app.get(
  '/api/projects/:pid/requirements/:id/history',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const row = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!row || row.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    await canEntity(req, 'read', 'requirement', row);
    const history = await prisma.requirementHistory.findMany({
      where: { projectId: pid, requirementId: req.params.id },
      orderBy: { version: 'desc' },
    });
    await maskVersionSources(prisma, pid, history);
    // Issue #97: Personnel listesi frontend'de artik yok; aktor (changedBy =
    // User UUID) adini sunucu tarafi cozer ve changedByName olarak ekler.
    // AUTH-19: silinmis kullanici mezar tasindan cozulur.
    const names = await resolveActorNames(
      prisma,
      history.map((h) => h.changedBy),
    );
    // O-4: degisiklik notu, gecmis satirinin bagli oldugu UPDATE audit satirinin `reason`'idir
    // (sema degismez; audit okumasi istek kapsamli istemciden gectigi icin gizlilik suzulur).
    const auditIds = history.map((h) => h.auditLogId).filter(Boolean);
    const noteRows = auditIds.length
      ? await prisma.auditLog.findMany({
          where: { id: { in: auditIds }, projectId: pid },
          select: { id: true, reason: true },
        })
      : [];
    const noteOf = new Map(noteRows.map((a) => [a.id, a.reason || null]));
    res.json(
      flattenAll(history).map((h) => ({
        ...h,
        changedByName: names.get(h.changedBy)?.name || null,
        changeNote: noteOf.get(h.auditLogId) ?? null,
      })),
    );
  }),
);

// Issue #57: bir gereksinimin TUM supheli baglarini temizle (yalnizca approve
//  izni olanlar; islem AuditLog'a yazilir).
app.post(
  '/api/projects/:pid/requirements/:id/clear-suspect',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    await assertApprovePermission(req, pid, 'requirement', before);
    // REQ-14 / DOM-05: gerekce zorunlu (audit'e yazilir).
    const reason = requireReason(req, { label: 'Şüpheli bağlantıyı temizleme gerekçesi' });
    const r = await prisma.$transaction(async (tx) => {
      // Gereksinimin GIDEN baglari (alt Satisfies + Verifies): ust gereksinim
      // sahibi, hem kendi degisikliginden (kaynak) hem alttan gelen
      // degisiklikten (hedef, Faz 0 Y-2) dogan supheliligi gozden gecirip temizler.
      const m = currentModel();
      const types = [...new Set([...m.suspectSourceTypes, ...m.suspectTargetTypes])];
      const where = { projectId: pid, fromId: before.id, isSuspect: true, type: { in: types } };
      const rows = await tx.traceabilityLink.findMany({
        where,
        select: { id: true, isSuspect: true, suspectFromSource: true, suspectFromTarget: true },
      });
      const cleared = await tx.traceabilityLink.updateMany({ where, data: SUSPECT_CLEARED });
      // Faz 3: temizlenen baglarin acik nedenleri kapanir (cozum + gerekce).
      await closeCausesForLinksTx(
        tx,
        pid,
        rows.map((l) => l.id),
        { resolution: clearResolutionOf(req), reason, actor: actorOf(req) },
      );
      const dirs = { source: 0, target: 0, both: 0 };
      for (const l of rows) dirs[suspectDirection(l)] += 1;
      await audit(
        pid,
        {
          action: 'SUSPECT_CLEAR',
          entityType: 'requirement',
          entityId: before.id,
          textId: before.text_id,
          actor: actorOf(req),
          reason,
          field: 'suspectDirection',
          oldValue: JSON.stringify(dirs),
          message: `Şüpheli bağlantılar temizlendi (toplam ${cleared.count}, kaynak ${dirs.source}, hedef ${dirs.target}, iki yön ${dirs.both}): "${labelOf(before)}".`,
        },
        tx,
      );
      return cleared;
    });
    // TRC-12: temizlenen Verifies baglari yeniden dogrulama sayilir -> kaskad.
    await cascade(pid);
    res.json({ ok: true, cleared: r.count });
  }),
);

app.delete(
  '/api/projects/:pid/requirements/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    await canEntity(req, 'delete', 'requirement', before);
    await assertQdmsItemEdit(prisma, pid, 'requirement', before.id, req);
    if (before.locked) throw bad('Bu gereksinim onaylandı ve kilitli. Silinemez.', 403, 'APPROVAL_LOCKED');
    await assertEditable(prisma, 'requirement', before.id, req.auth.userId);
    const policy = childPolicyOf(req);
    const result = await deleteRequirementsTx(pid, [before], policy, req, (r) =>
      r.id === before.id ? `Gereksinim silindi: "${labelOf(before)}".` : null,
    );
    await cascade(pid);
    res.json({ ok: true, ...result });
  }),
);

app.post(
  '/api/projects/:pid/requirements/batch-delete',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    if (Array.isArray(req.body?.ids))
      await assertEditableMany(
        prisma,
        'requirement',
        req.body.ids.filter((x) => typeof x === 'string'),
        req.auth.userId,
      );
    const r = await batchDelete(pid, 'requirement', req.body?.ids, 'requirement', req);
    await cascade(pid);
    res.json({ ok: true, ...r });
  }),
);

// Issue #120: secili gereksinimlere TOPLU kisi atama.
//  POST /api/projects/:pid/requirements/batch-assign
//  govde: { ids: [...], assigneeIds: [...], mode: 'add'|'replace'|'remove' }
//  Atama gereksinimin METNINI degistirmez: history/suspect tetiklenmez
//  (tek tek PUT ile ayni kural, bkz. contentFieldsChanged).
app.post(
  '/api/projects/:pid/requirements/batch-assign',
  wrap(async (req, res) => {
    res.json(await batchAssign(req, req.params.pid, 'requirement', req.body));
  }),
);

// --- PBS agaci yapisal islemleri (Issue #9 / Adim 3) -------------------------
//  Tasima/bolme/birlestirme atomik transaction icinde (treeOps.js); dongusel
//  tasima ve tip uyumsuzlugu 400 doner; text_id'ler asla bozulmaz/yeniden
//  kullanilmaz.
app.patch(
  '/api/projects/:pid/requirements/:id/move',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const newParentId = req.body?.parentId ?? null;
    if (newParentId !== null && typeof newParentId !== 'string')
      throw bad('parentId metin olmalıdır.', 400, 'INVALID_FIELD');
    const actor = actorOf(req);
    // ABAC (#87): tasinan gereksinim + yeni ust, kullanicinin gorebildigi
    // bir seviyede olmali; tasima sonrasi yeni usten seviye miras alinir.
    const source = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!source || source.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    assertRequirementVisible(req, source);
    await canEntity(req, 'write', 'requirement', source);
    if (newParentId) {
      const parent = await prisma.requirement.findUnique({ where: { id: newParentId } });
      if (!parent || parent.projectId !== pid) throw bad('Üst gereksinim bulunamadı.', 404, 'PARENT_MISSING');
      assertRequirementVisible(req, parent);
    }
    // K13: hiyerarsi.js setParentTx — yalniz ESKI birincil bagi tasir (ikincil
    // Satisfies baglari korunur), LINK/UNLINK/MOVE audit'leri ayni tx'te.
    const allowLockedParent = await isRequestPM(req);
    const result = await projectTx(pid, (tx) =>
      setParentTx(tx, pid, req.params.id, newParentId, { actor, allowLockedParent }),
    );
    res.json(result.row);
  }),
);

// K13: hiyerarsi tutarlilik raporu (yalniz gorunen kayitlar) ve PM icin
// belirsiz olmayan onarimlarin uygulanmasi (scripts/reconcile-hierarchy.mjs
// ile ayni mantik; tek transaction, LINK/MOVE audit'li, idempotent).
app.get(
  '/api/projects/:pid/hierarchy/check',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await checkHierarchy(prisma, req.params.pid));
  }),
);

app.post(
  '/api/projects/:pid/hierarchy/reconcile',
  wrap(async (req, res) => {
    if (!(await isRequestPM(req)))
      throw bad('Hiyerarşiyi yalnızca Proje Yürütücüsü uzlaştırabilir.', 403, 'PROJECT_LEAD_REQUIRED');
    const pid = req.params.pid;
    const result = await projectTx(pid, (tx) => reconcileHierarchyTx(tx, pid, { actor: actorOf(req) }));
    res.json(result);
  }),
);

app.post(
  '/api/projects/:pid/requirements/:id/split',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const actor = actorOf(req);
    // Bolme: orijinal guncellenir (write) + ayni tipte YENI kayitlar (add_requirement).
    const original = await prisma.requirement.findUnique({
      where: { id: req.params.id },
      select: { projectId: true, type: true },
    });
    if (!original || original.projectId !== pid) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    await canEntity(req, 'write', 'requirement', original);
    await canEntity(req, 'add_requirement', 'requirement', original);
    if (!scopeReason()) await projectTx(pid, (tx) => assertItemReviewReasonTx(tx, [req.params.id]));
    const result = await splitRequirement(prisma, pid, req.params.id, req.body?.newTitles, actor, {
      authorName: await authorNameOf(req),
    });
    res.status(201).json(result);
  }),
);

app.post(
  '/api/projects/:pid/requirements/merge',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const actor = actorOf(req);
    if (req.body?.ids !== undefined && !Array.isArray(req.body.ids))
      throw bad('ids alanı bir dizi olmalıdır.', 400, 'INVALID_FIELD');
    // Birlestirme: emilen kayitlar silinir (delete) + hayatta kalan guncellenir (write).
    if (Array.isArray(req.body?.ids) && req.body.ids.length > 0) {
      const rows = await prisma.requirement.findMany({
        where: { projectId: pid, id: { in: req.body.ids.map(String) } },
        select: { type: true },
        distinct: ['type'],
      });
      await assertRowsPermission(req, 'delete', 'requirement', rows);
      await assertRowsPermission(req, 'write', 'requirement', rows);
    }
    // A5: birlestirme emilen kayitlari SILER — gerekce zorunlu.
    const reason = requireReason(req);
    const survivor = await mergeRequirements(prisma, pid, req.body?.ids, actor, { reason, userId: req.auth.userId });
    res.json(survivor);
  }),
);

// ===========================================================================
//  TEST CASES
// ===========================================================================
app.get(
  '/api/projects/:pid/testcases',
  perm('read'),
  wrap(async (req, res) => {
    const base = { projectId: req.params.pid, ...(await readTypeFilter(req, 'testcase', req.query.type)) };
    const extra = [...entityFilters(req), textSearch(req.query.q, ['text_id', 'title', 'description'])].filter(Boolean);
    res.json(
      await listRows(req, res, {
        model: 'testCase',
        where: extra.length ? allOf([base, ...extra]) : base,
        keys: [
          ['text_id', 'asc'],
          ['id', 'asc'],
        ],
        legacyOrderBy: { text_id: 'asc' },
        map: (rows) => withAssigneeIdsAll(prisma, 'testcase', flattenAll(rows)),
      }),
    );
  }),
);

async function prepareNewTest(db, req, body, clearanceLevel) {
  const pid = req.params.pid;
  const defs = await listDefs(db, pid, 'testcase');
  // Test senaryolarinda oznitelikler bos birakilabilir (zorunlu degil); yalnizca
  // gonderilenler dogrulanir, bos birakilanlar null kalir.
  const attrInput = extractAttributeInput(body);
  const attributes = validateAndMergeAttributes(
    withTadDefs(defs, attrInput).map((d) => ({ ...d, required: false })),
    attrInput,
    {},
    { isCreate: false },
  );
  const assigneeIds = (await resolveAssigneeIds(db, pid, body)) ?? [];
  const author = await authorNameOf(req, db);
  const richDescription = await prepareRichText(db, pid, cleanRichText((body.description || '').trim()), {
    perms: await userPermissions(db, req),
    clearanceLevel,
  });
  return { attributes, assigneeIds, author, richDescription };
}

app.post(
  '/api/projects/:pid/testcases',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    if (!b.type) throw bad('Test türü zorunludur.', 400, 'INVALID_FIELD');
    if (!currentModel().isCreatableType('test', b.type)) throw bad('Geçersiz test türü.', 400, 'INVALID_TYPE');
    await canEntity(req, 'add_test', 'testcase', b);
    assertStrings(b, ['title', 'description']);
    const clearanceLevel = b.clearanceLevel == null ? 1 : Number(b.clearanceLevel);
    if (!isValidClearanceLevel(clearanceLevel))
      throw bad('clearanceLevel 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
    if (clearanceLevel > (req.auth?.clearanceLevel ?? 1))
      throw bad('Bu gizlilik seviyesinde test oluşturamazsınız.', 403);
    // K7: test TANIMI (adimlar/beklenen sonuclar, on kosullar, yontem).
    const definition = normalizeTestDefinition(b);
    const source = testDraftSourceFrom(b);
    const textId = source ? null : await resolveTextId(pid, b.text_id, b.type, true);
    // Alan/oncelik/dal artik ELLE girilir; bir gereksinime baglanmak bu
    // degerleri OTOMATIK doldurmaz (bir test coklu gereksinim dogrular).
    // Test SONUCU (status/verificationStatus) client'tan alinmaz: her yeni
    // test 'Not Run' ('In Review') baslar; hukmu YALNIZ kosum kaydi
    // (POST /testcases/:id/runs) belirler — onay oylari hukum uretmez (K7).
    const prepared = source ? null : await prepareNewTest(prisma, req, b, clearanceLevel);
    const actor = actorOf(req);
    const create = async (tx, scoped) => {
      const { attributes, assigneeIds, author, richDescription } =
        prepared ?? (await prepareNewTest(tx, scoped, b, clearanceLevel));
      const content = { ...definition, attributes };
      await prepareTadText(tx, scoped, pid, content, clearanceLevel);
      const text_id = textId ?? (await resolveTextId(pid, b.text_id, b.type, true, tx));
      const created = await tx.testCase.create({
        data: {
          projectId: pid,
          clearanceLevel,
          text_id,
          title: (b.title || '').trim(),
          description: richDescription,
          type: b.type,
          field: b.field || null,
          ...content,
          status: STATUS.IN_REVIEW,
          verificationStatus: 'Not Run',
          author,
        },
      });
      const out = assigneeIds.length > 0 ? await setAssignees(tx, 'testcase', created.id, assigneeIds) : created;
      await audit(
        pid,
        {
          action: 'CREATE',
          entityType: 'testcase',
          entityId: out.id,
          textId: out.text_id,
          actor,
          message: `Yeni test senaryosu: "${labelOf(out)}" (${out.type}).`,
        },
        tx,
      );
      await logAssignment(pid, { entity: 'testcase', row: out, before: [], after: assigneeIds, actor }, tx);
      return { row: out, assigneeIds };
    };
    const { row, assigneeIds } = await projectTx(pid, (tx) =>
      source
        ? withTestDraftSource(tx, req, source, b.type, clearanceLevel, (scoped) => create(tx, scoped))
        : create(tx, req),
    );
    res.status(201).json(withAssigneeIds(flatten(row), assigneeIds));
  }),
);

// REQ-12: tekil test senaryosu okuma (liste disinda kayit bazli GET yoktu).
app.get(
  '/api/projects/:pid/testcases/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const row = await prisma.testCase.findUnique({ where: { id: req.params.id } });
    if (!row || row.projectId !== pid) throw bad('Test senaryosu bulunamadı.', 404, 'NOT_FOUND');
    await canEntity(req, 'read', 'testcase', row);
    const node = await prisma.documentNode.findFirst({
      where: { testCaseId: row.id },
      select: { id: true, documentId: true, document: { select: { code: true, title: true } } },
    });
    res.json({
      ...withAssigneeIds(flatten(row), await getAssigneeIds(prisma, 'testcase', row.id)),
      editLock: await editLockOf(prisma, 'testcase', row.id),
      documentPlacement: node
        ? { documentId: node.documentId, nodeId: node.id, code: node.document.code, title: node.document.title }
        : null,
    });
  }),
);

// Faz 2 (IP-2.4): test guncellemesinin TEK yolu (PUT ve oneri kabulu); bkz.
// updateRequirementItem.
async function assertTestUpdateAccess(db, req, pid, before, b) {
  const via = await withItemDocumentGrant(
    req,
    pid,
    'testcase',
    before.id,
    () => assertPermission(db, req, pid, 'write', componentKeyOf('testcase', before.type)),
    db,
  );
  if (via === 'grant')
    assertGrantContentOnly(b, {
      parentId: b.parentId === '' ? null : (b.parentId ?? null), // testin ust maddesi yok: alan yok sayilir
      assigneeIds: b.assigneeIds !== undefined ? await getAssigneeIds(db, 'testcase', before.id) : [],
      clearanceLevel: before.clearanceLevel,
    });
}

async function updateTestCaseItem(req, pid, id, b, opts = {}) {
  // A document revision already owns a transaction and may have moved the
  // placement. Read its current state using that same connection.
  const db = opts.tx ?? prisma;
  const before = await db.testCase.findUnique({ where: { id } });
  if (!before || before.projectId !== pid) throw bad('Test bulunamadı.', 404);
  await assertTestUpdateAccess(db, req, pid, before, b);
  if (before.locked)
    throw bad(
      'Bu test onaylandı ve kilitli. Düzenlemek için önce Proje Yürütücüsü kilidi açmalıdır.',
      403,
      'APPROVAL_LOCKED',
    );
  assertStrings(b, ['title', 'description']);
  const data = {};
  for (const k of ['title', 'description']) if (b[k] != null) data[k] = b[k].trim();
  if (data.description != null)
    data.description = await prepareRichText(db, pid, cleanRichText(data.description), {
      previousHtml: before.description,
      perms: await userPermissions(db, req),
      clearanceLevel: Math.max(before.clearanceLevel || 1, Number(b.clearanceLevel) || 0),
    });
  if (b.field !== undefined) data.field = b.field === null ? null : String(b.field).trim() || null;
  // K7: test TANIM alanlari (icerik — oylari sifirlar, kosumlari bayatlatir).
  Object.assign(data, normalizeTestDefinition(b));
  // Oznitelikler (Priority, DAL Level, ozel alanlar) elle duzenlenebilir (bagdan bagimsiz).
  const attrInput = extractAttributeInput(b);
  const attrDefs =
    Object.keys(attrInput).length > 0
      ? withTadDefs(await listDefs(db, pid, 'testcase'), attrInput).map((d) => ({ ...d, required: false }))
      : null;
  if (attrDefs) validateAndMergeAttributes(attrDefs, attrInput, before.attributes || {});
  // Atama: alan gonderilmediyse dokunulmaz, bos gonderilirse kaldirilir.
  const nextAssigneeIds = await resolveAssigneeIds(db, pid, b);
  const prevAssigneeIds = await getAssigneeIds(db, 'testcase', before.id);
  const expectedVersion = expectedVersionOf(b);
  const changeNote = optionalChangeNote(b);
  const actor = actorOf(req);
  const cosmetic = await cosmeticFlagOf(req, b);
  const changeRequestId = opts.changeRequestId ?? b.changeRequestId;
  let contentChanged = false;
  // Only a direct test edit carries picker intent. Import/revision callers
  // explicitly opt into additive resolution after placement.
  const tadEdit = opts.tadEdit && hasTadLinkInput(b);
  let linksChanged = false;
  // Test SONUCU (status/verificationStatus) bu route'tan degistirilemez —
  // yalniz kosum kaydindan turetilir (K7, POST /testcases/:id/runs).
  // K8 + A4: surum kontrolu, guncelleme ve audit TEK transaction.
  const write = async (tx, scoped) => {
    const cur = await lockRow(tx, 'TestCase', 'testcase', before.id);
    if (tadEdit) await assertTestUpdateAccess(tx, scoped, pid, cur, b);
    if (cur.locked)
      throw bad(
        'Bu test onaylandı ve kilitli. Düzenlemek için önce Proje Yürütücüsü kilidi açmalıdır.',
        403,
        'APPROVAL_LOCKED',
      );
    await assertEditable(tx, 'testcase', cur.id, scoped.auth.userId);
    const version = expectedVersion ?? (tadEdit ? before.version : undefined);
    if (version !== undefined && version !== cur.version) throw versionConflict(cur.version);
    if (attrDefs) data.attributes = validateAndMergeAttributes(attrDefs, attrInput, cur.attributes || {});
    await prepareTadText(tx, scoped, pid, data, cur.clearanceLevel ?? 1, cur);
    // Remove only against the pre-edit snapshot. New links must not inherit
    // suspect flags from the content change being saved in this same edit.
    const finishLinks = tadEdit ? await prepareTadUpdateTx(tx, scoped, pid, cur, b, data.attributes) : null;
    await applyTextIdChange(tx, scoped, pid, b, cur, data, 'testcase');
    const diff = fieldDiff(cur, data, ['text_id', 'title', 'description', 'field', ...TEST_DEFINITION_FIELDS]);
    let updated = cur;
    if (diff) {
      // TRC-02 + K7: test icin icerik = title/description + tanim alanlari
      // (preconditions, verificationMethod, steps).
      contentChanged =
        data.text_id !== undefined ||
        TEST_CONTENT_FIELDS.some((k) => data[k] !== undefined && !sameValue(data[k], cur[k]));
      if (data.attributes && !sameValue(tadValues(cur.attributes), tadValues(data.attributes))) contentChanged = true;
      if (contentChanged)
        await assertWorkflowAllowsEditTx(tx, pid, 'testcase', cur, { req: scoped, next: { ...cur, ...data } });
      if (contentChanged) await assertChangeNoteTx(tx, pid, 'testcase', cur.id, changeNote, opts);
      else await assertItemReviewReasonTx(tx, [cur.id], changeNote);
      const crGate = await changeRequestGateTx(tx, scoped, pid, 'testcase', cur.id, {
        changeRequestId,
        extendScope: b.extendScope === true || opts.extendScope === true,
        autoLink:
          opts.autoLink ?? (contentChanged && !cosmetic && !opts.versionSource && opts.revertedFromVersion == null),
      });
      const resetCount = contentChanged ? await resetVotes(tx, pid, 'testcase', cur.id) : 0;
      await setVersionMeta(tx, {
        itemId: cur.id,
        actor,
        note: changeNote,
        proposalId: opts.proposalId ?? null,
        revertedFromVersion: opts.revertedFromVersion ?? null,
        source: versionSourceOf(opts),
        changeRequestId: crGate?.cr?.id ?? null,
        cosmetic: cosmetic && contentChanged,
      });
      await tx.testCase.updateMany({
        where: { id: cur.id, version: cur.version },
        data: {
          ...data,
          version: { increment: 1 },
          // K7: onay sifirlamasi DOGRULAMA hukmune dokunmaz; hukum kaskadda
          // kosumlardan (icerik parmak izi) yeniden hesaplanir.
          ...(resetCount > 0 ? { approvalStatus: 'Pending', locked: false } : {}),
        },
      });
      updated = await tx.testCase.findUnique({ where: { id: cur.id } });
      await audit(
        pid,
        {
          action: 'UPDATE',
          entityType: 'testcase',
          entityId: updated.id,
          textId: updated.text_id,
          actor,
          field: diff.field,
          oldValue: diff.oldValue,
          newValue: diff.newValue,
          message: `Test güncellendi (${diff.fields.join(', ')}): "${labelOf(updated)}".${opts.proposalLabel ? ` (${opts.proposalLabel})` : ''}`,
          ...(changeNote ? { reason: changeNote } : {}),
        },
        tx,
      );
      if (resetCount > 0) await auditApprovalReset(tx, pid, 'testcase', updated, resetCount, actor);
      await markTargetImplementedTx(tx, scoped, crGate, { version: updated.version });
      if (cosmetic && contentChanged)
        await audit(
          pid,
          {
            action: 'CHANGE_COSMETIC',
            entityType: 'testcase',
            entityId: updated.id,
            textId: updated.text_id,
            actor,
            field: diff.field,
            newValue: String(updated.version),
            message: `Anlamı değiştirmeyen düzeltme (şüpheli bağlantı yayılımı yapılmadı): "${labelOf(updated)}" v${updated.version}.`,
          },
          tx,
        );
      // Faz 0 (Y-2): test TANIMI degisince bu testi dogrulayan Verifies
      // baglari supheli (suspectFromTarget) -> gereksinim "Dogrulandi" kalmaz.
      if (contentChanged && (await suspectContentChangedTx(tx, 'testcase', cur, data)))
        await markSuspectForContentChange(tx, pid, [updated.id], 'testcase', {
          actor,
          changeRequestId: crGate?.cr?.id ?? null,
          cosmetic,
          fromVersion: cur.version,
          toVersion: updated.version,
          code: updated.text_id,
        });
      await afterItemChangeTx(tx, scoped, pid, 'testcase', updated, { contentChanged, fields: diff.fields, opts });
    }
    const curAssigneeIds = nextAssigneeIds === undefined ? [] : await getAssigneeIds(tx, 'testcase', cur.id);
    if (nextAssigneeIds !== undefined && !sameAssignees(curAssigneeIds, nextAssigneeIds)) {
      await assertItemReviewReasonTx(tx, [cur.id], changeNote);
      updated = await setAssignees(tx, 'testcase', updated.id, nextAssigneeIds);
      await logAssignment(
        pid,
        { entity: 'testcase', row: updated, before: curAssigneeIds, after: nextAssigneeIds, actor },
        tx,
      );
    }
    if (finishLinks) {
      await finishLinks();
      linksChanged = true;
      updated = await tx.testCase.findUniqueOrThrow({ where: { id: cur.id } });
    }
    if (b.releaseLock === true) await releaseEditLock(tx, 'testcase', updated.id, req.auth.userId);
    return updated;
  };
  const run = (tx) => (tadEdit ? withTadWriteScope(tx, req, pid, (fresh) => write(tx, fresh)) : write(tx, req));
  const row = opts.tx ? await run(opts.tx) : await projectTx(pid, run);
  // K7: icerik degistiyse eski kosumlar bayatlar -> test hukmu ve bagli
  // gereksinimlerin durumu toplu yeniden hesaplanir.
  const post = async () => {
    if (!contentChanged || linksChanged) return; // Link changes already cascaded in the transaction.
    await cascade(pid);
    const fresh = await prisma.testCase.findUnique({ where: { id: row.id } });
    if (fresh) Object.assign(row, { status: fresh.status, verificationStatus: fresh.verificationStatus });
  };
  if (!opts.tx) await post();
  return {
    row,
    before,
    changed: linksChanged || row.version !== before.version,
    contentChanged,
    post,
    assigneeIds: nextAssigneeIds ?? prevAssigneeIds,
  };
}
registerItemUpdater('testcase', updateTestCaseItem);

app.get(
  '/api/projects/:pid/tad-requirements',
  perm('read'),
  wrap(async (req, res) => {
    // The version, map, existing links and removal tokens describe one snapshot.
    const picker = await prisma.$transaction((tx) => listTadRequirements(tx, req, req.params.pid), {
      isolationLevel: 'RepeatableRead',
    });
    res.set('Cache-Control', 'no-store').json(picker);
  }),
);

app.put(
  '/api/projects/:pid/testcases/:id',
  wrap(async (req, res) => {
    const { row, assigneeIds } = await updateTestCaseItem(req, req.params.pid, req.params.id, req.body || {}, {
      tadEdit: true,
    });
    res.json(withAssigneeIds(flatten(row), assigneeIds));
  }),
);

app.delete(
  '/api/projects/:pid/testcases/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.testCase.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Test bulunamadı.', 404, 'NOT_FOUND');
    await canEntity(req, 'delete', 'testcase', before);
    await assertQdmsItemEdit(prisma, pid, 'testcase', before.id, req);
    if (before.locked) throw bad('Bu test onaylandı ve kilitli. Silinemez.', 403, 'APPROVAL_LOCKED');
    await assertEditable(prisma, 'testcase', before.id, req.auth.userId);
    await deleteEntityTx(pid, 'testcase', before, req, `Test silindi: "${labelOf(before)}".`);
    await cascade(pid);
    res.json({ ok: true });
  }),
);

app.post(
  '/api/projects/:pid/testcases/batch-delete',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    if (Array.isArray(req.body?.ids))
      await assertEditableMany(
        prisma,
        'testcase',
        req.body.ids.filter((x) => typeof x === 'string'),
        req.auth.userId,
      );
    const r = await batchDelete(pid, 'testCase', req.body?.ids, 'testcase', req);
    await cascade(pid);
    res.json({ ok: true, ...r });
  }),
);

// Issue #120: secili test senaryolarina TOPLU kisi atama.
//  POST /api/projects/:pid/testcases/batch-assign
app.post(
  '/api/projects/:pid/testcases/batch-assign',
  wrap(async (req, res) => {
    res.json(await batchAssign(req, req.params.pid, 'testcase', req.body));
  }),
);

// ===========================================================================
//  TEST KOSUMLARI (K7 — TRC-07/08/22, DOM-01)
//  Append-only: yalniz listeleme + olusturma. Kosumu yapan oturum kullanicisi;
//  hukum (verificationStatus) en son GECERLI kosumdan turer, oylardan degil.
// ===========================================================================
async function loadVisibleTest(req) {
  const test = await prisma.testCase.findUnique({ where: { id: req.params.id } });
  if (!test || test.projectId !== req.params.pid) throw bad('Test bulunamadı.', 404, 'NOT_FOUND');
  return test;
}

app.get(
  '/api/projects/:pid/testcases/:id/runs',
  wrap(async (req, res) => {
    const test = await loadVisibleTest(req);
    await canEntity(req, 'read', 'testcase', test);
    res.json(await listRunsOfTest(prisma, req.params.pid, test));
  }),
);

app.post(
  '/api/projects/:pid/testcases/:id/runs',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const test = await loadVisibleTest(req);
    // Faz 3: kosum kaydi = testin bileseninde `execute_test` izni (tanimi
    // degistirmez; kilitli / onayli testte de kaydedilebilir). Rolde anahtar
    // yoksa gecis kurali: `write` (bkz. permissions.permitsExecuteTest).
    await assertExecuteTest(prisma, req, componentKeyOf('testcase', test.type));
    const actor = { id: actorOf(req), name: await authorNameOf(req) };
    const out = await createTestRun({ prisma, pid, testCaseId: test.id, body: req.body, actor, audit });
    // Bagli gereksinimlerin dogrulama durumu (toplu SQL).
    await cascade(pid);
    const fresh = await prisma.testCase.findUnique({ where: { id: test.id } });
    const assigneeIds = await getAssigneeIds(prisma, 'testcase', test.id);
    res.status(201).json({ run: out.run, testCase: withAssigneeIds(flatten(fresh || out.testCase), assigneeIds) });
  }),
);

app.get(
  '/api/projects/:pid/testcases/:id/runs/:runId',
  wrap(async (req, res) => {
    const test = await loadVisibleTest(req);
    await canEntity(req, 'read', 'testcase', test);
    res.json(await getRun(prisma, req.params.pid, test.id, req.params.runId));
  }),
);

// Kosum kayitlari degistirilemez/silinemez: acik 405 (sessiz 404 yerine).
for (const method of ['put', 'patch', 'delete']) {
  app[method]('/api/projects/:pid/testcases/:id/runs/:runId', (_req, res) =>
    res
      .status(405)
      .json({ error: 'Test koşum kayıtları değiştirilemez veya silinemez (append-only).', code: 'TEST_RUN_IMMUTABLE' }),
  );
}

app.get(
  '/api/projects/:pid/testruns',
  perm('read'),
  wrap(async (req, res) => {
    const typeWhere = await readTypeFilter(req, 'testcase');
    const runs = await listProjectRuns(prisma, req.params.pid, {
      typeWhere,
      testCaseId: req.query.testCaseId,
      limit: req.query.limit,
      beforeSeq: req.query.beforeSeq,
    });
    // D17: dolu sayfa -> sonraki sayfanin imleci (son satirin seq'i) basliktadir.
    const take = Math.min(
      Math.max(Number.parseInt(req.query.limit, 10) || TEST_RUN_LIMITS.listDefault, 1),
      TEST_RUN_LIMITS.listMax,
    );
    if (runs.length === take && runs.length) res.set('X-Next-Before-Seq', String(runs[runs.length - 1].seq));
    res.json(runs);
  }),
);

// ===========================================================================
//  GLOSSARY
// ===========================================================================
// REQ-36 (Asama 5): projede ayni terim (buyuk/kucuk harf duyarsiz) iki kez
// canli olamaz -> 409 GLOSSARY_TERM_EXISTS. Cop kutusundaki terim engel olmaz.
app.get(
  '/api/projects/:pid/glossary',
  perm('read'),
  wrap(async (req, res) => {
    const base = { projectId: req.params.pid };
    const search = textSearch(req.query.q, ['term', 'definition', 'text_id']);
    res.json(
      await listRows(req, res, {
        model: 'glossaryTerm',
        where: search ? allOf([base, search]) : base,
        keys: [
          ['term', 'asc'],
          ['id', 'asc'],
        ],
        legacyOrderBy: { term: 'asc' },
      }),
    );
  }),
);

app.post(
  '/api/projects/:pid/glossary',
  perm('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    assertStrings(b, ['term', 'definition']);
    if (!b.term || !b.term.trim()) throw bad('Terim zorunludur.', 400, 'INVALID_FIELD');
    await assertGlossaryTermFree(prisma, pid, b.term.trim());
    const text_id = await resolveTextId(pid, b.text_id, 'glossary', false);
    const author = await authorNameOf(req);
    const row = await projectTx(pid, (tx) =>
      createGlossaryTermTx(tx, req, pid, {
        text_id,
        term: b.term.trim(),
        definition: (b.definition || '').trim(),
        author,
      }),
    );
    res.status(201).json(row);
  }),
);

app.put(
  '/api/projects/:pid/glossary/:id',
  perm('write'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.glossaryTerm.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Terim bulunamadı.', 404, 'NOT_FOUND');
    const b = req.body || {};
    assertStrings(b, ['term', 'definition']);
    const data = {};
    for (const k of ['term', 'definition']) if (b[k] != null) data[k] = b[k].trim();
    // REQ-36 (Asama 5): terim bosaltilamaz.
    if (data.term !== undefined && !data.term) throw bad('Terim boş olamaz.', 400, 'INVALID_FIELD');
    if (data.definition != null) data.definition = cleanRichText(data.definition);
    const row = await projectTx(pid, async (tx) => {
      const cur = await tx.glossaryTerm.findUnique({ where: { id: before.id } });
      if (!cur) throw bad('Terim bulunamadı.', 404, 'NOT_FOUND');
      if (data.term !== undefined) await assertGlossaryTermFree(tx, pid, data.term, cur.id);
      await applyTextIdChange(tx, req, pid, b, cur, data, 'glossary');
      const diff = fieldDiff(cur, data, ['text_id', 'term', 'definition']);
      if (!diff) return cur; // degisiklik yok -> audit yok
      const updated = await tx.glossaryTerm.update({ where: { id: cur.id }, data });
      await audit(
        pid,
        {
          action: 'UPDATE',
          entityType: 'glossary',
          entityId: updated.id,
          textId: updated.text_id,
          actor: actorOf(req),
          field: diff.field,
          oldValue: diff.oldValue,
          newValue: diff.newValue,
          message: `Sözlük terimi güncellendi (${diff.fields.join(', ')}): "${updated.term}".`,
        },
        tx,
      );
      return updated;
    });
    res.json(row);
  }),
);

app.delete(
  '/api/projects/:pid/glossary/:id',
  perm('delete'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.glossaryTerm.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Terim bulunamadı.', 404, 'NOT_FOUND');
    await deleteEntityTx(pid, 'glossary', before, req, `Sözlük terimi silindi: "${before.term}".`);
    res.json({ ok: true });
  }),
);

app.post(
  '/api/projects/:pid/glossary/batch-delete',
  perm('delete'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const r = await batchDelete(pid, 'glossaryTerm', req.body?.ids, 'glossary', req);
    res.json({ ok: true, ...r });
  }),
);

// ===========================================================================
//  COP KUTUSU (K9 — REQ-13/30, TRC-14, DOM-09/10)
//  Silinen gereksinim/test/sozluk terimleri `deletedAt` ile burada bekler;
//  normal yollarda gorunmezler (db.js varsayilan suzgec). Clearance ve `read`
//  bileseni suzgeci aynen uygulanir (gorunmeyen kayit 404).
// ===========================================================================
function trashTypeOf(value) {
  if (typeof value !== 'string' || !Object.hasOwn(TRASH_MODELS, value))
    throw bad('Geçersiz entityType (requirement | testcase | glossary).');
  return value;
}

app.get(
  '/api/projects/:pid/trash',
  perm('read'),
  wrap(async (req, res) => {
    const entityType = trashTypeOf(req.query.entityType ?? 'requirement');
    const typeWhere = entityType === 'glossary' ? {} : await readTypeFilter(req, entityType);
    const base = { projectId: req.params.pid, deletedAt: { not: null }, ...typeWhere };
    const search = textSearch(req.query.q, entityType === 'glossary' ? ['text_id', 'term'] : ['text_id', 'title']);
    // PERF-07: `deletedAt` anahtari en ustte kalmali (db.js canli-suzgec kacisi).
    const result = await listRows(req, res, {
      model: TRASH_MODELS[entityType],
      where: search ? { ...base, AND: search } : base,
      keys: [
        ['deletedAt', 'desc', 'date'],
        ['id', 'desc'],
      ],
      legacyOrderBy: { deletedAt: 'desc' },
      map: (rows) => trashRows(rows, entityType, req),
    });
    res.json(result);
  }),
);

const trashViewer = (req) => ({ userId: req.auth?.userId, level: currentClearance() ?? 1 });

/** Geri yüklenen maddenin dokümandaki yeri. Okuyana kapalı dokümanın yalnız varlığı söylenir. */
async function restoredPlaces(req, pid, entityType, ids) {
  if (entityType === 'glossary' || !ids.length) return () => ({ placement: null, lastDocument: null });
  const { level } = trashViewer(req);
  const placed = await itemDocumentsTx(prisma, ids);
  const documents = placed.size
    ? await prisma.document.findMany({
        where: { projectId: pid, id: { in: [...new Set(placed.values())] } },
        select: { id: true, code: true, title: true },
      })
    : [];
  const byId = new Map(documents.map((d) => [d.id, d]));
  const last = await lastDocuments(prisma, { projectId: pid, itemIds: ids.filter((id) => !placed.has(id)), level });
  return (id) => {
    const doc = byId.get(placed.get(id));
    return {
      placement: doc
        ? { documentId: doc.id, code: doc.code, title: doc.title }
        : placed.has(id)
          ? { hidden: true }
          : null,
      lastDocument: last.get(id) ?? null,
    };
  };
}

async function trashRows(rows, entityType, req) {
  const places = await trashPlacements(
    prisma,
    req.params.pid,
    entityType,
    rows.map((r) => r.id),
    trashViewer(req),
  );
  const userIds = [...new Set(rows.map((r) => r.deletedBy).filter(Boolean))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, (u.name || '').trim() || u.username]));
  return rows.map((r) => ({
    id: r.id,
    entityType,
    text_id: r.text_id,
    title: r.title ?? r.term ?? '',
    // Başlığı olmayan madde metninin başıyla tanınır.
    excerpt: r.title || r.term ? null : richPlainText(r.description).trim().slice(0, 100) || null,
    // Geri yüklemeyi engelleyen neden: 'owner' başkasının dokümanı, 'stage' süreçteki doküman.
    restoreBlock: places.get(r.id)?.block ?? null,
    term: r.term ?? null,
    type: r.type ?? null,
    clearanceLevel: r.clearanceLevel ?? null,
    deletedAt: r.deletedAt,
    deletedBy: r.deletedBy,
    deletedByName: nameOf.get(r.deletedBy) ?? null,
    deleteReason: r.deleteReason,
  }));
}

// Geri yukleme: ilgili bilesende `delete` izni (sozlukte bilesensiz).
app.post(
  '/api/projects/:pid/trash/:entityType/:id/restore',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const entityType = trashTypeOf(req.params.entityType);
    const row = await findDeleted(prisma, pid, entityType, req.params.id);
    if (entityType === 'glossary') await can(req, 'delete');
    else await canEntity(req, 'delete', entityType, row);
    const raw = req.body?.reason;
    const reason = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 500) : null;
    const isPM = await isRequestPM(req);
    // K13: withChildren=true -> childPolicy=cascade ile silinen alt agac da geri gelir.
    const withChildren = req.body?.withChildren === true || req.query?.withChildren === 'true';
    const result = await projectTx(pid, (tx) =>
      restoreTx(tx, pid, entityType, row.id, {
        actor: actorOf(req),
        isPM,
        reason,
        withChildren,
        canRestore: restoreGuard(req, entityType),
      }),
    );
    if (entityType !== 'glossary') await cascade(pid);
    const fresh = await prisma[TRASH_MODELS[entityType]].findUnique({ where: { id: row.id } });
    const placeOf = await restoredPlaces(req, pid, entityType, [row.id]);
    res.json({
      ok: true,
      ...placeOf(row.id),
      entity: entityType === 'glossary' ? fresh : flatten(fresh),
      parentId: result.parentId,
      adoptedParent: result.adoptedParent,
      children: result.children,
      restoredChildren: result.restoredChildren,
      skippedParents: result.skippedParents,
      skippedChildren: result.skippedChildren,
      links: result.links,
      skippedLinks: result.skippedLinks,
      votesReset: result.votesReset,
      // Tur 3 (2): onayli belgedeki blogu kaldirilip belgesiz geri yuklendiyse { documentId, code }.
      unfiledFrom: result.unfiledFrom ?? null,
    });
  }),
);

// Kalici silme: yalniz PM + gerekce; yalniz cop kutusundaki kayit.
app.delete(
  '/api/projects/:pid/trash/:entityType/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const entityType = trashTypeOf(req.params.entityType);
    if (!(await isRequestPM(req)))
      throw bad('Kalıcı silme yalnızca Proje Yürütücüsüne açıktır.', 403, 'PROJECT_LEAD_REQUIRED');
    const reason = requireReason(req);
    // Asama 5: kosum kaydi olan test icin acik onay (409 PURGE_EVIDENCE_REQUIRED).
    const purgeEvidence = req.body?.purgeEvidence === true;
    const result = await projectTx(pid, (tx) =>
      purgeTx(tx, pid, entityType, req.params.id, { actor: actorOf(req), reason, purgeEvidence }),
    );
    res.json({ ok: true, ...result });
  }),
);

// Madde 44: toplu geri yukleme / kalici silme. Her satir AYRI yetki denetimi ve AYRI transaction
// (biri basarisizsa digerleri korunur); sonuc satir satir. Kalici silmede gerekce + yazili onay
// sayisi (confirmCount === items.length) zorunlu. Gereksinim satiri tam proje gizlilik seviyesi ister
// (tekil uclardaki yapisal guard ile ayni kural).
const TRASH_BULK_MAX = 200;

/** Toplu geri yüklemede gerekçe bir kez sorulur: gerekiyorsa hiçbir kayıt yazılmadan tek 400 döner. */
async function assertBulkRestoreReason(req, pid, items) {
  await projectTx(pid, async (tx) => {
    for (const entityType of ['requirement', 'testcase']) {
      const ids = items.filter((i) => i?.entityType === entityType && typeof i.id === 'string').map((i) => i.id);
      const places = await trashPlacements(tx, pid, entityType, ids, trashViewer(req));
      const documents = [...places.values()].filter((p) => !p.block).map((p) => p.documentId);
      for (const documentId of new Set(documents)) await assertReviewReasonTx(tx, documentId);
    }
  });
}

app.post(
  '/api/projects/:pid/trash/bulk',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    if (!['restore', 'purge'].includes(b.action))
      throw bad('action değeri restore veya purge olmalıdır.', 400, 'INVALID_FIELD');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > TRASH_BULK_MAX)
      throw bad(`items 1-${TRASH_BULK_MAX} kayıt içermelidir.`, 400, 'INVALID_FIELD');
    const purge = b.action === 'purge';
    let reason = null;
    if (purge) {
      reason = requireReason(req);
      if (b.confirmCount !== b.items.length)
        return res
          .status(400)
          .json({ error: 'Onay sayısı seçilen kayıt sayısıyla aynı olmalıdır.', code: 'CONFIRM_COUNT_MISMATCH' });
    } else {
      const raw = b.reason;
      reason = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 500) : null;
    }
    const isPM = await isRequestPM(req);
    if (!purge && !isMeaningfulReason(reason)) await assertBulkRestoreReason(req, pid, b.items);
    let fullClearance;
    const results = [];
    let touched = false;
    for (const it of b.items) {
      const entityType = typeof it?.entityType === 'string' ? it.entityType : '';
      const id = typeof it?.id === 'string' ? it.id : '';
      let unfiled = null;
      try {
        trashTypeOf(entityType);
        if (!id) throw bad('Kayıt kimliği eksik.', 400, 'INVALID_FIELD');
        if (entityType === 'requirement') {
          if (fullClearance === undefined)
            fullClearance = await assertFullProjectClearance(prisma, pid).then(
              () => null,
              (e) => e,
            );
          if (fullClearance) throw fullClearance;
        }
        const row = await findDeleted(prisma, pid, entityType, id);
        if (purge) {
          if (!isPM) throw bad('Kalıcı silme yalnızca Proje Yürütücüsüne açıktır.', 403, 'PROJECT_LEAD_REQUIRED');
          await projectTx(pid, (tx) =>
            purgeTx(tx, pid, entityType, row.id, {
              actor: actorOf(req),
              reason,
              purgeEvidence: b.purgeEvidence === true,
            }),
          );
        } else {
          if (entityType === 'glossary') await can(req, 'delete');
          else await canEntity(req, 'delete', entityType, row);
          const r = await projectTx(pid, (tx) =>
            restoreTx(tx, pid, entityType, row.id, {
              actor: actorOf(req),
              isPM,
              reason,
              withChildren: b.withChildren === true,
              canRestore: restoreGuard(req, entityType),
            }),
          );
          unfiled = r?.unfiledFrom ?? null;
        }
        if (entityType !== 'glossary') touched = true;
        results.push({
          entityType,
          id,
          ok: true,
          textId: row.text_id ?? null,
          ...(unfiled ? { unfiledFrom: unfiled } : {}),
        });
      } catch (e) {
        const status = Number.isInteger(e?.status) ? e.status : 500;
        if (status >= 500) logger.error('trash.bulk_row_failed', { requestId: req.id, err: e });
        results.push({
          entityType,
          id,
          ok: false,
          status,
          code: typeof e?.code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(e.code) ? e.code : null,
          error: status >= 500 ? 'Sunucu hatası.' : e?.message || 'Geçersiz istek.',
        });
      }
    }
    if (touched && !purge) await cascade(pid);
    const done = results.filter((r) => r.ok).length;
    for (const entityType of purge ? [] : ['requirement', 'testcase']) {
      const rows = results.filter((r) => r.ok && r.entityType === entityType);
      const placeOf = await restoredPlaces(
        req,
        pid,
        entityType,
        rows.map((r) => r.id),
      );
      for (const row of rows) Object.assign(row, placeOf(row.id));
    }
    res.json({
      ok: done === results.length,
      action: b.action,
      done,
      failed: results.length - done,
      // Dokümanın sahibi ya da aşaması yüzünden atlananlar.
      blocked: results.filter((r) => ['QDMS_OWNER_ONLY', 'QDMS_CONTENT_LOCKED'].includes(r.code)).length,
      results,
    });
  }),
);

// ===========================================================================
//  LINKS (traceability)
// ===========================================================================
app.get(
  '/api/projects/:pid/links',
  perm('read'),
  wrap(async (req, res) => {
    // AUTHZ-02: bagin IKI ucu da okunabilir olmali (read bileseni).
    const hidden = await hiddenEntityIds(req);
    const where = { projectId: req.params.pid };
    if (hidden?.length) Object.assign(where, { fromId: { notIn: hidden }, toId: { notIn: hidden } });
    // PERF-07: ?type&fromId&toId&isSuspect (+ limit/cursor).
    const q = req.query || {};
    const extra = [];
    for (const k of ['type', 'fromId', 'toId']) {
      const v = listParam(q[k]);
      if (v !== undefined) extra.push({ [k]: v });
    }
    if (q.isSuspect === 'true' || q.isSuspect === 'false') extra.push({ isSuspect: q.isSuspect === 'true' });
    res.json(
      await listRows(req, res, {
        model: 'traceabilityLink',
        where: extra.length ? allOf([where, ...extra]) : where,
        keys: [
          ['createdAt', 'asc', 'date'],
          ['id', 'asc'],
        ],
        map: (rows) => withRemoveBlocks(req, rows),
      }),
    );
  }),
);

// Her bağa kaldırmanın neden kapalı olduğu yazılır (linkStage.js removeBlocks), ekran gerekçeyi
// boşuna sormaz. Son karar yine silme isteğinde verilir.
async function withRemoveBlocks(req, rows) {
  if (!rows.length) return rows;
  const pid = req.params.pid;
  const ids = [...new Set(rows.flatMap((l) => [l.fromId, l.toId]))];
  const where = { projectId: pid, id: { in: ids } };
  const [perms, reqs, tests] = await Promise.all([
    userPermissions(prisma, req),
    prisma.requirement.findMany({ where, select: { id: true, type: true, parentId: true } }),
    prisma.testCase.findMany({ where, select: { id: true, type: true } }),
  ]);
  const nodes = new Map([
    ...reqs.map((node) => [node.id, { kind: 'requirement', node }]),
    ...tests.map((node) => [node.id, { kind: 'test', node }]),
  ]);
  const model = currentModel();
  const blocks = await removeBlocks(prisma, req, pid, rows, {
    permitted: (l) => linkPermitted(perms, model.linkType(l.type), nodes.get(l.fromId), nodes.get(l.toId)),
    primaryOf: (l) => l.type === TREE_LINK_TYPE && nodes.get(l.toId)?.node.parentId === l.fromId,
  });
  return rows.map((l) => ({ ...l, removeBlock: blocks.get(l.id) }));
}

// Yardimci: proje icindeki bir id'yi req/test/glossary olarak coz.
async function resolveNode(pid, id, db = prisma) {
  const req = await db.requirement.findUnique({ where: { id } });
  if (req && req.projectId === pid) return { kind: 'requirement', node: req };
  const test = await db.testCase.findUnique({ where: { id } });
  if (test && test.projectId === pid) return { kind: 'test', node: test };
  const glo = await db.glossaryTerm.findUnique({ where: { id } });
  if (glo && glo.projectId === pid) return { kind: 'glossary', node: { ...glo, type: 'Glossary' } };
  return null;
}

// TRC-11: kilitli (onaylanmış) maddeye bağı yalnız Proje Yürütücüsü ekler. Silme ve not
// değiştirme ayrı kuraldadır (linkStage.js).
async function assertLockedLinkAllowed(req, fromR, toR) {
  const locked = [fromR, toR].some((r) => r && r.kind !== 'glossary' && r.node.locked);
  if (locked && !(await isRequestPM(req))) throw bad(LOCKED_ADD_MESSAGE, 403, 'LOCKED_ENDPOINT');
}

// Tek bir bagi kurar (dogrulama + create + Verifies alan/durum senkron + audit).
// Cascade CAGRILMAZ; cagiran taraf toplu islem sonunda bir kez cascade eder.
// idempotent: ayni bag zaten varsa yeniden olusturmaz, mevcut olani doner.
const ALREADY_LINKED = Symbol('alreadyLinked');
// D1: bag duzeyinde istege bagli gerekce.
export const LINK_RATIONALE_MAX = 2000;
function linkRationaleOf(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string') throw bad('rationale metin ya da null olmalıdır.', 400, 'INVALID_FIELD');
  const t = v.trim();
  if (t.length > LINK_RATIONALE_MAX)
    throw bad(`Bağlantı gerekçesi en fazla ${LINK_RATIONALE_MAX} karakter olabilir.`, 400, 'RATIONALE_TOO_LONG');
  return t || null;
}
async function prepareLink(pid, { fromId, toId, type, rationale }, req, db = prisma) {
  if (!fromId || !toId || !type) throw invalidNativeField('fromId, toId ve type alanları zorunludur.');
  const cleanRationale = linkRationaleOf(rationale) ?? null;
  for (const [k, v] of Object.entries({ fromId, toId, type })) assertIdString(v, k);
  assertKnownLinkType(type);

  const fromR = await resolveNode(pid, fromId, db);
  const toR = await resolveNode(pid, toId, db);
  // K9: silinmis (cop kutusundaki) ya da olmayan uc -> 404.
  if (!fromR || !toR) throw bad('Bağlantının bir veya iki ucu bulunamadı.', 404);
  await assertLinkPermission(req, type, fromR, toR);
  await assertLockedLinkAllowed(req, fromR, toR);

  // 1b: kural projenin veri modelinden; hata kodu ve kural govdede (LINK_RULE_FORBIDDEN ...).
  const check = validateLink(fromR.node, toR.node, type, toR.kind, currentModel(), {
    fromKind: fromR.kind,
    forCreate: true,
  });
  if (!check.ok) throw Object.assign(bad(check.error), { code: check.code, extra: { rule: check.rule } });

  // NOT: Bir test artik BIRDEN FAZLA gereksinimi dogrulayabilir (coklu Verifies).
  // Tek-gereksinim kisiti kaldirildi. Ayrica Verifies baginda testin alan/
  // oncelik/dal/sonuc degerleri ARTIK OTOMATIK doldurulmaz; bunlar teste elle
  // girilir (bir test farkli tipte/alanda gereksinimlere baglanabildiginden
  // otomatik kopyalama anlamsizdir).

  // Ayni bag zaten varsa tekrar olusturma (toplu islemde guvenli).
  const dup = await db.traceabilityLink.findFirst({ where: { projectId: pid, fromId, toId, type } });
  return { fromR, toR, dup, rationale: cleanRationale };
}

// A2/A4: createdBy = oturum kullanicisi; bag + LINK audit cagiranin transaction'inda
// (adim 12: toplu bag olusturma ayni yolu tek transaction'da kullanir, linkOps.js).
async function createLinkTx(tx, pid, { fromId, toId, type }, { fromR, toR, rationale = null }, actor) {
  await assertItemReviewReasonTx(tx, [fromId, toId], rationale);
  await assertMapItemLink(tx, pid, fromId, toId, type);
  const link = await tx.traceabilityLink.create({
    data: { projectId: pid, fromId, toId, type, createdBy: actor, rationale },
  });
  await audit(
    pid,
    {
      action: 'LINK',
      entityType: 'link',
      entityId: link.id,
      textId: `${fromR.node.text_id} -> ${toR.node.text_id}`,
      actor,
      message: `Bağlantı kuruldu: ${fromR.node.text_id} «${type}» ${toR.node.text_id}.`,
    },
    tx,
  );
  // K13: ustu olmayan gereksinime tip kurali geregi tek gecerli agac ustu
  // tipinden kurulan Satisfies bagi BIRINCIL olur -> parentId (MOVE audit).
  if (type === TREE_LINK_TYPE && fromR.kind === 'requirement' && toR.kind === 'requirement') {
    const h = await adoptParentFromLinkTx(tx, pid, fromR.node, toR.node, { actor });
    return { ...link, treeParentSet: h.adopted };
  }
  return link;
}

// The caller authorizes both endpoints, supplies the reason and owns the cascade.
// Gönderilmiş dokümanda `reason` yetmez, çünkü çağıranın kendi yazdığı bir açıklama olabilir.
async function removeLinkTx(tx, pid, link, { fromR, toR }, actor, reason, req) {
  await assertLinkEndsOpen(tx, req, pid, [link.fromId, link.toId], 'remove');
  await assertItemReviewReasonTx(tx, [link.fromId, link.toId]);
  const fromText = fromR?.node.text_id || link.fromId;
  const toText = toR?.node.text_id || link.toId;
  const hierarchy = await beforePrimaryLinkRemovalTx(tx, pid, link, {
    actor,
    reason,
    onDetach: (child) => canEntity(req, 'write', 'requirement', child),
  });
  await tx.traceabilityLink.delete({
    where: { id: link.id, projectId: pid, fromId: link.fromId, toId: link.toId, type: link.type },
  });
  await audit(
    pid,
    {
      action: 'UNLINK',
      entityType: 'link',
      entityId: link.id,
      textId: `${fromText} -> ${toText}`,
      message: `Bağlantı kaldırıldı: ${fromText} «${link.type}» ${toText}.`,
      reason,
      actor,
    },
    tx,
  );
  return hierarchy;
}

/**
 * Bağın gerekçesi, ayrıca gerekçe yazılmadıysa değişikliğin gerekçesi sayılır. İç kapsam kullanılır ki
 * toplu işlemde bir bağın metni sonraki bağa geçmesin. İşlem açılmadan önce çağrılmalıdır.
 */
function withRationale(text, fn) {
  if (scopeReason() || !isMeaningfulReason(text)) return fn();
  return withAccessScope(currentClearance(), () => {
    setScopeValue('changeReason', normalizeReason(text).slice(0, 500));
    return fn();
  });
}

function createOneLink(pid, input, req) {
  return withRationale(input.rationale, () => writeOneLink(pid, input, req));
}

async function writeOneLink(pid, { fromId, toId, type, rationale, testStatus: _testStatus }, req) {
  const save = async (scoped, tx) => {
    const prepared = await prepareLink(pid, { fromId, toId, type, rationale }, scoped, tx);
    // TRC-25: mevcut bag yeniden "kurulmus" sayilmasin diye isaretlenir (yanit
    // govdesine sizmaz; Symbol anahtar JSON'a yazilmaz).
    if (prepared.dup) return Object.assign(prepared.dup, { [ALREADY_LINKED]: true });
    const create = (db) => createLinkTx(db, pid, { fromId, toId, type }, prepared, actorOf(scoped));
    return tx ? create(tx) : projectTx(pid, create);
  };
  if (type === VERIFICATION_LINK_TYPE)
    return projectTx(pid, (tx) => withDocxWriteScope(tx, req, pid, (fresh) => save(fresh, tx)));
  return save(req);
}
async function undoBulkLinkTx(tx, pid, saved, req, prepared) {
  const { link, fromR, toR, hasCauses } = prepared;
  if (
    !link ||
    link.fromId !== saved.fromId ||
    link.toId !== saved.toId ||
    link.type !== saved.type ||
    link.createdAt.toISOString() !== saved.createdAt ||
    link.createdBy !== saved.createdBy ||
    link.isSuspect !== saved.isSuspect ||
    link.suspectFromSource !== saved.suspectFromSource ||
    link.suspectFromTarget !== saved.suspectFromTarget ||
    hasCauses
  )
    throw Object.assign(bad('Toplu işlemden sonra bağlantı değişmiş; hiçbir bağlantı geri alınmadı.', 409), {
      code: 'BULK_UNDO_CHANGED',
    });
  if (!fromR || !toR) throw Object.assign(bad('Toplu işlem bulunamadı.', 404), { code: 'NOT_FOUND' });
  await assertLinkPermission(req, link.type, fromR, toR);
  await assertLinkEndsOpen(tx, req, pid, [link.fromId, link.toId], 'remove');
  await assertItemReviewReasonTx(tx, [link.fromId, link.toId]);
  const reason = scopeReason() ?? 'Toplu bağlantı oluşturma işlemi geri alındı.';
  const actor = actorOf(req);
  if (saved.treeParentSet) {
    if (toR.kind !== 'requirement') throw bad('Toplu işlem kaydı geçersiz.', 409);
    await canEntity(req, 'write', 'requirement', toR.node);
    if (toR.node.locked) throw bad('Onay kilidini açmadan ağaç üstü geri alınamaz.', 403, 'APPROVAL_LOCKED');
    // parentId içerik değildir: normal parent yazması gibi content workflow/CR kapısı yoktur.
    await undoAdoptedParentTx(tx, pid, link, saved.childVersion, { actor, reason, child: toR.node });
  } else {
    // Sonradan birincil olmuş bir bağı geri alma başka kullanıcının ağaç kararını bozamaz.
    if (link.type === TREE_LINK_TYPE && toR.kind === 'requirement' && toR.node.parentId === link.fromId)
      throw Object.assign(bad('Bağlantı artık ağaç üstü; toplu işlem geri alınamadı.', 409), {
        code: 'BULK_UNDO_CHANGED',
      });
    const removed = await tx.traceabilityLink.deleteMany({
      where: {
        id: link.id,
        projectId: pid,
        fromId: saved.fromId,
        toId: saved.toId,
        type: saved.type,
        createdAt: link.createdAt,
        createdBy: saved.createdBy,
        isSuspect: saved.isSuspect,
        suspectFromSource: saved.suspectFromSource,
        suspectFromTarget: saved.suspectFromTarget,
        suspectCauses: { none: {} },
      },
    });
    if (removed.count !== 1)
      throw Object.assign(bad('Bağlantı eşzamanlı değişmiş.', 409), { code: 'BULK_UNDO_CHANGED' });
    await audit(
      pid,
      {
        action: 'UNLINK',
        entityType: 'link',
        entityId: link.id,
        textId: `${fromR.node.text_id} -> ${toR.node.text_id}`,
        actor,
        reason,
        message: `Toplu işlem bağlantısı geri alındı: ${fromR.node.text_id} «${link.type}» ${toR.node.text_id}.`,
      },
      tx,
    );
  }
}
registerLinkOps({
  prepare: prepareLink,
  createTx: createLinkTx,
  withRationale,
  removeTx: removeLinkTx,
  cascade: (pid) => cascade(pid),
  projectTx,
  undoTx: undoBulkLinkTx,
  prepareUndoTx: (tx, links, req) =>
    assertEditableMany(
      tx,
      'requirement',
      links.filter((l) => l.treeParentSet).map((l) => l.toId),
      actorOf(req),
    ),
  cascadeTx: (tx, pid, actor) => recomputeStatusesBulk(tx, pid, { actor, inTransaction: true }),
});

app.post(
  '/api/projects/:pid/links',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { fromId, toId, type, rationale, testStatus: _testStatus } = req.body || {};
    const link = await createOneLink(pid, { fromId, toId, type, rationale, testStatus: _testStatus }, req);
    await cascade(pid);
    res.status(201).json(link);
  }),
);

// D1: bağın notunu değiştir. Bağ izni ve onaylı uç kuralı (linkStage.js) kilit altında denetlenir.
app.patch(
  '/api/projects/:pid/links/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    const unknown = Object.keys(b).filter((k) => k !== 'rationale');
    if (unknown.length)
      throw bad(`Bağlantıda yalnız rationale değiştirilebilir (${unknown.join(', ')}).`, 400, 'INVALID_FIELD');
    const rationale = linkRationaleOf(b.rationale);
    if (rationale === undefined) throw bad('rationale alanı zorunludur (metin ya da null).', 400, 'INVALID_FIELD');
    const write = async (tx, fresh) => {
      const cur = await tx.traceabilityLink.findUnique({ where: { id: req.params.id } });
      const fromR = cur?.projectId === pid ? await resolveNode(pid, cur.fromId, tx) : null;
      const toR = fromR ? await resolveNode(pid, cur.toId, tx) : null;
      if (!fromR || !toR) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
      await assertLinkPermission(fresh, cur.type, fromR, toR);
      await assertLinkEndsOpen(tx, fresh, pid, [cur.fromId, cur.toId], 'note');
      const actor = actorOf(fresh);
      if ((cur.rationale ?? null) === rationale) return cur;
      await assertItemReviewReasonTx(tx, [cur.fromId, cur.toId], rationale);
      const u = await tx.traceabilityLink.update({ where: { id: cur.id }, data: { rationale } });
      await audit(
        pid,
        {
          action: 'LINK_UPDATE',
          entityType: 'link',
          entityId: cur.id,
          textId: `${fromR.node.text_id} -> ${toR.node.text_id}`,
          field: 'rationale',
          oldValue: cur.rationale ?? null,
          newValue: rationale,
          actor,
          message: `Bağlantı gerekçesi ${rationale ? 'güncellendi' : 'kaldırıldı'}: ${fromR.node.text_id} «${cur.type}» ${toR.node.text_id}.`,
        },
        tx,
      );
      return u;
    };
    res.json(
      await withRationale(rationale, () =>
        projectTx(pid, (tx) => withDocxWriteScope(tx, req, pid, (fresh) => write(tx, fresh))),
      ),
    );
  }),
);
// Adim 11: DOORS bag modulu ice alimi NORMAL bag kurma yolundan gecer (doorsInterchange.js).
registerItemUpdater('traceabilityLink:create', (req, pid, body) => createOneLink(pid, body, req));
registerItemUpdater('project:cascade', (pid) => cascade(pid));

// --- TOPLU BAG: bir HEDEF'e (target) secilen tum kaynaklari zincirle ---------
//  Body: { type, targetId, sourceIds: [...], testStatus? }
//  DEPOLAMA YONU her tipte AYNI: fromId = targetId (ust/gereksinim),
//  toId = her sourceId (alt/test/terim). Boylece Satisfies/Verifies/Assigned To
//  icin tek, tutarli bir cagri yeterlidir.
app.post(
  '/api/projects/:pid/links/batch',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { type, targetId, sourceIds, testStatus } = req.body || {};
    if (!type || !targetId || !Array.isArray(sourceIds) || sourceIds.length === 0) {
      throw bad('type, targetId ve en az bir sourceId zorunludur.', 400, 'INVALID_FIELD');
    }
    // AUTHZ-01: izin, kayit yazilmadan ONCE tum ciftler icin denetlenir
    // (yetkisiz bir cift varsa istek tumuyle 403; sessiz "skipped" yok).
    assertIdString(type, 'type');
    assertIdString(targetId, 'targetId');
    assertIdList(sourceIds, 'sourceId');
    assertKnownLinkType(type);
    const targetR = await resolveNode(pid, targetId);
    for (const sourceId of sourceIds) {
      const sourceR = sourceId === targetId ? null : await resolveNode(pid, sourceId);
      if (targetR && sourceR) {
        await assertLinkPermission(req, type, targetR, sourceR);
        await assertLockedLinkAllowed(req, targetR, sourceR);
      }
    }
    // Gerekçe bir kez sorulur: gerekiyorsa hiçbir bağ kurulmadan tek 400 döner.
    if (!scopeReason()) await projectTx(pid, (tx) => assertItemReviewReasonTx(tx, [targetId, ...sourceIds]));
    const results = { linked: 0, skipped: [] };
    // TRC-25: ayni kaynak iki kez verilirse ikincisi "duplicate" olarak atlanir
    // (eskiden ilki baglanir, ikincisi hata mesajiyla atlanirdi).
    const seen = new Set();
    for (const sourceId of sourceIds) {
      if (seen.has(sourceId)) {
        results.skipped.push({ id: sourceId, reason: 'duplicate' });
        continue;
      }
      seen.add(sourceId);
      if (sourceId === targetId) {
        results.skipped.push({ id: sourceId, reason: 'self' });
        continue;
      }
      try {
        const link = await createOneLink(pid, { fromId: targetId, toId: sourceId, type, testStatus }, req);
        if (link?.[ALREADY_LINKED]) results.skipped.push({ id: sourceId, reason: 'already_linked' });
        else results.linked += 1;
      } catch (e) {
        // Bir kaynak baglanamazsa (orn. test zaten bagli) atla, digerlerine devam et.
        results.skipped.push({ id: sourceId, reason: e?.message || 'hata', ...(e?.code && { code: e.code }) });
      }
    }
    await cascade(pid);
    // TRC-25: hicbir bag kurulamadiysa 201 (basari) DONMEZ; atlananlar govdede.
    if (results.linked === 0) {
      return res.status(409).json({ error: 'Hiçbir bağlantı kurulamadı.', code: 'NO_LINKS_CREATED', ...results });
    }
    res.status(201).json(results);
  }),
);

app.delete(
  '/api/projects/:pid/links/:id',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const before = await prisma.traceabilityLink.findUnique({ where: { id: req.params.id } });
    if (!before || before.projectId !== pid) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
    if (before.type === VERIFICATION_LINK_TYPE) {
      // A Link Center deletion may clean up a historic, now unmapped link.
      // Re-read the exact link and both endpoints after waiting for the
      // project lock. A cascading delete must not erase hidden causes.
      await projectTx(pid, (tx) =>
        withTadWriteScope(tx, req, pid, async (fresh) => {
          const link = await tx.traceabilityLink.findFirst({ where: { ...before, ...linkRemovalScope() } });
          if (!link) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
          const fromR = await resolveNode(pid, link.fromId, tx);
          const toR = await resolveNode(pid, link.toId, tx);
          await assertLinkPermission(fresh, link.type, fromR, toR);
          const actor = actorOf(fresh);
          await removeLinkTx(tx, pid, link, { fromR, toR }, actor, requireReason(fresh), fresh);
          await recomputeStatusesBulk(tx, pid, { actor, inTransaction: true });
        }),
      );
      return res.json({ ok: true });
    }
    // Kilit beklenirken rol, doküman aşaması ve üst madde değişebilir: hepsi içeride yeniden okunur.
    const hierarchy = await projectTx(pid, (tx) =>
      withDocxWriteScope(tx, req, pid, async (fresh) => {
        const link = await tx.traceabilityLink.findUnique({ where: { id: before.id } });
        if (!link || link.projectId !== pid) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
        const fromR = await resolveNode(pid, link.fromId, tx);
        const toR = await resolveNode(pid, link.toId, tx);
        await assertLinkPermission(fresh, link.type, fromR, toR);
        return removeLinkTx(tx, pid, link, { fromR, toR }, actorOf(fresh), requireReason(fresh), fresh);
      }),
    );
    await cascade(pid);
    res.json({
      ok: true,
      ...(hierarchy.promotedTo ? { treeParentMovedTo: hierarchy.promotedTo } : {}),
      ...(hierarchy.detached ? { treeParentRemoved: true } : {}),
    });
  }),
);

// Issue #57: TEK bir supheli bagi temizle (yalnizca approve izni olanlar;
//  izin, bagin fromId'sindeki gereksinimin bilesenine gore denetlenir).
app.post(
  '/api/projects/:pid/links/:id/clear-suspect',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const link = await prisma.traceabilityLink.findUnique({ where: { id: req.params.id } });
    if (!link || link.projectId !== pid) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
    const from = await prisma.requirement.findUnique({ where: { id: link.fromId } });
    if (!from || from.projectId !== pid) throw bad('Bağlantının kaynağı bulunamadı.', 404, 'NOT_FOUND');
    await assertApprovePermission(req, pid, 'requirement', from);
    // REQ-14 / DOM-05: supheli bag temizligi bir degisiklik kararidir -> gerekce zorunlu.
    const reason = requireReason(req, { label: 'Şüpheli bağlantıyı temizleme gerekçesi' });
    const toR = await resolveNode(pid, link.toId);
    const dir = suspectDirection(link);
    // Faz 3: secili nedenler (causeIds) verilirse yalniz onlar temizlenir; diger
    // nedenler ve yonler korunur. Verilmezse bagin tamami (bugunku davranis).
    const causeIds = Array.isArray(req.body?.causeIds) ? req.body.causeIds.filter((x) => typeof x === 'string') : null;
    // Nedenler YALNIZ URL'deki baga ait olabilir: baska bagin nedeni (onay izni
    // o bagin kaynagina gore denetlenmedi) bu yoldan kapatilamaz.
    if (causeIds?.length) {
      const own = await prisma.suspectCause.findMany({
        where: { projectId: pid, id: { in: causeIds }, linkId: link.id },
        select: { id: true },
      });
      if (own.length !== new Set(causeIds).size) throw bad('Neden bulunamadı.', 404, 'CAUSE_NOT_FOUND');
    }
    let partial = null;
    await projectTx(pid, async (tx) => {
      if (causeIds?.length) {
        partial = await clearSuspectTx(tx, pid, {
          causeIds,
          resolution: clearResolutionOf(req),
          reason,
          actor: actorOf(req),
        });
        const after = partial.links.find((x) => x.linkId === link.id)?.after;
        await audit(
          pid,
          {
            action: 'SUSPECT_CLEAR',
            entityType: 'link',
            entityId: link.id,
            textId: `${from.text_id} -> ${toR?.node?.text_id ?? link.toId}`,
            actor: actorOf(req),
            reason,
            field: 'suspectCauses',
            oldValue: JSON.stringify({ direction: dir, causeIds, resolution: clearResolutionOf(req) }),
            newValue: JSON.stringify(after ?? null),
            message: `Şüpheli bağlantının nedeni temizlendi (${partial.causes}): ${from.text_id} (${link.type}).`,
          },
          tx,
        );
        return;
      }
      await tx.traceabilityLink.update({ where: { id: link.id }, data: SUSPECT_CLEARED });
      await closeCausesForLinksTx(tx, pid, [link.id], {
        resolution: clearResolutionOf(req),
        reason,
        actor: actorOf(req),
      });
      await audit(
        pid,
        {
          action: 'SUSPECT_CLEAR',
          entityType: 'link',
          entityId: link.id,
          textId: `${from.text_id} -> ${toR?.node?.text_id ?? link.toId}`,
          actor: actorOf(req),
          reason,
          // Faz 0: temizlenen YON (source | target | both | null=zaten supheli degil).
          field: 'suspectDirection',
          oldValue: dir,
          message: `Şüpheli bağlantı temizlendi: ${from.text_id} (${link.type}, yön: ${dir ?? '-'}).`,
        },
        tx,
      );
    });
    // TRC-12: supheli Verifies bagi dogrulama sayilmaz; temizlenince durum yeniden hesaplanir.
    await cascade(pid);
    if (partial) {
      const after = partial.links.find((x) => x.linkId === link.id)?.after ?? null;
      return res.json({ ok: true, cleared: after && !after.isSuspect ? 1 : 0, causes: partial.causes, link: after });
    }
    res.json({ ok: true, cleared: 1 });
  }),
);

// ===========================================================================
//  AUDIT
// ===========================================================================
app.get(
  '/api/projects/:pid/audit',
  perm('read'),
  wrap(async (req, res) => {
    // PERF-07: limit yoksa eski davranis (son 1000 satir). ?action&entityType&entityId&q
    // (+ Asama 5: &actor&from&to).
    res.set('Cache-Control', 'no-store').json(
      await listRows(req, res, {
        reader: await logReader(req),
        where: auditWhere(req),
        keys: [
          ['createdAt', 'desc', 'date'],
          ['id', 'desc'],
        ],
        legacyOrderBy: { createdAt: 'desc' },
        legacyTake: 1000,
        // AUTH-19 / BSL-25 / UI-21: aktor adi sunucuda cozulur (silinmis
        // kullanici mezar tasindan; `actorDeleted: true`). Ek alanlar.
        map: async (rows) => {
          const names = await resolveActorNames(
            prisma,
            rows.map((r) => r.actor),
          );
          return rows.map((r) => {
            const who = r.actor ? names.get(r.actor) : null;
            return {
              ...r,
              actorName: who?.name ?? null,
              actorUsername: who?.username ?? null,
              actorDeleted: who ? who.deleted : false,
            };
          });
        },
      }),
    );
  }),
);

// Liste ve dökümün ortak okuması. Süreçtekilerin kimliği ham değerlerden okuyanın hakkına göre çıkar.
async function logReader(req) {
  const reader = await projectAuditReader(prisma, req, await userPermissions(prisma, req));
  return { ...reader, findMany: async (query) => withoutLoggedPeople(req, await reader.findMany(query)) };
}

// --- Audit filtreleri (liste + akisli disa aktarim ortak) -------------------
//  ?action&entityType&entityId&actor (tek ya da virgullu liste), ?q (metin),
//  ?from&to (ISO tarih/saat; `to` dahil degil). Gizlilik: istek kapsamli prisma
//  (db.js) satirlari SQL'de suzer — kullanici yalniz kendi seviyesindekini gorur.
function auditWhere(req) {
  const q = req.query || {};
  const base = { projectId: req.params.pid };
  const extra = [];
  for (const k of ['action', 'entityType', 'entityId', 'actor']) {
    const v = listParam(q[k]);
    if (v !== undefined) extra.push({ [k]: v });
  }
  const search = textSearch(q.q, ['message', 'textId', 'reason'], 500);
  if (search) extra.push(search);
  const range = {};
  for (const [k, op] of [
    ['from', 'gte'],
    ['to', 'lt'],
  ]) {
    if (q[k] === undefined || q[k] === '') continue;
    const d = new Date(String(q[k]));
    if (typeof q[k] !== 'string' || Number.isNaN(d.getTime()))
      throw bad(`"${k}" geçerli bir ISO tarihi olmalıdır.`, 400, 'INVALID_FIELD');
    range[op] = d;
  }
  if (Object.keys(range).length) extra.push({ createdAt: range });
  return extra.length ? allOf([base, ...extra]) : base;
}

// --- Asama 5: audit izinin TAMAMININ akisli disa aktarimi --------------------
//  GET /api/projects/:pid/audit/export?format=xlsx|csv|jsonl&order=asc|desc&lang=tr|en + audit
//  filtreleri. UI listesi 1000 satirda kirpilir; bu uc tum izi 1000'lik keyset
//  sayfalariyla AKITIR (bellek sabit). Aktor kimlikleri ad/kullanici adina
//  cozulur (silinmis kullanici: ad bos, kimlik korunur). Gizlilik SQL'de
//  uygulanir. Disa aktarim ONCE kendisi audit'lenir (AUDIT_EXPORT; yazilamazsa
//  akis baslamaz). CSV: UTF-8 BOM, formul enjeksiyonu notrlenir.
const AUDIT_EXPORT_BATCH = 1000;
const AUDIT_EXPORT_COLUMNS = [
  'createdAt',
  'action',
  'entityType',
  'entityId',
  'textId',
  'field',
  'oldValue',
  'newValue',
  'message',
  'reason',
  'actor',
  'actorName',
  'actorUsername',
  'clearanceLevel',
  'id',
];
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let t = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
/** Süzülen kayıtlar 1000'lik sayfalarla. */
async function* auditPages(reader, where, order, printed = false) {
  const keys = [
    ['createdAt', order, 'date'],
    ['id', order],
  ];
  let cursor = null;
  for (;;) {
    const kw = cursor ? keysetWhere(keys, cursor) : null;
    const rows = await reader.findMany({
      where: kw ? { ...where, AND: allOf([...[].concat(where.AND ?? []), kw]) } : where,
      orderBy: keys.map(([f, d]) => ({ [f]: d })),
      take: AUDIT_EXPORT_BATCH,
      printed,
    });
    if (rows.length) yield rows;
    if (rows.length < AUDIT_EXPORT_BATCH) return;
    const last = rows.at(-1);
    cursor = [last.createdAt.toISOString(), last.id];
  }
}
/** Dosyanın adı: arama tam bir doküman koduysa o doküman, değilse proje. */
async function auditSubject(req, pid) {
  const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true, codePrefix: true } });
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const doc = q
    ? await prisma.document.findFirst({
        where: {
          projectId: pid,
          clearanceLevel: { lte: currentClearance() ?? 1 },
          OR: [{ code: q }, { documentNumber: q }],
        },
        select: { code: true, documentNumber: true },
      })
    : null;
  return {
    name: doc ? doc.documentNumber || doc.code : project?.codePrefix || project?.name,
    project: project?.name ?? '',
  };
}
async function exportAuditXlsx(req, res, { pid, reader, where, filters }) {
  const lang = req.query.lang === 'en' ? 'en' : 'tr';
  // Sayım, damga ve satırlar aynı ana kadardır. Döküm sürerken yazılan kayıt dosyaya girmez.
  const scoped = { ...where, AND: allOf([...[].concat(where.AND ?? []), { createdAt: { lte: new Date() } }]) };
  const total = await reader.count({ where: scoped });
  if (total > AUDIT_EXPORT_MAX) throw auditTooLarge();
  const marking = await reader.maxClearance({ where: scoped });
  assertClearance(marking);
  const subject = await auditSubject(req, pid);
  // Süzgeçteki kişinin adı yalnız projenin üyesiyse ya da dökümde kaydı varsa yazılır.
  const members = await prisma.projectMember.findMany({
    where: { projectId: pid, userId: { in: filters.actor?.split(',').map((id) => id.trim()) ?? [] } },
    select: { userId: true },
  });
  const names = await resolveActorNames(prisma, [req.auth.userId, ...members.map((m) => m.userId)]);
  const people = new Map();
  const meta = exportAuditMetadata({
    format: 'xlsx',
    order: 'desc',
    filters,
    entityTypes: listParam(req.query.entityType),
    actions: listParam(req.query.action),
  });
  await withAccessScope(marking, () =>
    audit(pid, {
      action: 'AUDIT_EXPORT',
      entityType: 'project',
      entityId: pid,
      // Süzgeç gizlenen dökümde sayı da yazılmaz: bu satırı okuyan kişi korunan kayıtların sayısını görmesin.
      newValue: JSON.stringify({ ...meta, marking, ...(meta.filterNames ? {} : { total }) }),
      message: 'Değişiklik geçmişi Excel olarak dışa aktarıldı.',
      clearanceLevel: marking,
    }),
  );
  const rows = async function* () {
    for await (const page of auditPages(reader, scoped, 'desc', true)) {
      if (req.destroyed) return;
      if (page.some((r) => r.printedLevel > marking)) throw new Error('Audit row above the export marking');
      yield* await auditRows(page, people, lang);
    }
  };
  try {
    await streamHistoryXlsx(res, {
      filename: historyFileName(subject.name, 'xlsx'),
      lang,
      marking,
      columns: AUDIT_COLUMNS[lang],
      widths: AUDIT_WIDTHS,
      rows: rows(),
      info: (counts) =>
        infoRows({
          lang,
          project: subject.project,
          by: names.get(req.auth.userId)?.name ?? '',
          filters,
          names: new Map([...people, ...names]),
        })(counts),
    });
  } catch (e) {
    logger.error('audit.export_failed', { requestId: req.id, err: e });
    res.destroy(e);
  }
}
app.get(
  '/api/projects/:pid/audit/export',
  perm('read'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const format = req.query.format === undefined ? 'csv' : String(req.query.format);
    if (!['csv', 'jsonl', 'xlsx'].includes(format))
      throw bad('format değeri xlsx, csv veya jsonl olmalıdır.', 400, 'INVALID_FIELD');
    const order = req.query.order === 'desc' ? 'desc' : 'asc';
    if (req.query.order !== undefined && !['asc', 'desc'].includes(req.query.order))
      throw bad('order değeri asc veya desc olmalıdır.', 400, 'INVALID_FIELD');
    const where = auditWhere(req);
    const reader = await logReader(req);
    const filters = {};
    for (const k of ['action', 'entityType', 'entityId', 'actor', 'q', 'from', 'to']) {
      if (typeof req.query[k] === 'string' && req.query[k] !== '') filters[k] = req.query[k].slice(0, 200);
    }
    if (format === 'xlsx') return exportAuditXlsx(req, res, { pid, reader, where, filters });
    // Disa aktarimin kendisi audit'lenir (fail-closed: yazilamazsa 500, akis yok).
    await audit(pid, {
      action: 'AUDIT_EXPORT',
      entityType: 'project',
      entityId: pid,
      newValue: JSON.stringify(
        exportAuditMetadata({
          format,
          order,
          filters,
          entityTypes: listParam(req.query.entityType),
          actions: listParam(req.query.action),
        }),
      ),
      message: `Denetim izi dışa aktarıldı (${format}).`,
    });
    const filename = historyFileName((await auditSubject(req, pid)).name, format);
    res.status(200);
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    let aborted = false;
    req.on('close', () => {
      if (!res.writableEnded) aborted = true;
    });
    const write = (chunk) =>
      new Promise((resolve) => {
        if (res.write(chunk)) resolve();
        else res.once('drain', resolve);
      });
    if (format === 'csv') await write(`\uFEFF${AUDIT_EXPORT_COLUMNS.join(',')}\r\n`);
    const names = new Map();
    let total = 0;
    try {
      for await (const rows of auditPages(reader, where, order)) {
        if (aborted) break;
        const unknown = [...new Set(rows.map((r) => r.actor).filter((a) => a && !names.has(a)))];
        if (unknown.length) {
          // AUTH-19: silinmis kullanicilar mezar tasindan cozulur.
          const found = await resolveActorNames(prisma, unknown);
          for (const a of unknown) names.set(a, found.get(a) ?? null);
        }
        let chunk = '';
        for (const r of rows) {
          const who = r.actor ? names.get(r.actor) : null;
          const out = {
            createdAt: r.createdAt.toISOString(),
            action: r.action,
            entityType: r.entityType,
            entityId: r.entityId,
            textId: r.textId,
            field: r.field,
            oldValue: r.oldValue,
            newValue: r.newValue,
            message: r.message,
            reason: r.reason,
            actor: r.actor,
            actorName: who?.name ?? null,
            actorUsername: who?.username ?? null,
            clearanceLevel: r.clearanceLevel,
            id: r.id,
          };
          chunk +=
            format === 'csv'
              ? `${AUDIT_EXPORT_COLUMNS.map((c) => csvCell(out[c])).join(',')}\r\n`
              : `${JSON.stringify(out)}\n`;
        }
        await write(chunk);
        total += rows.length;
      }
    } catch (e) {
      // Basliklar gitti: hata govdesi yazilamaz; akis yarida kesilir (istemci
      // eksik dosyayi Content-Length/sonlandirici satir yoklugundan anlar).
      logger.error('audit.export_failed', { requestId: req.id, err: e });
      res.destroy(e);
      return;
    }
    if (format === 'jsonl' && !aborted) await write(`${JSON.stringify({ _end: true, rows: total })}\n`);
    res.end();
  }),
);

// ===========================================================================
//  SNAPSHOTS (baseline / sürüm) — proje anlık görüntüleri.
//  Issue #8: Sürüm Yönetimi (Snapshot) Altyapısı.
//  PM: create/delete/list/view. Personel: list/view (read-only).
// ===========================================================================
app.get(
  '/api/projects/:pid/snapshots',
  perm('read'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const take = clampIntParam(req.query.take, 20, 1, 100);
    const skip = clampIntParam(req.query.skip, 0, 0, 2147483647);
    // BSL-29: guvenlik kopyalari baseline'lari sayfadan itmesin diye tur
    // suzgeci (?kind=baseline|manual|safety, virgullu liste; ?isBaseline=true|false).
    const where = { projectId: pid };
    if (req.query.kind !== undefined && req.query.kind !== '') {
      const kinds = String(req.query.kind)
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      if (kinds.some((k) => !['baseline', 'manual', 'safety'].includes(k)))
        throw bad('kind değeri baseline, manual veya safety olmalıdır.', 400, 'INVALID_FIELD');
      where.kind = { in: kinds };
    }
    if (req.query.isBaseline !== undefined && req.query.isBaseline !== '') {
      if (!['true', 'false'].includes(String(req.query.isBaseline)))
        throw bad('isBaseline değeri true veya false olmalıdır.', 400, 'INVALID_FIELD');
      where.isBaseline = String(req.query.isBaseline) === 'true';
    }
    const [rows, total] = await Promise.all([
      prisma.projectSnapshot.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
        // Baseline SETI (Issue #128): listede "hangi paketin parcasi"
        // gorunsun diye ust veri birlikte gelir; items yine gelmez (agir).
        include: { items: false, set: { select: { id: true, name: true, label: true } } },
      }),
      prisma.projectSnapshot.count({ where }),
    ]);
    // 5a: belge baseline'lari kapsam olarak belge kodu/basligiyla gosterilir.
    const docIds = [...new Set(rows.map((r) => r.documentId).filter(Boolean))];
    const docs = docIds.length
      ? await prisma.document.findMany({ where: { id: { in: docIds } }, select: { id: true, code: true, title: true } })
      : [];
    const docOf = new Map(docs.map((d) => [d.id, d]));
    const data = (await withoutVersionPeople(req, await listWithIntegrity(prisma, rows))).map((r) =>
      r.documentId
        ? {
            ...r,
            document: docOf.get(r.documentId) ?? { id: r.documentId, code: null, title: null },
          }
        : r,
    );
    res.json({ data, total, take, skip });
  }),
);

app.post(
  '/api/projects/:pid/snapshots',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    // Issue #128: ad yaninda SURUM ETIKETI (v1.0/SRR/PDR/CDR), aciklama ve
    // "resmi baseline" isareti alinir. Baseline gerekce ZORUNLU (baselines.js).
    //
    // KAPSAM: `scope: 'project'` tum projeyi dondurur; `modules: [...]`
    // yalnizca secili modulleri (sol menu sayfalari). Birden cok modul
    // secilirse her modul icin AYRI bir baseline alinir ve hepsi tek bir
    // BASELINE SET altinda toplanir (bkz. baselines.js createBaselineSet).
    const { set, snapshots, snapshot } = await createSnapshotForScope(
      prisma,
      pid,
      {
        name: b.name,
        label: b.label,
        description: b.description,
        isBaseline: b.isBaseline,
        reason: b.reason,
        scope: b.scope,
        modules: b.modules,
      },
      actorOf(req),
      flatten,
    );

    // DOM-15: baseline on kosul RAPORU (engellemez; urun karari ayri): alinma
    // anindaki supheli bag ve onaylanmamis gereksinim/test sayilari yanita ve
    // audit mesajina yazilir -> "imzasiz/onkosulsuz baseline" gorunur olur.
    const readiness = snapshots.some((x) => x.isBaseline) ? await baselineReadiness(pid) : null;
    for (const row of snapshots) {
      await audit(pid, {
        action: row.isBaseline ? 'BASELINE_CREATE' : 'SNAPSHOT_CREATE',
        entityType: 'snapshot',
        entityId: row.id,
        textId: row.label ? `${row.name} (${row.label})` : row.name,
        actor: actorOf(req),
        reason: row.reason,
        message: row.isBaseline
          ? `Baseline oluşturuldu: "${row.name}"${row.label ? ` [${row.label}]` : ''} ` +
            `— kapsam: ${scopeSummary(row.scope, row.modules)}` +
            `${row.version ? `, sürüm ${row.version}` : ''}` +
            `${set ? `, "${set.name}" seti içinde` : ''}.` +
            (readiness
              ? ` Ön koşul: ${readiness.suspectLinks} şüpheli bağlantı, ${readiness.unapprovedRequirements} onaysız gereksinim, ${readiness.unapprovedTests} onaysız test.`
              : '')
          : `Anlık görüntü alındı: "${row.name}" — kapsam: ${scopeSummary(row.scope, row.modules)}.`,
      });
    }

    // BSL-32: saklama politikasi (yalniz elle snapshot / guvenlik kopyasi;
    // baseline'a dokunulmaz). Yeni alinan korunur.
    const pruned = await pruneSnapshots(prisma, pid, {
      actor: actorOf(req),
      keepIds: snapshots.map((x) => x.id),
    });
    // Tek snapshot alindiysa (eski davranis) satirin kendisi doner; set
    // olustuysa set + icindeki baseline'lar birlikte doner.
    res.status(201).json(set ? { ...snapshot, set, snapshots, pruned, readiness } : { ...snapshot, pruned, readiness });
  }),
);

// 5a: belge baseline'i proje geri yukleme / fark yollarindan gecmez (belge uclarini kullanir).
async function assertNotDocumentBaseline(pid, snapshotId) {
  const s = await prisma.projectSnapshot.findFirst({
    where: { id: String(snapshotId), projectId: pid },
    select: { scope: true, documentId: true },
  });
  if (s?.scope === 'document')
    throw Object.assign(
      bad(
        `Belge baseline’ı için belge uçlarını kullanın: /spec-documents/${s.documentId}/baselines/${snapshotId}/...`,
        400,
      ),
      { code: 'DOCUMENT_BASELINE' },
    );
}

// DOM-15: baseline alinirken projenin "hazirlik" ozeti (gizlilik suzgecsiz
// sayilar; baseline zaten tum proje seviyesi ister).
async function baselineReadiness(pid) {
  const [r] = await prisma.$queryRaw`
      SELECT
        (SELECT COUNT(*)::int FROM "TraceabilityLink" WHERE "projectId" = ${pid} AND "isSuspect") AS "suspectLinks",
        (SELECT COUNT(*)::int FROM "Requirement" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL
           AND "approvalStatus" <> 'Approved') AS "unapprovedRequirements",
        (SELECT COUNT(*)::int FROM "TestCase" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL
           AND "approvalStatus" <> 'Approved') AS "unapprovedTests"`;
  return r;
}

// Baseline SETLERI: her set, icerdigi modul baseline'lariyla birlikte.
app.get(
  '/api/projects/:pid/baseline-sets',
  perm('read'),
  wrap(async (req, res) => {
    res.json(await listBaselineSets(prisma, req.params.pid));
  }),
);

// Baseline ust verisi: ad / etiket / aciklama / "resmi baseline" isareti.
// ICERIK (items) ASLA degismez — snapshot bir fotograftir, yalnizca uzerindeki
// etiket duzenlenebilir.
app.patch(
  '/api/projects/:pid/snapshots/:snapshotId',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { before, snapshot, data, justification } = await updateSnapshotMeta(
      prisma,
      pid,
      req.params.snapshotId,
      req.body || {},
    );

    const becameBaseline = data.isBaseline === true && !before.isBaseline;
    const lostBaseline = data.isBaseline === false && before.isBaseline;
    await audit(pid, {
      action: becameBaseline || lostBaseline ? 'BASELINE_UPDATE' : 'SNAPSHOT_UPDATE',
      entityType: 'snapshot',
      entityId: snapshot.id,
      textId: snapshot.label ? `${snapshot.name} (${snapshot.label})` : snapshot.name,
      actor: actorOf(req),
      reason: justification ?? data.reason ?? snapshot.reason,
      message: becameBaseline
        ? `Baseline olarak işaretlendi: "${snapshot.name}"${snapshot.label ? ` [${snapshot.label}]` : ''}.`
        : lostBaseline
          ? `Baseline işareti kaldırıldı: "${snapshot.name}".`
          : `Anlık görüntünün üst verisi güncellendi: "${snapshot.name}".`,
    });
    res.json((await withoutVersionPeople(req, [snapshot]))[0]);
  }),
);

// Geri yukleme ONIZLEMESI — hicbir sey yazmaz. Kullanici kac kaydin
// eklenecegini/guncellenecegini/silinecegini gormeden onay veremez.
// KISMI restore icin `?selection=id1,id2`: yalnizca secili kayitlar sayilir
// ve o durumda HICBIR SEY SILINMEZ (bkz. baselines.js buildRestorePlan).
app.get(
  '/api/projects/:pid/snapshots/:snapshotId/restore-preview',
  requirePM,
  wrap(async (req, res) => {
    const raw = String(req.query.selection || '').trim();
    const selection = raw
      ? raw
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      : null;
    await assertNotDocumentBaseline(req.params.pid, req.params.snapshotId);
    res.json(await buildRestorePlan(prisma, req.params.pid, req.params.snapshotId, { selection }));
  }),
);

// Geri yukleme. Gerekce ZORUNLU; oncesinde otomatik guvenlik kopyasi alinir;
// uygulama TEK transaction icinde yurur (yarida kalirsa hicbir sey yazilmaz).
app.post(
  '/api/projects/:pid/snapshots/:snapshotId/restore',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const reason = requireReason(req);
    const snapshot = await prisma.projectSnapshot.findUnique({ where: { id: req.params.snapshotId } });
    if (!snapshot || snapshot.projectId !== pid) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');
    await assertNotDocumentBaseline(pid, snapshot.id);

    // Issue #128: `selection` verilirse KISMI restore — yalnizca secili
    // kayitlar geri yuklenir, hicbir sey silinmez.
    const result = await restoreSnapshot(prisma, pid, snapshot.id, {
      reason,
      actor: actorOf(req),
      flatten,
      selection: req.body?.selection,
    });

    await audit(pid, {
      action: 'SNAPSHOT_RESTORE',
      entityType: 'snapshot',
      entityId: snapshot.id,
      textId: snapshot.label ? `${snapshot.name} (${snapshot.label})` : snapshot.name,
      actor: actorOf(req),
      reason,
      message:
        `"${snapshot.name}" anlık görüntüsüne geri dönüldü ` +
        `(+${result.plan.totals.added} / ~${result.plan.totals.updated} / -${result.plan.totals.deleted}). ` +
        `Kapsam: ${scopeSummary(result.scope, result.modules)}` +
        `${result.partial ? ' (yalnızca seçili kayıtlar)' : ''}. ` +
        `Onay durumu ve kilitler de o anki hâline döndü. ` +
        `Güvenlik kopyası: "${result.safetySnapshotName}".`,
    });

    // BSL-32: her restore bir guvenlik kopyasi birakir; saklama siniri asilirsa
    // en eskiler silinir (az once alinan ve donulen snapshot korunur).
    const pruned = await pruneSnapshots(prisma, pid, {
      actor: actorOf(req),
      keepIds: [snapshot.id, result.safetySnapshotId],
    });
    res.json({ ...result, pruned });
  }),
);

// Fark raporu: iki snapshot ya da snapshot <-> canli durum.
// ?from=<snapshotId|live>&to=<snapshotId|live>
app.get(
  '/api/projects/:pid/snapshots-diff',
  perm('read'),
  wrap(async (req, res) => {
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || 'live').trim();
    if (!from) throw bad('from parametresi zorunludur (anlık görüntü kimliği veya "live").', 400, 'INVALID_FIELD');
    for (const ref of [from, to]) if (ref !== 'live') await assertNotDocumentBaseline(req.params.pid, ref);
    const perms = await userPermissions(prisma, req);
    res.json(await diffSnapshots(prisma, req.params.pid, from, to, flatten, perms));
  }),
);

// ---------------------------------------------------------------------------
//  Kayit uzerinde baseline gorunurlugu (Issue #128, madde 5)
//  "Bu gereksinim/test hangi baseline'larin icinde kaldi?" Kayda bir sey
//  yazilmaz; cevap SnapshotItem'dan okunur. Okuma yetkisi yeterlidir.
// ---------------------------------------------------------------------------
app.get(
  '/api/projects/:pid/entity-baselines/:entityType/:entityId',
  perm('read'),
  wrap(async (req, res) => {
    const { pid, entityType, entityId } = req.params;
    res.json(await listRecordBaselines(prisma, pid, entityType, entityId, (rows) => withoutVersionPeople(req, rows)));
  }),
);

// Kaydin SECILEN baseline'daki hali + canli halle ALAN BAZINDA farki.
app.get(
  '/api/projects/:pid/entity-baselines/:entityType/:entityId/:snapshotId',
  perm('read'),
  wrap(async (req, res) => {
    const { pid, entityType, entityId, snapshotId } = req.params;
    await assertDocumentSnapshotRead(req, pid, snapshotId);
    res.json(
      await recordBaselineDetail(prisma, pid, entityType, entityId, snapshotId, flatten, (rows) =>
        withoutVersionPeople(req, rows),
      ),
    );
  }),
);

app.get(
  '/api/projects/:pid/snapshots/:snapshotId',
  perm('read'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const snapshotId = req.params.snapshotId;

    // BSL-32 / PERF-16: oge kumesi varsayilan olarak SAYFALI doner (ilk 2000
    // oge) + tip bazli sayilar. ?items=none|page|all, ?itemsSkip, ?itemsTake
    // (<=5000), ?entityType. Kucuk projelerde yanit eskisiyle aynidir.
    await assertDocumentSnapshotRead(req, pid, snapshotId);
    const detail = await snapshotDetail(prisma, pid, snapshotId, req.query || {});
    res.json((await withoutVersionPeople(req, [detail]))[0]);
  }),
);

app.delete(
  '/api/projects/:pid/snapshots/:snapshotId',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const snapshotId = req.params.snapshotId;

    const snapshot = await prisma.projectSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot || snapshot.projectId !== pid) throw bad('Anlık görüntü bulunamadı.', 404, 'SNAPSHOT_NOT_FOUND');
    const reason = requireReason(req);
    // Issue #128: baseline DONDURULMUSTUR. Yalnizca acikca `force` isaretiyle
    // (ozel izin) silinebilir; bu da audit'e ayrica yazilir.
    assertDeletable(snapshot, { force: req.body?.force === true });
    // 5a: imzali baseline'in imzalari degistirilemez/silinemez -> baseline da silinemez.
    if (await prisma.baselineSignature.count({ where: { snapshotId } }))
      throw Object.assign(bad('İmzalanmış baseline silinemez.', 409), { code: 'BASELINE_SIGNED' });

    await prisma.$transaction(async (tx) => {
      await tx.snapshotItem.deleteMany({ where: { snapshotId } });
      await tx.projectSnapshot.delete({ where: { id: snapshotId } });
      await audit(
        pid,
        {
          action: 'SNAPSHOT_DELETE',
          entityType: 'snapshot',
          entityId: snapshotId,
          textId: snapshot.name,
          actor: actorOf(req),
          reason,
          message: snapshot.isBaseline
            ? `Baseline silindi (özel izin): "${snapshot.name}"${snapshot.label ? ` [${snapshot.label}]` : ''}.`
            : `Anlık görüntü silindi: "${snapshot.name}".`,
        },
        tx,
      );
    });

    res.json({ ok: true });
  }),
);

// ===========================================================================
//  IMPACT ANALYSIS — backend tarafinda Recursive CTE ile etki agaci.
//  Issue #46 — frontend'deki buildImpactTree'yi backend'e tasima.
// ===========================================================================
// Faz 0 (IP-0.3): HER oge tipinden etki. ?itemId=<id>[&itemType=requirement|testcase]
// (geri uyum: ?reqId=). Tip verilmezse kimlikten cozulur. Test icin: dogruladigi
// gereksinimler (upstream depth 1, via 'Verifies') + onlarin ust zinciri.
app.get(
  '/api/projects/:pid/impact',
  perm('read'),
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const raw = req.query.itemId ?? req.query.reqId ?? req.query.testId;
    if (typeof raw !== 'string' || !raw.trim())
      throw bad('itemId, reqId veya testId alanlarından biri zorunludur.', 400, 'INVALID_FIELD');
    const itemId = raw.trim();
    let itemType = req.query.itemType ?? (req.query.testId ? 'testcase' : undefined);
    if (itemType !== undefined && !['requirement', 'testcase'].includes(itemType))
      throw bad('itemType değeri requirement veya testcase olmalıdır.', 400, 'INVALID_FIELD');
    if (!itemType) {
      const isTest = await prisma.testCase.findFirst({ where: { id: itemId, projectId: pid }, select: { id: true } });
      itemType = isTest ? 'testcase' : 'requirement';
    }
    const perms = await userPermissions(prisma, req);
    const reqOk = (r) => permits(perms, 'read', componentKeyOf('requirement', r.type));
    const testOk = (t) => permits(perms, 'read', componentKeyOf('testcase', t.type));
    if (itemType === 'testcase') {
      const result = await getTestImpactTree(pid, itemId, perms);
      if (!result) throw bad('Test bulunamadı.', 404);
      await canEntity(req, 'read', 'testcase', result.root);
      result.verifies = result.verifies.filter(reqOk);
      result.parents = result.parents.filter((p) => reqOk(p.requirement));
      result.upstream = { requirements: result.upstream.requirements.filter(reqOk) };
      result.summary = {
        ...result.summary,
        parentCount: result.parents.length,
        verifiedRequirementCount: result.verifies.length,
        upstreamRequirementCount: result.upstream.requirements.length,
      };
      return res.json(result);
    }
    const result = await getImpactTree(pid, itemId, perms);
    if (!result) throw bad('Gereksinim bulunamadı veya etki ağacı boş.', 404);
    // AUTHZ-02: kok okunabilir olmali; `read` bileseni disindaki ust/test
    // dugumleri sonuctan cikarilir (sayimlar da buna gore).
    await canEntity(req, 'read', 'requirement', result.root);
    result.rootType = 'requirement';
    result.parents = result.parents.filter((p) => reqOk(p.requirement));
    result.tests = result.tests.filter(testOk);
    // Asagi/yukari akis dugumleri de ayni okuma suzgecinden gecer.
    if (result.downstream) {
      result.downstream = {
        requirements: result.downstream.requirements.filter(reqOk),
        tests: result.downstream.tests.filter(testOk),
      };
    }
    if (result.upstream) result.upstream = { requirements: result.upstream.requirements.filter(reqOk) };
    result.summary = {
      ...result.summary,
      testCount: result.tests.length,
      parentCount: result.parents.length,
      ...(result.downstream
        ? {
            downstreamRequirementCount: result.downstream.requirements.length,
            downstreamTestCount: result.downstream.tests.length,
          }
        : {}),
    };
    res.json(result);
  }),
);

// ===========================================================================
//  RECOMPUTE (cascade) — manuel tetik
// ===========================================================================
app.post(
  '/api/projects/:pid/recompute',
  perm('write'),
  wrap(async (req, res) => {
    const n = await cascade(req.params.pid);
    res.json({ updated: n });
  }),
);

// Issue #97: proje-bazli ROLES ve PERSONNEL CRUD uclari KALDIRILDI.
// Rol/izin yonetimi admin konsolundaki SystemRole ekranindan (Issue #101)
// yapilir; proje uyeligi ProjectMember tablosundan (Issue #103).

// ===========================================================================
//  APPROVALS (consensus onay + kilitleme)
// ===========================================================================
// Bir projedeki TUM gereksinim ve testlerin onay durumunu yeniden hesapla.
//  Issue #15: N+1 dongu yerine cascade.js'teki toplu SQL yolu — oy havuzu
//  1 kez okunur, bilesen basina 2 parametrik bulk UPDATE (toplam 12) calisir;
//  degeri degismeyen kayitlara dokunulmaz.
//  Issue #97: dogrudan recomputeApprovalsBulk cagriliyor (Role/Personnel CRUD
//  kalktigi icin ara fonksiyona gerek kalmadi).

app.get(
  '/api/projects/:pid/approvals',
  perm('read'),
  wrap(async (req, res) => {
    // K9: cop kutusundaki kayitlarin oy satirlari (korunur) listede gorunmez.
    const hidden = [...((await hiddenEntityIds(req)) ?? []), ...(await trashedEntityIds(req.params.pid))];
    const where = { projectId: req.params.pid };
    if (hidden.length) where.entityId = { notIn: hidden };
    const rows = await prisma.approval.findMany({ where });
    res.json(rows);
  }),
);

// --- Ortak yardimcilar (Issue #126) ----------------------------------------
//  Onay uclarinin hepsi ayni varlik cozumlemesini yapar: tipi dogrula, kaydi
//  bul, projeye ait oldugunu garanti et.
async function loadApprovalEntity(pid, entityType, entityId) {
  if (!entityType || !entityId) throw bad('entityType ve entityId alanları zorunludur.');
  if (!['requirement', 'testcase'].includes(entityType)) throw bad('Geçersiz entityType değeri.');
  if (typeof entityId !== 'string') throw bad('entityId metin olmalıdır.');
  const model = entityType === 'requirement' ? 'requirement' : 'testCase';
  const entity = await prisma[model].findUnique({ where: { id: String(entityId) } });
  if (!entity || entity.projectId !== pid) throw bad('Kayıt bulunamadı.', 404);
  return entity;
}

//  "Onaya davet et" adaylari: bilesende onay YETKISI olanlar. Faz 0:
//   - projenin uyeleri -> PROJE ROLUNUN approve izni;
//   - uye olmayanlar   -> varsayilan (sistem) rolunun approve izni (davet,
//     havuz disindaki yetkiliyi tek kayit icin oya cagirma aracidir).
//  Admin hesaplari aday olamaz. getRequiredVoters havuzu (zorunlu oy
//  verenler) yalniz uyelerden kurulur; davetli bloklayici yuva olarak eklenir.
async function approveCapableUsers(pid, componentKey) {
  const [users, members, roleByKey] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true, OR: [{ roleKey: null }, { roleKey: { not: 'admin' } }] },
      select: { id: true, name: true, roleKey: true, role: true },
    }),
    prisma.projectMember.findMany({ where: { projectId: pid }, select: { userId: true, roleKey: true } }),
    activeRoleMap(prisma),
  ]);
  const memberById = new Map(members.map((m) => [m.userId, m]));
  const out = [];
  for (const u of users) {
    const m = memberById.get(u.id);
    const key = m ? effectiveRoleKey(m, u) : u.roleKey;
    if (!key) continue;
    if (canApproveComponent(projectRolePermissions(roleByKey, key), componentKey)) {
      out.push({ id: u.id, name: u.name, roleName: roleByKey.get(key)?.name || key, member: Boolean(m) });
    }
  }
  return out;
}

//  Belge onay listesi: listesi olan belgedeki onaysiz maddede yalniz listedekiler
//  karar verir (davet listeyi genisletmez). Listeden cikan kisi eski oyunu yalniz
//  geri alabilir (geri cekme bu denetimden gecmez).
async function assertListedApprover(db, pid, entityType, entity, userId) {
  if (entity.approvalStatus === 'Approved') return;
  const list = await listedApprovers(db, pid, entityType, entity.id);
  if (list && !list.has(userId))
    throw bad('Bu maddenin belgesindeki onaylayanlar arasında değilsiniz.', 403, 'APPROVER_NOT_LISTED');
}

//  Oy verebilir mi? Issue #126: onaya DAVET EDILEN kullanici proje uyesi
//  olmasa da oyunu kullanabilir — davetin amaci tam olarak budur.
//  Aksi halde: proje uyeligi + PROJE ROLUNUN o bilesende approve izni (Faz 0).
//  DIKKAT: yalnizca davetten dogan satir (invitedById dolu) muafiyet saglar;
//  projeden cikarilmis uyenin gecmis oy satiri yeniden oy hakki VERMEZ.
async function assertCanVote(pid, entityType, entity, user, existingRow) {
  if (existingRow?.invitedById) return true; // onaya davet edilmis
  const role = await resolveProjectRole(prisma, pid, user.id);
  if (!role || role.user?.isActive === false || user.roleKey === 'admin')
    throw bad('Bu projeye erişim yetkiniz yok.', 403);
  if (!canApproveComponent(role.permissions, componentKeyOf(entityType, entity.type)))
    throw bad('Bu bileşen için onaylama yetkiniz yok.', 403);
  return true;
}

//  Oturum kullanicisini (ve varsa mevcut oy satirini) getirir.
async function currentVoter(req) {
  const userId = req.auth?.userId;
  if (!userId) throw bad('Geçersiz kimlik.', 401);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw bad('Kullanıcı bulunamadı.', 401);
  return user;
}

//  Oy transaction'i icinde (proje kilidi altinda) guncel kayit ve oy satiri; kilit
//  durumu yeniden denetlenir.
async function voteStateTx(tx, pid, entityType, entityId, voterId, isPM) {
  const model = entityType === 'requirement' ? 'requirement' : 'testCase';
  const [current, row] = await Promise.all([
    tx[model].findUnique({ where: { id: entityId } }),
    tx.approval.findFirst({ where: { projectId: pid, entityType, entityId, voterId } }),
  ]);
  if (!current || current.projectId !== pid) throw bad('Kayıt bulunamadı.', 404);
  if (current.locked && !isPM)
    throw bad('Bu kayıt onaylandı ve kilitli. Yalnızca Proje Yürütücüsü kilidi açabilir.', 403, 'APPROVAL_LOCKED');
  return { current, row };
}

// 07-belge-onayi (5.2): madde basi onay yolu kapandi. Belgedeki madde belge turuyla onaylanir
// (409 APPROVAL_VIA_DOCUMENT); hicbir belgede olmayan madde onaya gidemez (409 NOT_IN_DOCUMENT).
async function assertItemApprovalClosed(pid, entityType, entityId, { allowLoose = false } = {}) {
  const placement = await withAccessScope(5, () => documentPlacementOf(prisma, pid, entityType, entityId));
  if (placement)
    throw bad(
      'Bu madde bir belgede: onay belge düzeyinde verilir (belgenin Onay penceresi).',
      409,
      'APPROVAL_VIA_DOCUMENT',
      { documentId: placement.documentId },
    );
  if (!allowLoose)
    throw bad('Bu madde hiçbir belgede değil. Onaya göndermek için bir belgeye yerleştirin.', 409, 'NOT_IN_DOCUMENT');
}

// Oy ver / degistir / geri cek. Kilitliyken yalnizca PM degistirebilir.
// Issue #97: tamamen User tabanli — voterId her zaman User UUID.
// Issue #126: body'ye `decision` ('approve' | 'reject') ve `comment` eklendi;
// `action: 'withdraw'` oyu acikca geri ceker. Eski sozlesme (yalnizca
// entityType+entityId) KORUNUR: tekrar cagri onay <-> geri cekme toggle'idir.
app.post(
  '/api/projects/:pid/approvals/vote',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId, action, comment } = req.body || {};
    const decision = req.body?.decision;
    if (decision && !VOTE_DECISIONS.includes(decision))
      throw bad('decision değeri approve, reject veya changes olmalıdır.', 400, 'INVALID_FIELD');
    const batchId = cleanBatchId(req.body?.batchId);
    // "Duzenleme iste" gerekcesiz verilemez (eski yorum yeni istek yerine gecmez).
    if (decision === DECISION.CHANGES && action !== 'withdraw') assertChangesComment(comment);
    const entity = await loadApprovalEntity(pid, entityType, entityId);
    await assertItemApprovalClosed(pid, entityType, entity.id, { allowLoose: action === 'withdraw' });
    const user = await currentVoter(req);
    // Faz 0: kilitli kaydi yalniz BU projenin lideri degistirebilir.
    const isPM = isProjectLead(req);
    const voterId = user.id;
    const voterName = user.name;
    const existing = await prisma.approval.findFirst({
      where: { projectId: pid, entityType, entityId, voterId },
    });
    await assertCanVote(pid, entityType, entity, user, existing);
    if (entity.locked && !isPM)
      throw bad('Bu kayıt onaylandı ve kilitli. Yalnızca Proje Yürütücüsü kilidi açabilir.', 403, 'APPROVAL_LOCKED');

    // Hedef karar: acik `decision` > toggle (eski davranis).
    // Toggle yalnizca fiilen OY VERILMIS satirda geri cekmeye doner; bekleyen
    // davet ('pending') satiri bir oy DEGILDIR, toggle onu onaya cevirir.
    const hasVote = existing && decisionOf(existing) !== DECISION.PENDING;
    const withdraw = action === 'withdraw' || (!decision && hasVote);
    let state;
    if (withdraw) {
      if (!existing) throw bad('Geri çekilecek oy yok.', 404, 'NOT_FOUND');
      state = await projectTx(pid, async (tx) => {
        const { row } = await voteStateTx(tx, pid, entityType, entityId, voterId, isPM);
        if (!row) throw bad('Geri çekilecek oy yok.', 404, 'NOT_FOUND');
        if (row.invitedById) {
          // Davetten dogan satir SILINMEZ: davet korunsun diye 'pending'e doner.
          await tx.approval.update({
            where: { id: row.id },
            data: { decision: DECISION.PENDING, comment: null, requested: false, ...NO_SIGNATURE },
          });
        } else {
          await tx.approval.delete({ where: { id: row.id } });
        }
        await audit(
          pid,
          {
            action: 'APPROVAL_WITHDRAW',
            entityType,
            entityId,
            textId: entity.text_id,
            actor: voterId,
            message: `Onay geri çekildi: ${voterName}.`,
          },
          tx,
        );
        return recomputeApprovalTx(tx, pid, entityType, entityId, { reopen: true });
      });
    } else {
      await assertListedApprover(prisma, pid, entityType, entity, user.id);
      const target = decision || DECISION.APPROVE;
      // Faz 2: politika approvalRequiresClosedReview acikken ONAY oyu, kapanmis
      // gozden gecirme (guncel surum) + acik engelleyici/onemli bulgu yok sarti ister.
      if (target === DECISION.APPROVE) await assertReviewGate(prisma, pid, entityType, entity);
      // Asama 6: politika approvalRequiresQuality acikken acik ENGELLEYICI kalite bulgusu olmamali.
      if (target === DECISION.APPROVE) await assertQualityGate(prisma, req, pid, entityType, entity.id);
      // TRC-04/05: dort goz + elektronik imza (proje politikasi); transaction'dan ONCE.
      const sig = await authorizeVote(prisma, {
        pid,
        entityType,
        entity,
        user,
        decision: target,
        password: req.body?.password,
        getDirectory: () => ldapSettings.current(),
      });
      const returned = target === DECISION.REJECT || target === DECISION.CHANGES;
      const returnedComponent = returned ? componentKeyOf(entityType, entity.type, await getModel(prisma, pid)) : null;
      state = await projectTx(pid, async (tx) => {
        const { row, current } = await voteStateTx(tx, pid, entityType, entityId, voterId, isPM);
        // Kilit altinda yeniden: liste ya da kayit bu arada degismis olabilir.
        await assertListedApprover(tx, pid, entityType, current, voterId);
        // Yorum yalnizca acikca gonderildiyse yazilir; gonderilmezse mevcut
        // yorum korunur (oy degistirmek yorumu silmesin). Istisna: duzenleme
        // istegi geri alinip baska karara gecilirse eski istek metni tasinmaz.
        const dropRequestText = row && decisionOf(row) === DECISION.CHANGES && target !== DECISION.CHANGES;
        const data = {
          decision: target,
          ...sig,
          ...(comment === undefined ? (dropRequestText ? { comment: null } : {}) : { comment: cleanComment(comment) }),
        };
        if (row) {
          await tx.approval.update({ where: { id: row.id }, data });
        } else {
          await tx.approval.create({
            data: {
              projectId: pid,
              entityType,
              entityId,
              voterId,
              voterName: voterName || voterId,
              ...data,
            },
          });
        }
        await audit(
          pid,
          {
            ...voteAuditEntry(target, voterName, cleanComment(comment), batchId),
            entityType,
            entityId,
            textId: entity.text_id,
            actor: voterId,
          },
          tx,
        );
        const next = await recomputeApprovalTx(tx, pid, entityType, entityId);
        if (returned)
          await notifyReturnedTx(tx, pid, {
            entityType,
            entity,
            component: returnedComponent,
            voter: { id: voterId, name: voterName },
            decision: target,
            comment: cleanComment(comment),
          });
        return next;
      });
    }
    res.json(state);
  }),
);

// Onay yorumu ("Yorum Ekle"): yorum KENDI oy kaydina baglanir, boylece
// panelde hangi oyla iliskili oldugu gorunur. Oyu/daveti olmayan kullanici
// yorum ekleyemez — baglanacagi bir oy kaydi yoktur.
app.post(
  '/api/projects/:pid/approvals/comment',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId, comment } = req.body || {};
    const entity = await loadApprovalEntity(pid, entityType, entityId);
    const user = await currentVoter(req);
    const existing = await prisma.approval.findFirst({
      where: { projectId: pid, entityType, entityId, voterId: user.id },
    });
    if (!existing)
      throw bad('Yorum eklemek için önce onay listesinde olmalısınız.', 403, 'APPROVAL_MEMBERSHIP_REQUIRED');
    if (decisionOf(existing) === DECISION.CHANGES) assertChangesComment(comment);
    const text = cleanComment(comment);
    await prisma.approval.update({ where: { id: existing.id }, data: { comment: text } });
    await audit(pid, {
      action: 'APPROVAL_COMMENT',
      entityType,
      entityId,
      textId: entity.text_id,
      actor: user.id,
      message: text ? `Onay yorumu eklendi (${user.name}): "${text}".` : `Onay yorumu kaldırıldı (${user.name}).`,
    });
    res.json({ ok: true, comment: text });
  }),
);

// Onaya davet et: bilesende onay YETKISI olan bir kullaniciyi bu kaydin onay
// listesine ekler ('pending' oy yuvasi). Bekleyen davet konsensusu BLOKLAR —
// davet edilen oy verene kadar kayit kilitlenmez.
app.post(
  '/api/projects/:pid/approvals/invite',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId, userId } = req.body || {};
    assertIdString(userId, 'userId');
    const entity = await loadApprovalEntity(pid, entityType, entityId);
    const inviter = await currentVoter(req);
    await assertItemApprovalClosed(pid, entityType, entity.id);
    // TRC-01: kilitli (onaylanmis) kayda davet, kaydi Beklemede'ye dusurur ve
    // kilidi acar — bu yalniz PM'in yetkisidir.
    const inviterIsPM = await isRequestPM(req);
    if (entity.locked && !inviterIsPM)
      throw bad(
        'Bu kayıt onaylandı ve kilitli. Kilitli kayda yalnızca Proje Yürütücüsü davet gönderebilir.',
        403,
        'APPROVAL_LOCKED',
      );
    // Davet edebilmek icin davet edenin de bu kayitta soz hakki olmali:
    // PM veya bilesende onay yetkisi olan proje uyesi.
    await assertCanVote(pid, entityType, entity, inviter, null);
    const compKey = componentKeyOf(entityType, entity.type);
    const capable = await approveCapableUsers(pid, compKey);
    const invitee = capable.find((u) => u.id === userId);
    if (!invitee) throw bad('Bu kullanıcının bu bileşende onay yetkisi yok.', 400, 'APPROVAL_INVITEE_INELIGIBLE');
    const existing = await prisma.approval.findFirst({
      where: { projectId: pid, entityType, entityId, voterId: userId },
    });
    if (existing) throw bad('Bu kullanıcı zaten onay listesinde.', 409, 'UNIQUE_VIOLATION');
    // Faz 3: kilitli kayda davet kilidi ACAR -> imza politikasi aciksa kilit
    // acma gibi elektronik imza (govdede `password`) gerekir.
    const unlockSig = entity.locked
      ? await authorizeSignedAction(prisma, {
          pid,
          userId: inviter.id,
          password: req.body?.password,
          meaning: 'unlock',
          getDirectory: () => ldapSettings.current(),
        })
      : null;
    const state = await projectTx(pid, async (tx) => {
      await tx.approval.create({
        data: {
          projectId: pid,
          entityType,
          entityId,
          voterId: userId,
          voterName: invitee.name || userId,
          decision: DECISION.PENDING,
          invitedById: inviter.id,
        },
      });
      await audit(
        pid,
        {
          action: 'APPROVAL_INVITE',
          entityType,
          entityId,
          textId: entity.text_id,
          actor: inviter.id,
          message: `Onaya davet edildi: ${invitee.name} (davet eden: ${inviter.name}).`,
        },
        tx,
      );
      // Faz 2 (IP-2.3): davet edilene "onay istendi" bildirimi.
      await notify(tx, {
        projectId: pid,
        type: 'approval_requested',
        recipients: [userId],
        actorId: inviter.id,
        actorName: inviter.name,
        item: {
          entityType,
          entityId,
          code: entity.text_id,
          clearanceLevel: entity.clearanceLevel ?? 1,
          component: compKey,
        },
        title: `${entity.text_id} için onayınız istendi (${inviter.name})`,
        body: labelOf(entity).slice(0, 200),
        mailLine: `${entity.text_id} için onayınız istendi (${inviter.name}).`,
        target: { page: 'item', projectId: pid, entityType, entityId },
      });
      // Bekleyen davet konsensusu bloklar: kilitli kayit Beklemede'ye duser.
      // Bu ortuk kilit acma AYRICA ve acikca audit'e yazilir.
      if (entity.locked) {
        await audit(
          pid,
          {
            action: 'UNLOCK',
            entityType,
            entityId,
            textId: entity.text_id,
            actor: inviter.id,
            message:
              `Kilit açıldı ve ${invitee.name} adlı kullanıcıya onay daveti gönderildi. Durum Beklemede.` +
              (unlockSig ? ' (elektronik imzalı)' : ''),
          },
          tx,
        );
      }
      return recomputeApprovalTx(tx, pid, entityType, entityId);
    });
    res.json(state);
  }),
);

// Bekleyen (oy verilmemis) daveti geri al: davet eden, proje lideri ya da Yonetici.
// Davetli proje uyesi degilse oy ucuna (proje erisim denetimi) ulasamaz; aksi halde
// bekleyen yuvasi konsensusu kalici olarak bloklardi. Oy verilmis satira dokunulmaz.
app.post(
  '/api/projects/:pid/approvals/invite/withdraw',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId, userId } = req.body || {};
    assertIdString(userId, 'userId');
    const entity = await loadApprovalEntity(pid, entityType, entityId);
    const actor = await currentVoter(req);
    const state = await projectTx(pid, async (tx) => {
      const row = await tx.approval.findFirst({ where: { projectId: pid, entityType, entityId, voterId: userId } });
      if (!row || !row.invitedById || decisionOf(row) !== DECISION.PENDING)
        throw bad('Geri çekilecek bekleyen davet yok.', 404, 'NOT_FOUND');
      const mayWithdraw =
        row.invitedById === actor.id || isProjectLead(req) || req.projectAccess?.roleKey === OVERSIGHT_ROLE;
      if (!mayWithdraw)
        throw bad(
          'Daveti yalnızca davet eden, Proje Yürütücüsü veya Yönetici geri çekebilir.',
          403,
          'PERMISSION_DENIED',
        );
      await tx.approval.delete({ where: { id: row.id } });
      await audit(
        pid,
        {
          action: 'APPROVAL_SLOT_DROP',
          entityType,
          entityId,
          textId: entity.text_id,
          actor: actor.id,
          oldValue: DECISION.PENDING,
          message: `Onay daveti geri çekildi: ${row.voterName || row.voterId} (geri çeken: ${actor.name}).`,
        },
        tx,
      );
      return recomputeApprovalTx(tx, pid, entityType, entityId);
    });
    res.json(state);
  }),
);

// K7 (TRC-08/DOM-01): "Reddet" artik YALNIZ inceleme/onay eksenindedir —
// test TANIMINI reddeder (oy yuvasina 'reject' yazar -> konsensus bloklanir,
// onay Beklemede, kilit acik: tanim duzeltilebilsin). Dogrulama hukmune
// (status/verificationStatus) DOKUNMAZ: "Failed" hukmu yalniz kosum kaydiyla
// (POST /testcases/:id/runs, result='Failed') verilir. Govdede hukum
// istenirse (result/status) 409 VERDICT_REQUIRES_RUN doner.
// Onaylamanin aksine TAM konsensus gerekmez: approve izinli TEK kisi yeter.
app.post(
  '/api/projects/:pid/approvals/reject',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityId } = req.body || {};
    assertIdString(entityId, 'entityId');
    if (req.body?.result !== undefined || req.body?.status !== undefined)
      throw Object.assign(
        new Error(
          'Test hükmü (Failed) yalnızca koşum kaydıyla verilir: POST /testcases/:id/runs { result: "Failed" }.',
        ),
        { status: 409, code: 'VERDICT_REQUIRES_RUN' },
      );
    const entity = await prisma.testCase.findUnique({ where: { id: entityId } });
    if (!entity || entity.projectId !== pid) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
    await assertItemApprovalClosed(pid, 'testcase', entity.id);
    if (entity.locked && !(await isRequestPM(req)))
      throw bad('Bu kayıt onaylandı ve kilitli. Yalnızca Proje Yürütücüsü kilidi açabilir.', 403, 'APPROVAL_LOCKED');
    await assertApprovePermission(req, pid, 'testcase', entity);
    const rejecter = await prisma.user.findUnique({ where: { id: actorOf(req) } });
    if (rejecter) await assertListedApprover(prisma, pid, 'testcase', entity, rejecter.id);
    const sig = rejecter
      ? await authorizeVote(prisma, {
          pid,
          entityType: 'testcase',
          entity,
          user: rejecter,
          decision: DECISION.REJECT,
          password: req.body?.password,
          getDirectory: () => ldapSettings.current(),
        })
      : {};
    const returnedComponent = componentKeyOf('testcase', entity.type, await getModel(prisma, pid));
    const state = await projectTx(pid, async (tx) => {
      if (rejecter) {
        const current = await tx.testCase.findUnique({ where: { id: entityId } });
        await assertListedApprover(tx, pid, 'testcase', current, rejecter.id);
      }
      await tx.testCase.update({
        where: { id: entityId },
        data: { approvalStatus: 'Pending', locked: false },
      });
      // Issue #126: reddin KIMDEN geldigi kayitta gorunur — reddeden kendi oy
      // yuvasina 'reject' yazar (konsensusu bloklar).
      if (rejecter) {
        const own = await tx.approval.findFirst({
          where: { projectId: pid, entityType: 'testcase', entityId, voterId: rejecter.id },
        });
        const data = {
          decision: DECISION.REJECT,
          ...sig,
          // Yorum yalnizca gonderildiyse yazilir; gonderilmezse onceki korunur
          // (onceki bir duzenleme istegiyse tasinmaz).
          ...(req.body?.comment !== undefined
            ? { comment: cleanComment(req.body.comment) }
            : own && decisionOf(own) === DECISION.CHANGES
              ? { comment: null }
              : {}),
        };
        if (own) {
          await tx.approval.update({ where: { id: own.id }, data });
        } else {
          await tx.approval.create({
            data: {
              projectId: pid,
              entityType: 'testcase',
              entityId,
              voterId: rejecter.id,
              voterName: rejecter.name || rejecter.id,
              ...data,
            },
          });
        }
        await notifyReturnedTx(tx, pid, {
          entityType: 'testcase',
          entity,
          component: returnedComponent,
          voter: { id: rejecter.id, name: rejecter.name },
          decision: DECISION.REJECT,
          comment: cleanComment(req.body?.comment),
        });
      }
      await audit(
        pid,
        {
          action: 'TEST_REJECT',
          entityType: 'testcase',
          entityId,
          textId: entity.text_id,
          actor: actorOf(req),
          field: 'approvalStatus',
          oldValue: entity.approvalStatus,
          newValue: 'Pending',
          message: `Test tanımı reddedildi (inceleme, doğrulama hükmü değişmedi): "${labelOf(entity)}".`,
        },
        tx,
      );
      return recomputeApprovalTx(tx, pid, 'testcase', entityId);
    });
    res.json(state);
  }),
);

// PM kilit acar: PM'in onayini geri ceker -> durum Beklemede'ye doner.
app.post(
  '/api/projects/:pid/approvals/unlock',
  requirePM,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId } = req.body || {};
    // TRC-03: once kayit dogrulanir (olmayan kayit icin audit YAZILMAZ),
    // gerekce zorunludur ve kilit acma TUM oylari sifirlar.
    const entity = await loadApprovalEntity(pid, entityType, entityId);
    // 07-belge-onayi: onayi tamamlanmis belgedeki madde tek tek acilmaz; belge yeniden acilir.
    const placed = await withAccessScope(5, () => documentPlacementOf(prisma, pid, entityType, entity.id));
    if (placed) {
      const [d] = await prisma.$queryRaw`
        SELECT "status", "approvalCompletedAt" FROM "Document" WHERE id = ${placed.documentId}`;
      if (d && (d.status === 'approved' || d.approvalCompletedAt))
        throw bad(
          'Bu madde onaylı bir belgede. Kilidi açmak için belgeyi yeniden açın (Yeniden aç).',
          409,
          'DOCUMENT_REOPEN_REQUIRED',
          { documentId: placed.documentId },
        );
    }
    const reason = requireReason(req);
    // Faz 3: imza politikasi aciksa kilit acma da oylar gibi parola ile imzalanir.
    const sig = await authorizeSignedAction(prisma, {
      pid,
      userId: actorOf(req),
      password: req.body?.password,
      meaning: 'unlock',
      getDirectory: () => ldapSettings.current(),
    });
    const model = entityType === 'requirement' ? 'requirement' : 'testCase';
    const state = await projectTx(pid, async (tx) => {
      const count = await resetVotes(tx, pid, entityType, entity.id);
      const beforeUnlock = await tx[model].findUnique({ where: { id: entity.id } });
      await tx[model].update({ where: { id: entity.id }, data: { approvalStatus: 'Pending', locked: false } });
      // 5b: yasam dongusu resetState (varsayilan: Gozden gecirmede); oy / kilit davranisi ayni.
      await applyApprovalResetTx(tx, pid, entityType, beforeUnlock, {
        actor: actorOf(req),
        actorName: await authorNameOf(req),
        reason,
      });
      await audit(
        pid,
        {
          action: 'UNLOCK',
          entityType,
          entityId: entity.id,
          textId: entity.text_id,
          actor: actorOf(req),
          reason,
          oldValue: String(count),
          message: `Kilit açıldı ve ${count} oy sıfırlandı. Durum Beklemede.${sig ? ' (elektronik imzalı)' : ''}`,
        },
        tx,
      );
      return recomputeApprovalTx(tx, pid, entityType, entityId);
    });
    res.json(state);
  }),
);

// Onay detayi: her gerekli oy verenin karari + bekleyenler + davet adaylari.
// Issue #97: oy verenler User tabanli (PM'ler + approve izinli uyeler).
// Issue #126: bu uc artik SADECE PM'in "Onay Detayi" modalini degil, kayit
// detayindaki (ViewModal) kalici Onaylar panelini de besler — bu yuzden proje
// kapsaminda okuyan HER kullaniciya aciktir. Eski alanlar (voters[].voted,
// locked, approvalStatus) sozlesme geregi KORUNUR; yenileri eklenmistir.
app.get(
  '/api/projects/:pid/approvals/matrix',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId } = req.query;
    const entity = await loadApprovalEntity(pid, entityType, String(entityId || ''));
    await canEntity(req, 'read', entityType, entity);
    const { requiredVoters } = await requiredVotersFor(pid, entityType, entity);
    const approvals = await prisma.approval.findMany({
      where: { projectId: pid, entityType, entityId: String(entityId) },
    });
    // Havuz disindaki satirlarin (davet edilen / projeden ayrilmis) rolunu
    // gosterebilmek icin adlari tek sorguda cozeriz (N+1 yok).
    const poolIds = new Set(requiredVoters.map((v) => v.id));
    const outsideIds = approvals.map((a) => a.voterId).filter((id) => !poolIds.has(id));
    const outsideUsers = outsideIds.length
      ? await prisma.user.findMany({
          where: { id: { in: outsideIds } },
          select: { id: true, name: true, roleKey: true, role: true },
        })
      : [];
    const outsideById = new Map(outsideUsers.map((u) => [u.id, u]));
    const enriched = approvals.map((a) => {
      const u = outsideById.get(a.voterId);
      return {
        ...a,
        voterName: a.voterName || u?.name || a.voterId,
        voterRole: u ? u.roleKey || u.role : undefined,
      };
    });
    const placement = await documentPlacementOf(prisma, pid, entityType, entity.id);
    const summary = summarizeApprovals(requiredVoters, enriched, {
      ...(await consensusOptions(prisma, pid, entityType, entity)),
      ...approverSelection(entity.approvalStatus, approvals, placement?.approverIds),
    });
    // Belge kimligi yalniz belgeyi gorebilen okura verilir (istek kapsamli sorgu).
    const doc = placement
      ? await prisma.document.findFirst({
          where: { id: placement.documentId, projectId: pid },
          select: { id: true, code: true, title: true },
        })
      : null;
    // Davet adaylari: bilesende onay yetkisi olan, listede HENUZ olmayanlar.
    const compKey = componentKeyOf(entityType, entity.type);
    const listed = new Set(summary.rows.map((r) => r.voterId));
    const candidates = (placement ? [] : await approveCapableUsers(pid, compKey))
      .filter((u) => !listed.has(u.id))
      .map((u) => ({ id: u.id, name: u.name, role: u.roleName || '-' }));
    // U32: politika approvalRequiresClosedReview acikken onay kapisi onceden bildirilir (oy ucundaki
    // 409 REVIEW_REQUIRED ile ayni degerlendirme; okuyanin goremedigi bulgunun kimligi verilmez).
    const reviewGate =
      entity.approvalStatus !== 'Approved' && (await reviewGateEnabled(prisma, pid))
        ? ((await reviewGateBulk(prisma, pid, [{ entityType, id: entity.id, version: entity.version }])).get(
            entity.id,
          ) ?? null)
        : null;
    res.json({
      approvalStatus: entity.approvalStatus,
      reviewGate,
      locked: entity.locked,
      // Onaylayanlar belirli mi (belge listesi / dondurulmus onay; voters[].required).
      selective: summary.selective,
      // Onaysiz kayitta listede yeterli onaylayan yok.
      uncovered: entity.approvalStatus !== 'Approved' && summary.uncovered,
      // Madde bir belgedeyse onaya gonderme ve onaylayanlar belgeden yonetilir.
      document: placement
        ? {
            id: doc?.id ?? null,
            code: doc?.code ?? null,
            title: doc?.title ?? null,
            listed: placement.approverIds.length > 0,
          }
        : null,
      // 07-belge-onayi: maddenin onayi belge turunundur (acik ya da son tur).
      documentRound: doc ? await documentRoundOfItem(pid, doc) : null,
      // Belgesiz madde onaya gidemez (409 NOT_IN_DOCUMENT); belgedeki madde belgeden onaylanir.
      approvalVia: placement ? 'document' : 'none',
      textId: entity.text_id,
      title: entity.title,
      // Geriye donuk: ApprovalMatrixModal bu diziyi `voted` alaniyla okur.
      voters: summary.rows,
      approvers: summary.approvers,
      rejecters: summary.rejecters,
      changeRequesters: summary.changeRequesters,
      waiting: summary.waiting,
      counts: {
        approved: summary.approvedCount,
        rejected: summary.rejectedCount,
        changes: summary.changesCount,
        pending: summary.pendingCount,
      },
      consensus: summary.consensus,
      candidates,
      // Panelin "bu benim satirim mi" kararini sunucu verir (× ve yorum
      // aksiyonlari yalnizca ilgili yetkili kullanici icin acilir).
      currentUserId: req.auth?.userId || null,
    });
  }),
);

// --- 404 ---
app.use((req, res) => res.status(404).json({ error: `Bulunamadı: ${req.method} ${req.path}` }));
// --- Merkezi hata ara katmani (4 argumanli; JSON, yigin izi yok) ---
app.use(bodyErrorHandler);

// Test ortaminda (node:test + supertest) dinlemeye kapilmayalim; app disa
// aktarilir, supertest kendi portunu yonetir.
if (process.env.NODE_ENV !== 'test') {
  // Tur 2 (E11): yakalanmamis hatalar yapilandirilmis gunluge yazilir; surec Node varsayilani
  // gibi sifirdan farkli kodla cikar (yarim durumda calismaya devam etmez). Yalniz ana sunucuda.
  process.on('unhandledRejection', (reason) => {
    logger.error('process.unhandled_rejection', { err: reason });
    process.exit(1);
  });
  process.on('uncaughtException', (e, origin) => {
    logger.error('process.uncaught_exception', { origin, err: e });
    process.exit(1);
  });
  let projectWorkers = [];
  let lastRefreshPrune = 0;
  // Do not serve requests with an incomplete security schema or missing labels.
  verifySecuritySchema(prisma)
    // AUTH-25: kayitli LDAP ayari okunamiyorsa (JWT_SECRET / LDAP_SETTINGS_KEY
    // degisti) backend YINE acilir: dizin girisi 503 ile kapali kalir (yerele
    // dusus yok), yerel admin kurtarma hesabi girip ayari sifirlayabilir
    // (DELETE /api/admin/ldap). Eskiden surec hic acilmiyordu (tek care elle SQL).
    .then(() =>
      ldapSettings.current().catch((e) => {
        if (e?.code !== 'LDAP_SETTINGS_UNREADABLE') throw e;
        logger.warn('startup.ldap_settings_unreadable', {
          note: 'Dizin girisi kapali; yerel admin ile giris yapip LDAP ayarini yeniden kaydedin ya da sifirlayin.',
        });
      }),
    )
    .then(() => ensureSystemRoles(prisma))
    .then(() => reconcileUserRoles(prisma, { log: (counts) => logger.info('startup.user_roles_migrated', counts) }))
    .then(() => enableLowerLevelIngestion(prisma))
    .then((n) => {
      if (n) logger.info('startup.doc_types_ingestion_enabled', { count: n });
    })
    .then(() => warnLegacyRoleRecords(prisma))
    .then(() => migrateLegacyTestStatusFilters(prisma))
    .then((n) => {
      if (n) logger.info('startup.views_migrated', { count: n });
    })
    .then(() => flagDefaultCredentialAccounts(prisma))
    .then((flagged) => {
      if (flagged.length) logger.warn('startup.default_credentials_flagged', { users: flagged });
    })
    .then(() => backfillAssignees(prisma))
    .then(({ requirements, testCases }) => {
      if (requirements + testCases > 0) logger.info('startup.assignee_backfill', { requirements, testCases });
    })
    .then(() => recomputeAllVerdicts())
    // Faz 2: eski duz yorumlar zincirlere (idempotent, defter 'comment-threads-v1').
    .then(() => migrateCommentThreads(prisma))
    .then(({ threads }) => {
      if (threads) logger.info('startup.comment_threads_migrated', { threads });
    })
    .then(() => {
      // Faz 2: giden kutusu gondericisi + gozden gecirme hatirlaticilari (istekleri bloklamaz).
      projectWorkers = [
        startQualityJobWorker(),
        startQualityCandidateJobWorker(),
        startAuditPackageJobWorker(),
        startReportRetentionWorker(prisma, { onError: (e) => logger.warn('retention.scan_failed', { err: e }) }),
      ];
      startBackgroundLoop(prisma, smtpSettings, {
        intervalMs: Math.max(Number(process.env.MAIL_LOOP_INTERVAL_MS) || 60_000, 5_000),
        // Adim 10: gunluk olcum anlik goruntusu ve zamani gelen raporlar (idempotent).
        tasks: [
          () => runReviewReminders(prisma),
          // 50 madde (31): onay son tarihi hatirlaticilari (ayni dongu ve kural).
          () => runApprovalReminders(prisma),
          () => runLocalReviewReminders(prisma),
          () => runDailySnapshots(prisma),
          () => runDueScheduledReports(prisma),
          // Adim 11: dis sistem is kuyrugu + periyodik cekme (uc yoksa hicbir sey yapmaz).
          () => runIntegrationSync(prisma),
          // Tur 2 (O9): suresi dolmus refresh token satirlari (saatte bir).
          async () => {
            if (Date.now() - lastRefreshPrune < 60 * 60 * 1000) return;
            lastRefreshPrune = Date.now();
            const count = await pruneRefreshTokens(prisma);
            if (count) logger.info('refresh_tokens.pruned', { count });
            // Remove temporary editor data even after the optional service is disabled.
            await prisma.euroOfficeSession.deleteMany({ where: { expiresAt: { lte: new Date() } } });
          },
          async () => markBackgroundTick(),
        ],
      });
    })
    .then(() => {
      const server = app.listen(PORT, () =>
        logger.info('startup.listening', { port: PORT, url: `http://localhost:${PORT}/api` }),
      );
      startCmsOutboxWorker();
      startReviewDelivery(prisma);
      // PERF-18 (Asama 5): yarim govdeli / yavas istemciler soketi sonsuza dek tutmasin.
      server.headersTimeout = 30_000;
      server.requestTimeout = 300_000;
      server.on('error', (e) => {
        logger.error('startup.listen_failed', { code: e?.code, err: e });
        process.exit(1);
      });
      // OPS-04 (Asama 5): SIGTERM/SIGINT'te yeni baglanti kabul edilmez, ucustaki
      // istekler biter, Prisma baglantisi kapanir; 25 sn'de bitmezse zorla cikis.
      let stopping = false;
      const shutdown = (signal) => {
        if (stopping) return;
        stopping = true;
        logger.info('shutdown.signal', { signal });
        const force = setTimeout(() => process.exit(1), 25_000);
        force.unref();
        const workersStopped = Promise.allSettled(projectWorkers.map((worker) => worker.stop()));
        server.close(async () => {
          await workersStopped;
          clearTimeout(force);
          await prisma.$disconnect().catch(() => {});
          process.exit(0);
        });
        server.closeIdleConnections?.();
      };
      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
    })
    .catch(async (e) => {
      // Tur 2 (O16): zamanlayicilar baslamis olsa da dinlemeyen surec ayakta kalmaz.
      logger.error('startup.failed', { message: e?.message || 'Baslatma hatasi', err: e });
      await prisma.$disconnect().catch(() => {});
      process.exit(1);
    });
}
// NOT: ReqIF/.reqifz/.xml ice aktarma ucu burada DEGIL, traceability.js'de
// ('/api/projects/:pid/traceability/import/reqif') — frontend'in fiilen
// cagirdigi tek yer orasi. Bu route eskiden burada da tekrarlanmis
// (kopya/olu kod) haldeydi; kafakarisikligi ve mantik sapmasini onlemek
// icin kaldirildi.

export default app;
