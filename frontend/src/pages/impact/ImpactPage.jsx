import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  ImpactPage.jsx — "Etki analizi" sayfası (12 §10.1). Herhangi bir kayıt için uçtan uca etki;
//  durum URL'dedir (derin bağ): /p/:id/impact?type=requirement&id=<kayıt>&dir=up&depth=10&view=table.
//  Kayıt panelinden, tablo satır menüsünden, şartname blok menüsünden ve aramadan açılır; kayıt
//  seçilmediyse bir kayıt seçici gösterilir.
// ============================================================================
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import ImpactView from '../../components/impact/ImpactView.jsx'
import { itemLocation } from '../../components/impact/impactNav.js'
import { paramsFromState, stateFromParams } from '../../components/impact/impactUtils.js'
import { Button, Input } from '../../components/ui/index.js'
import CopyButton from '../../components/ui/CopyButton.jsx'
import { emitNotice } from '../../utils/notify.js'
import { recordLabel, recordSearchText } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'

function ItemPicker({ onPick }) {
  const { t } = useLang()
  const { requirements, testCases } = useApp()
  const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const needle = foldLoose(q).trim()
    const all = [
      ...requirements.map((r) => ({ ...r, kind: 'requirement' })),
      ...testCases.map((r) => ({ ...r, kind: 'testcase' })),
    ]
    if (!needle) return all.slice(0, 8)
    return all
      .filter((r) => foldLoose(`${r.text_id} ${recordSearchText(r)}`).includes(needle))
      .slice(0, 12)
  }, [q, requirements, testCases])
  return (
    <div className="max-w-xl space-y-2" data-testid="impact-picker">
      <label className="block text-xs font-semibold text-ui-text-2" htmlFor="impact-pick-q">
        {t('ie.pick.label')}
      </label>
      <Input
        id="impact-pick-q"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('ie.pick.placeholder')}
      />
      <ul className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface">
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onPick(r)}
              data-testid={`impact-pick-${r.id}`}
              className="ui-focus flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-ui-surface-2"
            >
              <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                {r.text_id}
              </span>
              <span className="truncate text-ui-text">{recordLabel(r)}</span>
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="px-3 py-2 text-[13px] text-ui-text-3">—</li>}
      </ul>
    </div>
  )
}

export default function ImpactPage({ onNavigate }) {
  const { t } = useLang()
  const app = useApp()
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => stateFromParams(params), [params])
  const setState = (next) => setParams(paramsFromState(next), { replace: true })

  const open = (node) => {
    const loc = itemLocation(node, app)
    if (loc) onNavigate?.(loc.page, loc.search)
  }
  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href)
    return true
  }
  return (
    <div className="space-y-3" data-testid="impact-page">
      <div className="gx-page-bar">
        <HeadingHelp title={t('ie.title')} help={t('ie.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('ie.title')}</h1>
        </HeadingHelp>
        {state.entityId && (
          <div className="ml-auto flex flex-wrap gap-2">
            <CopyButton
              key={params.toString()}
              size="sm"
              onCopy={copyLink}
              onResult={(ok) =>
                emitNotice(
                  ok ? 'toast.linkCopied' : 'toast.linkCopyFailed',
                  ok ? 'success' : 'error',
                )
              }
              data-testid="impact-copy-link"
            >
              {t('ie.copyLink')}
            </CopyButton>
            <Button
              size="sm"
              onClick={() => setParams(new URLSearchParams(), { replace: false })}
              data-testid="impact-change-item"
            >
              {t('ie.changeItem')}
            </Button>
          </div>
        )}
      </div>
      {!state.entityId && (
        <ItemPicker
          onPick={(r) =>
            setState({
              ...state,
              entityType: r.kind,
              entityId: r.id,
            })
          }
        />
      )}
      {state.entityId && (
        <ImpactView projectId={app.projectId} state={state} onState={setState} onOpenItem={open} />
      )}
    </div>
  )
}
