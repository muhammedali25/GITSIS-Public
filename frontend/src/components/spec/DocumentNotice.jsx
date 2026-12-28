// ============================================================================
//  DocumentNotice.jsx — Dokümanın üstündeki tek uyarı satırı. İlk uyan cümle yazılır:
//   1. sahibinden düzeltme istendi  2. metin değişti, gözden geçirme yeniden başlayacak
//   3. kontrolde değişiklik uyarısı  4. yürürlükteki sürüm varken taslak okunuyor
//   5. içerik salt okunur (yazara yeni sürüm yolu, ötekilere kimin düzenlediği)
//  Word ve Excel yerleşiminde son satır yalnız yazara yeni sürüm yolunu söylerken çıkar.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { qdmsText } from '../../i18n/qdms.js'
import { versionNumber } from '../../utils/docRevision.js'

const NOTE_LIMIT = 200
const shorten = (text) => {
  const letters = [...String(text || '').trim()]
  return letters.length > NOTE_LIMIT
    ? `${letters.slice(0, NOTE_LIMIT).join('').trimEnd()}…`
    : letters.join('')
}

/** Cümle ve bağlantı: { kind, text, action?: 'resubmit' | 'effective', link?, note? } ya da null. */
export function documentNotice({ data, doc, owner, managed, locked, office, versionNote }, t, q) {
  const { stage, returned, needsReviewReturn } = data || {}
  const fill = (key, values) =>
    Object.entries(values).reduce((s, [name, value]) => s.replace(`{${name}}`, () => value), t(key))
  if (managed && owner) {
    if (returned) {
      const name = returned.name || q('localMissing')
      const note = shorten(returned.note)
      return {
        kind: 'returned',
        text: note
          ? fill('spec.notice.returned', { name, note })
          : fill('spec.notice.returnedOnly', { name }),
        action: 'resubmit',
        link: q('localResubmit'),
      }
    }
    if (stage === 'control')
      return needsReviewReturn
        ? {
            kind: 'restart',
            text: q('localReturnRequired'),
            action: 'resubmit',
            link: q('localResubmit'),
          }
        : { kind: 'control', text: q('localControlWarn') }
  }
  if (!owner && doc.effective?.baselineId) {
    const waiting = ['approval', 'approved', 'publishing'].includes(stage)
    return {
      kind: 'effective',
      text: fill(waiting ? 'spec.effective.pending' : 'spec.effective.draft', {
        v: versionNumber(doc.effective.versionLabel || ''),
        d: versionNumber(data?.versionLabel || doc.versionLabel || ''),
      }),
      action: 'effective',
      link: t('spec.effective.open'),
    }
  }
  if (!locked || (owner && !managed) || (office && !versionNote)) return null
  return {
    kind: 'readonly',
    text: [
      q(managed && !data?.local ? 'locked' : 'localLocked'),
      !owner && q('owner'),
      versionNote || (data?.managed && stage && `· ${q(stage)}`),
    ]
      .filter(Boolean)
      .join(' '),
  }
}

export default function DocumentNotice({ onResubmit, onOpenEffective, ...state }) {
  const { t, lang } = useLang()
  const notice = documentNotice(state, t, qdmsText(lang))
  if (!notice) return null
  const open = { resubmit: onResubmit, effective: onOpenEffective }[notice.action]
  return (
    <p
      role="status"
      data-testid={notice.kind === 'readonly' ? 'doc-readonly-note' : 'doc-notice'}
      data-kind={notice.kind}
      className={`shrink-0 border-b border-ui-line px-4 py-1.5 text-xs [overflow-wrap:anywhere] ${
        notice.action === 'resubmit'
          ? 'bg-ui-warn-bg text-ui-text'
          : 'bg-ui-surface-2 text-ui-text-2'
      }`}
    >
      {notice.text}
      {open && (
        <button
          type="button"
          onClick={open}
          className="ui-focus ml-2 rounded font-semibold text-ui-accent-soft-fg hover:underline"
        >
          {notice.link}
        </button>
      )}
    </p>
  )
}
