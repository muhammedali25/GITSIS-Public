// ============================================================================
//  QueryHelp.jsx — sorgu satırının kısa yardım paneli (sözleşme 19 §14.1). Alan tablosu, yüklemler, anahtar
//  sözcükler ve örnekler `GET …/query/schema` yanıtından ÜRETİLİR (elle liste yok): yeni bir alan / öznitelik /
//  yüklem eklendiğinde yardım kendiliğinden güncellenir. Örneğe tıklamak sorguyu satıra yazar.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { fieldInsertText } from '../../utils/queryLang.js'

const label = (l, lang) => (l ? l[lang] || l.tr || l.en || '' : '')

export default function QueryHelp({ schema, onUseExample, onClose, id }) {
  const { t, lang } = useLang()
  if (!schema)
    return (
      <div
        id={id}
        className="rounded-md border border-ui-line bg-ui-surface-2 p-3 text-[13px] text-ui-text-2"
      >
        {t('qry.help.noSchema')}
      </div>
    )
  const kw = schema.keywords || {}
  return (
    <section
      id={id}
      aria-label={t('qry.help.title')}
      data-testid="query-help"
      className="max-h-[55vh] space-y-3 overflow-auto rounded-md border border-ui-line bg-ui-surface-2 p-3 text-[13px] text-ui-text [font-variant-ligatures:none]"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="max-w-3xl text-ui-text-2">{t('qry.help.intro')}</p>
        <button
          type="button"
          className="ui-focus rounded px-2 py-0.5 text-xs font-semibold text-ui-text-2 hover:bg-ui-surface-3"
          onClick={onClose}
        >
          {t('qry.help.close')}
        </button>
      </div>

      <div>
        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
          {t('qry.help.legend')}
        </h3>
        <p className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[12px]">
          <span className="font-semibold text-ui-accent-soft-fg">{t('qry.legend.field')}</span>
          <span className="text-ui-text-3">{t('qry.legend.op')}</span>
          <span className="text-ui-ok">{t('qry.legend.value')}</span>
          <span className="italic text-ui-violet">{t('qry.legend.pred')}</span>
          <span className="font-bold text-ui-warn">{t('qry.legend.kw')}</span>
          <span className="underline decoration-ui-err decoration-wavy underline-offset-4">
            {t('qry.legend.err')}
          </span>
        </p>
      </div>

      <div>
        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
          {t('qry.help.fields')}
        </h3>
        <div className="max-h-56 overflow-auto rounded border border-ui-line bg-ui-surface">
          <table className="w-full text-left text-[12px]">
            <thead className="sticky top-0 bg-ui-surface-2 text-ui-text-3">
              <tr>
                <th scope="col" className="px-2 py-1">
                  {t('qry.help.col.field')}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t('qry.help.col.aliases')}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t('qry.help.col.kind')}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t('qry.help.col.ops')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(schema.fields || []).map((f) => (
                <tr key={f.key} className="border-t border-ui-line">
                  <td className="px-2 py-1 font-mono font-semibold">
                    {fieldInsertText(f, lang)}
                    <span className="ml-1 font-sans font-normal text-ui-text-3">
                      {label(f.label, lang)}
                    </span>
                  </td>
                  <td className="px-2 py-1 font-mono text-ui-text-2">
                    {[f.key, ...(f.aliases || [])].join(', ')}
                  </td>
                  <td className="px-2 py-1">{t(`qry.kind.${f.kind}`)}</td>
                  <td className="px-2 py-1 font-mono">{(f.operators || []).join('  ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
          {t('qry.help.predicates')}
        </h3>
        <ul className="grid gap-x-6 gap-y-0.5 text-[12px] sm:grid-cols-2">
          {(schema.predicates || []).map((p) => (
            <li key={p.key}>
              <code className="font-mono font-semibold italic text-ui-violet">{p.key}</code>
              {p.negatable && <code className="ml-1 font-mono text-ui-text-3">{p.negatable}</code>}
              <span className="ml-1 text-ui-text-2">{label(p.label, lang)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
            {t('qry.help.keywords')}
          </h3>
          <ul className="space-y-0.5 font-mono text-[12px]">
            {['and', 'or', 'not', 'in', 'contains', 'empty'].map(
              (k) =>
                kw[k] && (
                  <li key={k}>
                    <span className="font-sans text-ui-text-3">{t(`qry.kw.${k}`)}: </span>
                    {kw[k].join('  ')}
                  </li>
                ),
            )}
            {kw.dates && (
              <li>
                <span className="font-sans text-ui-text-3">{t('qry.kw.dates')}: </span>
                {kw.dates.join('  ')}
              </li>
            )}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
            {t('qry.help.limits')}
          </h3>
          <p className="text-[12px] text-ui-text-2">
            {t('qry.help.limitsText', {
              len: schema.limits?.maxLength ?? 2000,
              terms: schema.limits?.maxTerms ?? 40,
              sec: Math.round((schema.limits?.timeoutMs ?? 5000) / 1000),
            })}
          </p>
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
          {t('qry.help.examples')}
        </h3>
        <ul className="space-y-1">
          {(schema.examples || []).map((ex, i) => {
            const text = ex[lang] || ex.tr || ex.en
            return (
              <li key={i}>
                <button
                  type="button"
                  data-testid="query-example"
                  onClick={() => onUseExample(text)}
                  className="ui-focus w-full rounded border border-ui-line bg-ui-surface px-2 py-1 text-left font-mono text-[12px] hover:bg-ui-accent-soft/50"
                >
                  {text}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
