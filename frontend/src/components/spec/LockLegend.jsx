// ============================================================================
//  LockLegend.jsx — iki kilit türünün açıklaması; belge araç sütununda açılıp
//  kapanan bölüm.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { IconLock } from '../common/Icons.jsx'

export default function LockLegend() {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <Button size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <IconLock size={14} />
        {t('spec.lock.legend')}
      </Button>
      {open && (
        <div
          className="space-y-2 rounded-md bg-ui-surface-2 p-2.5 text-[13px]"
          data-testid="lock-legend"
        >
          <p>
            <span className="font-semibold text-ui-ok">{t('spec.lock.approval')}</span> —{' '}
            {t('spec.lock.legend.approval')}
          </p>
          <p>
            <span className="font-semibold text-ui-violet">{t('spec.lock.legend.editName')}</span> —{' '}
            {t('spec.lock.legend.edit')}
          </p>
        </div>
      )}
    </div>
  )
}
