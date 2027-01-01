// ============================================================================
//  FilterFold.jsx — Dar ekranda süzgeç alanları tek düğmenin arkasında durur, sayfa içerikle başlar.
//  Geniş ekranda düğme görünmez ve alanlar hep açıktır; ikisi de DOM'da kaldığı için sıra değişmez.
//    const fold = useFilterFold()
//    <FilterFoldButton fold={fold} count={2} />
//    <div id={fold.id} className={`grid ${fold.className}`}> …alanlar… </div>
// ============================================================================
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

const FOLDED = { sm: 'max-sm:hidden', md: 'max-md:hidden' }
const TOGGLE = { sm: 'sm:hidden', md: 'md:hidden' }

export function useFilterFold(until = 'sm') {
  const [open, setOpen] = useState(false)
  const id = useId()
  return { id, open, until, toggle: () => setOpen((v) => !v), className: open ? '' : FOLDED[until] }
}

export default function FilterFoldButton({
  fold,
  count = 0,
  summary,
  hint,
  className = '',
  testId = 'filter-fold',
}) {
  const { t } = useLang()
  return (
    <Button
      onClick={fold.toggle}
      aria-expanded={fold.open}
      aria-controls={fold.id}
      data-testid={testId}
      title={hint}
      data-icon-only={summary ? undefined : ''}
      className={`${TOGGLE[fold.until]} ${className}`}
    >
      <OutcomeIcon an="suzgec" state={count > 0} className="ot-an--noktasiz" />
      {t('filt.button')}
      {summary}
      {count > 0 && (
        <span
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ui-accent px-1 text-xs font-bold tabular-nums text-ui-accent-fg"
          data-testid={`${testId}-count`}
        >
          {count}
        </span>
      )}
    </Button>
  )
}
