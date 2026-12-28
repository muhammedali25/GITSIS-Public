import { useId, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'

const limit = 2000

export default function ReviewSubmissionNote({ summary, value, onChange }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const input = useRef(null)
  const hint = useId()
  const text = summary?.trim()
  const added = text && value.trim().endsWith(text)
  const combined = value.trim() ? value + '\n' + text : text
  const tooLong = text && !added && combined.length > limit
  return (
    <div className="space-y-1">
      <label className="block font-semibold">
        {en ? 'Note to reviewers (optional)' : 'Gönderim notu (isteğe bağlı)'}
        <textarea
          ref={input}
          className="ui-focus mt-1 block w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1 font-normal text-ui-text"
          rows={3}
          maxLength={limit}
          aria-describedby={hint}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {text && (
          <Button
            type="button"
            size="sm"
            disabled={!!added || !!tooLong}
            onClick={() => {
              onChange(combined)
              input.current?.focus()
            }}
          >
            {en ? 'Add change summary' : 'Değişiklik özetini ekle'}
          </Button>
        )}
        <span className="text-xs text-ui-text-2">
          {value.length}/{limit}
        </span>
      </div>
      <p id={hint} className="text-xs leading-5 text-ui-text-2">
        {tooLong
          ? en
            ? 'Shorten the note to fit the full summary.'
            : 'Özetin tamamını eklemek için notu kısaltın.'
          : en
            ? 'Participants can read this note in the review history.'
            : 'Katılımcılar bu notu süreç geçmişinde okuyabilir.'}
      </p>
    </div>
  )
}
