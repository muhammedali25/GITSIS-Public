// ============================================================================
//  RecordPanel.jsx — Sağ yan panel (modal DEĞİL): seçili maddeyle ilgili HER işin
//  tek yeri (görev tanımı 27 §5). İçerik ViewModal ile AYNI gövdeyi kullanır
//  (`RecordView`): dört sekme (Madde / Bağlar / Yorumlar / Geçmiş), her sekmede
//  açılıp kapanan bölümler. Başlıkta yalnız tür, doğrulama sonucu, önceki /
//  sonraki (k/j) ve kapat (Esc) durur; düzenleme, izleme, bağlantıyı kopyalama
//  ve sayfanın eylemleri bölümlerin içindedir.
// ============================================================================
import { useCallback } from 'react'
import { RecordView } from '../common/ViewModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconButton, SidePanel, VocabBadge, Badge } from '../ui/index.js'
import { IconArrowDown, IconArrowUp } from '../common/Icons.jsx'
import { needsReview, reviewReasonOf } from '../../utils/reviewState.js'
import { testVerificationOf } from '../../utils/testVerification.js'
import { RequirementStatusBadge } from '../common/Badge.jsx'
import LinksTab from './LinksTab.jsx'
import WatchToggle from '../review/WatchToggle.jsx'

export default function RecordPanel({
  row,
  onClose,
  onPrev,
  onNext,
  onCopyLink,
  onEdit,
  canEdit = false,
  linkKind = 'requirement',
  verificationState = null,
  canManageLinks = false,
  onOpenLinked,
  onImpact,
  onWriteTest,
  // Sayfanın bu kayıt için sunduğu işlemler (panelin "İşlemler" bölümü).
  itemActions = [],
  ...viewProps
}) {
  const { t } = useLang()

  const extraTabs = [
    {
      key: 'links',
      label: t('shell.panel.tab.links'),
      render: ({ row: r }) => (
        <LinksTab
          row={r}
          subjectKind={linkKind}
          canManageLinks={canManageLinks}
          onOpen={onOpenLinked}
          onImpact={onImpact}
          onWriteTest={onWriteTest}
        />
      ),
    },
  ]

  const actions = [
    ...(onCopyLink
      ? [
          {
            key: 'copy',
            glyph: 'copyLink',
            label: t('tbl.copyLink'),
            onSelect: () => onCopyLink(row),
          },
        ]
      : []),
    ...itemActions,
  ]

  const shell = useCallback(
    ({ title, body, footer, requestClose, activityVerification, activityRequirementStatus }) => (
      <SidePanel
        title={title}
        closeLabel={t('view.close')}
        onClose={requestClose}
        eyebrow={
          <>
            {row?.type && <VocabBadge family="level" value={row.type} />}
            {activityRequirementStatus && (
              <span
                className="inline-flex flex-wrap items-center gap-1.5"
                data-testid="panel-requirement-status"
              >
                <span className="text-xs font-semibold text-ui-text-3">
                  {t('verificationActivity.requirementStatus')}
                </span>
                <RequirementStatusBadge status={activityRequirementStatus} t={t} />
              </span>
            )}
            {row &&
              (linkKind === 'test' ? (
                <VocabBadge family="testResult" value={testVerificationOf(row)} />
              ) : (
                !activityVerification &&
                verificationState && <VocabBadge family="verification" value={verificationState} />
              ))}
            {row && needsReview(row) && (
              <Badge
                tone="warn"
                glyph="!"
                title={reviewReasonOf(row, t)}
                data-testid="panel-needs-review"
              >
                {t('review.badge')}
              </Badge>
            )}
          </>
        }
        actions={
          <>
            <IconButton
              label={t('shell.panel.prev')}
              shortcut="K"
              size="sm"
              onClick={onPrev}
              disabled={!onPrev}
              data-testid="panel-prev"
            >
              <IconArrowUp size={14} />
            </IconButton>
            <IconButton
              label={t('shell.panel.next')}
              shortcut="J"
              size="sm"
              onClick={onNext}
              disabled={!onNext}
              data-testid="panel-next"
            >
              <IconArrowDown size={14} />
            </IconButton>
          </>
        }
        footer={footer}
      >
        <div className="px-3 py-2.5">{body}</div>
      </SidePanel>
    ),
    [t, row, onPrev, onNext, linkKind, verificationState],
  )

  return (
    <RecordView
      {...viewProps}
      open
      row={row}
      onClose={onClose}
      panel
      extraTabs={extraTabs}
      onEditRecord={canEdit && onEdit ? onEdit : null}
      itemActions={actions}
      actionsExtra={
        row?.id && !row.deletedAt ? (
          <WatchToggle
            variant="row"
            entityType={linkKind === 'test' ? 'testcase' : 'requirement'}
            entityId={row.id}
          />
        ) : null
      }
      shell={shell}
    />
  )
}
