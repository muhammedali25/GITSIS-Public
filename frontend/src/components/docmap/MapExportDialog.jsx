import { useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import { Printer } from '../common/ActionScenes.jsx'
import { scopeMap } from './mapExchange.js'
import { KINDS } from './mapMath.js'
import { windowTitle } from '../../utils/uiHeading.js'

export default function MapExportDialog({ t, graph, defaultScope, onExport, onClose }) {
  const [scope, setScope] = useState(defaultScope)
  const [format, setFormat] = useState('png')
  // Yazdırmada beyaz zemin, dosyada ekrandaki görünüm varsayılandır.
  const [pickedTheme, setTheme] = useState(null)
  const theme = pickedTheme ?? (format === 'print' ? 'print' : 'current')
  const [kind, setKind] = useState('')
  const [notes, setNotes] = useState(true)
  const [busy, setBusy] = useState(false)
  const [printSeq, nextPrint] = useState(0)
  const options = { scope, notes, kind, theme }
  const summary = useMemo(() => {
    try {
      const { docs, edges, marks } = scopeMap(graph, { scope, kind, notes })
      return { n: docs.length, e: edges.length, a: marks.length }
    } catch (err) {
      return { error: err.message }
    }
  }, [graph, scope, kind, notes])
  const visual = ['svg', 'png', 'print'].includes(format)
  const select = (label, value, set, choices) => (
    <label className="block text-sm font-semibold text-ui-text">
      {t('mapEx.' + label)}
      <select
        className="ui-focus mt-1 block w-full rounded-md border border-ui-field bg-ui-surface p-2"
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        {choices.map(([id, text, disabled]) => (
          <option key={id} value={id} disabled={disabled}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <Modal
      open
      persistent
      title={windowTitle(t('mapEx.title'))}
      onClose={busy ? () => {} : onClose}
      maxWidth="max-w-md"
      footer={
        <>
          <Button
            type="submit"
            form="map-export-form"
            variant="primary"
            loading={busy}
            disabled={Boolean(summary.error)}
          >
            {format === 'print' && <Printer serial={printSeq} size={16} />}
            {t(format === 'print' ? 'mapEx.print' : 'mapEx.download')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('dmap.dup.cancel')}
          </Button>
        </>
      }
    >
      <form
        id="map-export-form"
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || summary.error) return
          setBusy(true)
          if (format === 'print') nextPrint((n) => n + 1)
          if (await onExport(format, options)) onClose()
          else setBusy(false)
        }}
      >
        <fieldset disabled={busy} className="space-y-3">
          {select('format', format, setFormat, [
            ['png', 'PNG'],
            ['svg', 'SVG'],
            ['print', t('mapEx.print')],
            ['csv', t('mapEx.csv')],
            ['json', 'JSON'],
          ])}
          {select('scope', scope, setScope, [
            ['all', t('mapEx.all')],
            ['filtered', t('mapEx.filtered')],
            ['selected', t('mapEx.selected'), !graph.selected.size],
            ['chain', t('mapEx.chain'), graph.selected.size !== 1],
          ])}
          {select('relation', kind, setKind, [
            ['', t('mapEx.anyKind')],
            ...KINDS.map((k) => [k, t('dmap.kind.' + k)]),
          ])}
          {visual &&
            select(
              'theme',
              theme,
              setTheme,
              ['current', 'light', 'dark', 'paper'].map((k) => [
                k === 'paper' ? 'print' : k,
                t('mapEx.' + k),
              ]),
            )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} />
            {t('mapEx.notes')}
          </label>
        </fieldset>
        <p className="text-sm text-ui-text-2" role="status">
          {summary.error ? t(summary.error) : t('mapEx.summary', summary)}
        </p>
        {scope !== 'all' && <p className="text-xs text-ui-text-2">{t('mapEx.partialHint')}</p>}
        {format === 'csv' && <p className="text-xs text-ui-text-2">{t('mapEx.csvHint')}</p>}
        {visual && <p className="text-xs text-ui-text-2">{t('mapEx.visualHint')}</p>}
      </form>
    </Modal>
  )
}
