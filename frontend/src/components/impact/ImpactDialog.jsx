// ============================================================================
//  ImpactDialog.jsx — Etki analizi penceresi: kayıt panelinden, tablo satır menüsünden ve şartname
//  blok menüsünden açılır. Eski dar modal yerine uçtan uca etki görünümünü (ImpactView) geniş bir
//  pencerede gösterir; "Sayfada aç" aynı durumla tam sayfaya (derin bağ) geçer.
// ============================================================================
import { useEffect, useState } from 'react'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import Modal from '../common/Modal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import ImpactView from './ImpactView.jsx'
import { itemLocation } from './impactNav.js'
import { DEFAULT_DEPTH, impactSearch } from './impactUtils.js'
import { projectPath } from '../../utils/routes.js'

const initial = (row, itemType) => ({
  entityType: itemType === 'testcase' ? 'testcase' : 'requirement',
  entityId: row?.id || '',
  direction: 'both',
  depth: DEFAULT_DEPTH,
  linkTypes: [],
  view: 'chain',
})

export default function ImpactDialog({ open, onClose, requirement, itemType }) {
  const { t } = useLang()
  const app = useApp()
  const navigate = useSafeNavigate()
  const [state, setState] = useState(() => initial(requirement, itemType))
  useEffect(() => {
    if (open) setState(initial(requirement, itemType))
  }, [open, requirement, itemType])
  if (!open || !requirement) return null

  const go = (page, search) => {
    onClose?.()
    navigate?.(`${projectPath(app.projectId, page)}${search ? `?${search}` : ''}`)
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ie.title')}
      subtitle={t('ie.dialog.sub', { code: requirement.text_id })}
      maxWidth="max-w-6xl"
      footer={
        <>
          <Button
            onClick={() =>
              go(
                'impact',
                impactSearch(state.entityType, state.entityId, {
                  direction: state.direction,
                  depth: state.depth,
                  linkTypes: state.linkTypes,
                  view: state.view,
                }),
              )
            }
            data-testid="impact-open-page"
          >
            {t('ie.openPage')}
          </Button>
          <Button onClick={onClose}>{t('view.close')}</Button>
        </>
      }
    >
      <ImpactView
        compact
        projectId={app.projectId}
        state={state}
        onState={setState}
        onOpenItem={(n) => {
          const loc = itemLocation(n, app)
          if (loc) go(loc.page, loc.search)
        }}
      />
    </Modal>
  )
}
