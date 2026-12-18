// Yorum metni: düz metin olarak çizilir (HTML değil). Anılan kullanıcılar (`mentions`
// kimlikleri -> ad) metindeki "@Ad" geçişlerinde çip olur; çözülemeyenler düz kalır.
import { Fragment, useMemo } from 'react'

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export default function MentionText({ body, mentions = [], nameOf, meId }) {
  const parts = useMemo(() => {
    const names = (mentions || [])
      .map((id) => ({ id, name: nameOf?.(id) }))
      .filter((m) => m.name)
      .sort((a, b) => b.name.length - a.name.length)
    if (!names.length) return [{ text: body }]
    const re = new RegExp(`@(${names.map((n) => esc(n.name)).join('|')})`, 'g')
    const out = []
    let last = 0
    for (const m of body.matchAll(re)) {
      if (m.index > last) out.push({ text: body.slice(last, m.index) })
      out.push({ chip: m[1], me: names.find((n) => n.name === m[1])?.id === meId })
      last = m.index + m[0].length
    }
    if (last < body.length) out.push({ text: body.slice(last) })
    return out
  }, [body, mentions, nameOf, meId])
  return (
    <p
      className="whitespace-pre-wrap break-words text-[13px] text-ui-text"
      data-testid="comment-body"
    >
      {parts.map((p, i) =>
        p.chip ? (
          <span
            key={i}
            data-testid="mention-chip"
            className={`mx-0.5 inline-flex items-center rounded-full px-1.5 py-px text-xs font-semibold ${
              p.me ? 'bg-ui-warn-bg text-ui-warn' : 'bg-ui-accent-soft text-ui-accent-soft-fg'
            }`}
          >
            @{p.chip}
          </span>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </p>
  )
}
