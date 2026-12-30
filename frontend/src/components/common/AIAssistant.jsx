// ============================================================================
//  AIAssistant.jsx  —  Yüzen AKILLI AI Asistanı.
//  Sağ alt köşede yüzen buton, slide-up chat paneli. İnternete çıkmaz.
//
//  v2 — Artik canli uygulamanin "yoneticisi" gibi calisir:
//    * Sayfa yonlendirme (navigate)
//    * Dogal dille FILTRELEME  -> Gereksinimler sayfasinda otomatik filtre
//    * AKSIYON                 -> tek gereksinimi guncelle / durumunu incele
//  Niyeti assistantService ayristirir; CALISTIRMA burada (useApp servisleri).
// ============================================================================
import { useState, useRef, useEffect } from 'react'
import {
  assistantFilterRoute,
  detectIntent,
  normalizeTextId,
  SUGGESTIONS,
} from '../../services/assistantService.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getTraceForRequirement } from '../../utils/coverage.js'
import { formatTime, getDisplayLabel } from '../../utils/format.js'
import { isTestPassed, testVerificationOf } from '../../utils/testVerification.js'

const WELCOME = { id: 'welcome', from: 'ai', text: null, welcome: true }

function nowTime() {
  return formatTime(new Date())
}

// Filtre nesnesini okunabilir bir ozete cevirir (yanit metni icin).
function describeFilters(f, t) {
  const parts = []
  if (f.type) parts.push(f.type)
  if (f.priority) parts.push(t('asst.f.priority', { v: f.priority }))
  if (f.status) parts.push(t('asst.f.status', { v: f.status }))
  if (f.category) parts.push(t('asst.f.category', { v: f.category }))
  if (f.dal_level) parts.push(f.dal_level)
  if (f.uncovered) parts.push(t('asst.f.uncovered'))
  return parts.length ? parts.join(' · ') : t('asst.f.all')
}

