// ============================================================================
//  PlaceholderHelp.jsx — Açılır başvuru: yer tutucu dili (13 §2). Dış bağlantı yoktur (kapalı ağ);
//  tablo içeriği i18n'dir (tpl.ph.<ad>). Kural ve stil ipuçları kısa maddeler olarak altındadır.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { PLACEHOLDER_ROWS } from '../../utils/templateUtils.js'

export default function PlaceholderHelp({ defaultOpen = false }) {
  const { t } = useLang()
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section
      data-testid="placeholder-help"
      className="rounded-lg border border-ui-line bg-ui-surface"
    >
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="placeholder-help-body"
          onClick={() => setOpen((o) => !o)}
          data-testid="placeholder-help-toggle"
          className="ui-focus flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-bold text-ui-text"
        >
          {t('tpl.help.title')}
          <span aria-hidden="true">
            <Mark>{open ? '▾' : '▸'}</Mark>
          </span>
        </button>
      </h3>
      {open && (
        <div id="placeholder-help-body" className="space-y-3 border-t border-ui-line p-3">
          <p className="text-[12px] text-ui-text-2">
            {t('tpl.help.syntax', { example: '{{belge.kod}}', keyed: '{{icindekiler seviye=2}}' })}
          </p>
          <div className="max-h-72 overflow-auto rounded-md border border-ui-line">
            <table className="w-full text-left text-[12px]">
              <caption className="sr-only">{t('tpl.help.title')}</caption>
              <thead className="sticky top-0 bg-ui-surface-2 text-[11px] text-ui-text-3">
                <tr>
                  <th scope="col" className="px-2 py-1">
                    {t('tpl.help.col.name')}
                  </th>
                  <th scope="col" className="px-2 py-1">
                    {t('tpl.help.col.alias')}
                  </th>
                  <th scope="col" className="px-2 py-1">
                    {t('tpl.help.col.kind')}
                  </th>
                  <th scope="col" className="px-2 py-1">
                    {t('tpl.help.col.value')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {PLACEHOLDER_ROWS.map(([name, alias, kind, where]) => (
                  <tr key={name} data-testid="help-row" className="border-t border-ui-line">
                    <td className="px-2 py-1 font-mono text-ui-text">{`{{${name}}}`}</td>
                    <td className="px-2 py-1 font-mono text-ui-text-3">{alias}</td>
                    <td className="px-2 py-1 text-ui-text-2">
                      {t(`tpl.kind.${kind}`)}
                      {where === 'body' ? ` · ${t('tpl.where.body')}` : ''}
                    </td>
                    <td className="px-2 py-1 text-ui-text-2">{t(`tpl.ph.${name}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-[12px] text-ui-text-2">
            <li>{t('tpl.help.tipFormat')}</li>
            <li>{t('tpl.help.tipBlock', { content: '{{icerik}}' })}</li>
            <li>{t('tpl.help.tipUnknown')}</li>
            <li>{t('tpl.help.tipStyles')}</li>
            <li>{t('tpl.help.tipClosed')}</li>
          </ul>
        </div>
      )}
    </section>
  )
}
