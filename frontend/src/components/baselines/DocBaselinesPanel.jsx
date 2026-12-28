// ============================================================================
//  DocBaselinesPanel.jsx — Belge görünümünün "Baseline'lar" yan paneli: belgenin baseline'ları, imza
//  durumu ve eylemler (Baseline al, Karşılaştır, İmzala / imza durumu, Dışa aktar, Belgeyi bu
//  baseline'a döndür, Zincir uyumu). Karşılaştırma ve ayrıntı tam sayfaya (spec-baselines) gider.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { Button, EmptyState, SidePanel, SkeletonRows } from '../ui/index.js'
import BaselineList from './BaselineList.jsx'
import { qdmsText } from '../../i18n/qdms.js'
import { useBaselineDialogs } from './BaselineDialogs.jsx'
import { LIVE } from '../../services/docBaselineService.js'
import { useExpertModule } from '../../hooks/useExpertModules.js'
import {
  auditBaselinesForDocument,
  auditPackageCreateSearch,
} from '../../pages/auditPackages/auditPackageEntries.js'

export default function DocBaselinesPanel({
  projectId,
  doc,
  api,
  onClose,
  onNavigate,
  onChanged,
  onAfterRestore,
  // Belge sayfası "Baseline’a hazırlık" listesini burada gösterir (başlıkta yalnız rozet vardır).
  readiness = null,
  readOnly = false,
  qdmsBaselineId,
}) {
  const { t, lang } = useLang()
  const { isProjectLead, currentUser, can } = useAuth()
  const [showSafety, setShowSafety] = useState(false)
  const d = useBaselineDialogs({
    readOnly,
    qdmsBaselineId,
    projectId,
    doc,
    reload: api.reload,
    onChanged,
    onAfterRestore,
  })
  const rows = api.data.filter((b) => showSafety || b.kind !== 'safety')
  // Denetim paketi uzman modüldür (varsayılan kapalı): kapalıyken oluşturma düğmesi sunulmaz.
  const auditModuleOn = useExpertModule('auditPackage', projectId)
  const canPackage =
    auditModuleOn &&
    isProjectLead &&
    can?.('read') &&
    !api.loading &&
    !api.error &&
    auditBaselinesForDocument(api.data, doc.id).length > 0
  const go = (search) => onNavigate('spec-baselines', `doc=${encodeURIComponent(doc.id)}${search}`)
  return (
    <SidePanel
      title={t('bl.panel.title')}
      closeLabel={t('view.close')}
      onClose={onClose}
      testId="baselines-panel"
      actions={
        <Button size="sm" className="mr-1" onClick={() => go('')} data-testid="baselines-fullview">
          {t('bl.panel.full')}
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-ui-line px-3 py-2">
        {readOnly && <p className="text-xs text-ui-text-2">{qdmsText(lang)('readOnly')}</p>}
        {canPackage && (
          <Button
            size="sm"
            onClick={() => onNavigate('audit-packages', auditPackageCreateSearch(doc.id))}
            data-testid="baseline-create-audit-package"
          >
            {t('auditPackage.new')}
          </Button>
        )}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-ui-text-2">
          <input
            type="checkbox"
            checked={showSafety}
            onChange={(e) => setShowSafety(e.target.checked)}
            data-testid="baseline-show-safety"
          />
          {t('bl.panel.showSafety')}
        </label>
      </div>
      {api.error && (
        <p role="alert" className="m-2 rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err">
          {api.error.message}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Yükseklik sınırlı: uzun bulgu listesi baseline listesini aşağıya gömmesin. */}
        {readiness && (
          <div
            className="max-h-[40vh] overflow-y-auto border-b border-ui-line p-2"
            data-testid="baselines-readiness-area"
          >
            {readiness}
          </div>
        )}
        {api.loading ? (
          <SkeletonRows rows={4} label={t('app.loading')} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={t('bl.list.empty')}
            hint={
              <>
                {isProjectLead && !readOnly ? t('bl.list.emptyHint') : t('bl.list.emptyHintMember')}
                <span className="mt-1 block">{t('bl.list.emptyHistory')}</span>
              </>
            }
          />
        ) : (
          <BaselineList
            projectId={projectId}
            docId={doc.id}
            doc={doc}
            baselines={rows}
            currentUserId={currentUser?.id}
            isLead={isProjectLead && !readOnly}
            readOnly={readOnly}
            qdmsBaselineId={qdmsBaselineId}
            compact
            onCompare={(b) => go(`&tab=compare&from=${encodeURIComponent(b.id)}&to=${LIVE}`)}
            onOpen={(b) => go(`&baselineId=${encodeURIComponent(b.id)}`)}
            onSign={(b) => d.openSign(b)}
            onRestore={d.openRestore}
            onConsistency={d.openConsistency}
            onError={d.onError}
          />
        )}
      </div>
      {d.dialogs}
    </SidePanel>
  )
}