export default function AIAssistant({ onNavigate, compact = false }) {
  const { currentUser } = useAuth()
  const { requirements, testCases, links, editRequirement } = useApp()
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([WELCOME])
  const [input, setInput] = useState('')
  const [typing, setTyping] = useState(false)
  const bottomRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 150)
  }, [open])

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' })
  }, [messages, typing])

  const addMessage = (msg) =>
    setMessages((prev) => [...prev, { id: Date.now() + Math.random(), time: nowTime(), ...msg }])

  // --- Niyet calistiricilari -------------------------------------------------
  const findByTextId = (textId) =>
    requirements.find((r) => normalizeTextId(r.text_id) === normalizeTextId(textId)) || null

  // Tek gereksinim guncelleme (oncelik / DAL / alan).
  const runUpdate = async (intent) => {
    const req = findByTextId(intent.textId)
    if (!req) {
      addMessage({ from: 'ai', text: t('asst.notFound', { id: intent.textId }) })
      return
    }
    const current = req[intent.field]
    if (current === intent.value) {
      addMessage({
        from: 'ai',
        text: t('asst.noChange', { id: req.text_id, value: intent.value }),
      })
      return
    }
    try {
      await editRequirement(req.id, { [intent.field]: intent.value })
      addMessage({
        from: 'ai',
        text: t('asst.updated', {
          id: req.text_id,
          field: t(intent.fieldKey),
          from: current,
          to: intent.value,
        }),
      })
    } catch (err) {
      addMessage({
        from: 'ai',
        text: t('asst.updateFailed', { error: err.message || t('asst.unknownError') }),
      })
    }
  }

  // Tek gereksinim inceleme (durum + dogrulayan test senaryolari).
  const runInspect = (intent) => {
    const req = findByTextId(intent.textId)
    if (!req) {
      addMessage({ from: 'ai', text: t('asst.notFound', { id: intent.textId }) })
      return
    }
    // Test senaryolari ayri koleksiyondadir; Verifies bagi onlara isaret eder.
    const trace = getTraceForRequirement(req.id, requirements, links, testCases)
    // Durum ISTEMCIDE TURETILMEZ: backend'in cascade ile hesapladigi `status`
    // oldugu gibi gosterilir (FE-25).
    const status = req.status

    if (req.type === 'Test Case') {
      const verifies = trace.verifies
      addMessage({
        from: 'ai',
        text:
          t('asst.inspect.test', {
            id: req.text_id,
            label: getDisplayLabel(req).text,
            status,
            n: verifies.length,
          }) + (verifies.length ? `\n→ ${verifies.map((v) => v.req.text_id).join(', ')}` : ''),
      })
      return
    }

    const tcs = trace.verifiedBy
    const passed = tcs.filter((x) => isTestPassed(x.req)).length
    const verdict =
      tcs.length === 0 ? t('asst.verdict.none') : t('asst.verdict.some', { n: tcs.length, passed })

    addMessage({
      from: 'ai',
      text:
        t('asst.inspect.req', {
          id: req.text_id,
          label: getDisplayLabel(req).text,
          type: req.type,
          dal: req.dal_level,
          priority: req.priority,
          status,
          verdict,
        }) +
        (tcs.length
          ? `\n→ ${tcs.map((x) => `${x.req.text_id}(${testVerificationOf(x.req)})`).join(', ')}`
          : ''),
    })
  }

  const handleSend = (text) => {
    const msg = (text ?? input).trim()
    if (!msg) return
    setInput('')
    addMessage({ from: 'user', text: msg })
    setTyping(true)

    setTimeout(async () => {
      setTyping(false)
      const intent = detectIntent(msg)
      if (!intent) return

      switch (intent.type) {
        case 'navigate':
          addMessage({ from: 'ai', text: `${intent.emoji} ${t(intent.replyKey)}` })
          setTimeout(() => {
            onNavigate(intent.target)
            setOpen(false)
          }, 700)
          break

        case 'filter':
          addMessage({
            from: 'ai',
            text: `${t(intent.replyKey)}\n${t('asst.criteria', { criteria: describeFilters(intent.filters, t) })}`,
          })
          setTimeout(() => {
            // Filtre sayfa URL'sine yazilir (paylasilabilir); sayfa uygular.
            const route = assistantFilterRoute(intent.filters)
            onNavigate(route.page, route.query)
            setOpen(false)
          }, 800)
          break

        case 'action':
          if (intent.op === 'update') await runUpdate(intent)
          else runInspect(intent)
          break

        case 'greeting':
        case 'help':
        case 'unknown':
        default:
          addMessage({ from: 'ai', text: t(intent.replyKey), suggestions: intent.suggestions })
          break
      }
    }, 550)
  }

  const handleKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <>
      {/* ---- Yüzen Buton ---- */}
      <button
        onClick={() => setOpen((v) => !v)}
        className={`gx-assistant fixed z-50 flex items-center ${compact ? 'bottom-3 right-3 h-10 w-10' : 'bottom-6 right-6 h-14 w-14'} justify-center rounded-full shadow-xl transition-all duration-300 ${
          open
            ? 'bg-slate-600 rotate-45 scale-90'
            : 'bg-violet-600 hover:bg-violet-700 hover:scale-110'
        }`}
        title={t('ai.title')}
        aria-label={t('ai.title')}
      >
        {open ? (
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2.2"
            strokeLinecap="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        ) : (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5z" />
            <path d="M19 16l.75 2.25L22 19l-2.25.75L19 22l-.75-2.25L16 19l2.25-.75z" />
            <path d="M5 16l.5 1.5L7 18l-1.5.5L5 20l-.5-1.5L3 18l1.5-.5z" />
          </svg>
        )}
      </button>

      {/* ---- Chat Paneli ---- */}
      <div
        role="region"
        aria-label={t('ai.chatLabel')}
        aria-hidden={!open}
        // Kapalıyken içindeki giriş ve düğme Tab sırasına girmesin (görünmez odak tuzağı).
        {...(open ? {} : { inert: '' })}
        className={`gx-assistant fixed ${compact ? 'bottom-16 right-3' : 'bottom-24 right-6'} z-40 w-80 rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 transition-all duration-300 origin-bottom-right ${
          open
            ? 'opacity-100 scale-100 pointer-events-auto'
            : 'opacity-0 scale-95 pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="flex items-center gap-3 rounded-t-2xl bg-violet-600 px-4 py-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-lg">
            ✦
          </div>
          <div className="flex-1 leading-tight">
            <div className="text-sm font-bold text-white">{t('ai.title')}</div>
            <div className="flex items-center gap-1.5 text-[11px] text-violet-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {t('ai.online')}
            </div>
          </div>
        </div>

        {/* Mesajlar */}
        <div className="flex h-72 flex-col gap-3 overflow-y-auto px-3 py-3 scroll-smooth">
          {messages.map((msg) =>
            msg.welcome ? (
              <WelcomeCard key={msg.id} user={currentUser} t={t} />
            ) : msg.from === 'ai' ? (
              <AiMessage
                key={msg.id}
                text={msg.text}
                time={msg.time}
                suggestions={msg.suggestions}
                onSuggest={handleSend}
                t={t}
              />
            ) : (
              <UserMessage key={msg.id} text={msg.text} time={msg.time} />
            ),
          )}

          {typing && (
            <div className="flex items-end gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-violet-100 text-sm dark:bg-violet-900/40">
                ✦
              </div>
              <div className="flex gap-1 rounded-2xl rounded-bl-sm bg-slate-100 px-4 py-3 dark:bg-slate-800">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce"
                    style={{ animationDelay: `${i * 0.15}s` }}
                  />
                ))}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2.5 dark:border-slate-800">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKey}
            placeholder={t('ai.placeholder')}
            aria-label={t('ai.inputLabel')}
            className="flex-1 rounded-full bg-slate-100 px-4 py-2 text-sm outline-none placeholder:text-slate-400 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            onClick={() => handleSend()}
            disabled={!input.trim()}
            aria-label={t('ai.send')}
            title={t('ai.send')}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-600 text-white transition hover:bg-violet-700 disabled:opacity-40"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        </div>
      </div>
    </>
  )
}

// ---- Alt bileşenler -------------------------------------------------------

function WelcomeCard({ user, t }) {
  const name = user?.name ? `, ${user.name.split(' ')[0]}` : ''
  return (
    <div className="rounded-xl bg-violet-50 p-3 text-xs dark:bg-violet-950/30">
      <p className="mb-1.5 font-semibold text-violet-700 dark:text-violet-300">
        {t('ai.welcome', { name })}
      </p>
      <p className="text-slate-500 dark:text-slate-400">{t('ai.welcomeHint')}</p>
    </div>
  )
}

function AiMessage({ text, time, suggestions, onSuggest, t }) {
  return (
    <div className="flex items-end gap-2">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-sm dark:bg-violet-900/40">
        ✦
      </div>
      <div className="max-w-[85%]">
        <div className="whitespace-pre-line rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {text}
        </div>
        {suggestions && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.labelKey}
                onClick={() => onSuggest(t(s.labelKey))}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-violet-300 hover:text-violet-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {s.emoji} {t(s.labelKey)}
              </button>
            ))}
          </div>
        )}
        {time && <div className="mt-0.5 text-[10px] text-slate-400">{time}</div>}
      </div>
    </div>
  )
}

function UserMessage({ text, time }) {
  return (
    <div className="flex flex-col items-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-violet-600 px-3 py-2 text-xs text-white">
        {text}
      </div>
      {time && <div className="mt-0.5 text-[10px] text-slate-400">{time}</div>}
    </div>
  )
}
