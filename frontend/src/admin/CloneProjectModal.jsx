// ============================================================================
//  CloneProjectModal.jsx — Madde 43: projeyi içeriğiyle kopyala.
//  Kopyalanan: belgeler, maddeler (metin + öznitelik; yeni kod öneki; durum taslağa
//  döner), madde ve belge bağları, harita yerleşimi/notları, sözlük, veri modeli.
//  Kopyalanmayan: onaylar, oylar, baseline'lar, geçmiş, yorumlar, bildirimler,
//  diğer üyeler. Yalnız kopyalayanın okuyabildiği içerik kopyalanır.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import Modal from '../components/common/Modal.jsx'
import { suggestProjectPrefix } from '../services/dataService.js'
import { cloneProject, plusErrorText } from './adminPlusService.js'
import '../styles/admin-plus.css'

export default function CloneProjectModal({ project, onClose, onCloned, onOpen }) {
  const { t } = useLang()
  const [name, setName] = useState(() => t('adp.clone.defaultName', { name: project.name }))
  const [codePrefix, setCodePrefix] = useState('')
  const [description, setDescription] = useState(project.description || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const touched = useRef(false)

  // Kod öneki önerisi (yeni proje formuyla aynı uç); kullanıcı yazdıysa dokunulmaz.
  useEffect(() => {
    const q = name.trim()
    if (!q) return undefined
    let alive = true
    const id = setTimeout(() => {
      suggestProjectPrefix(q)
        .then((res) => {
          if (alive && res?.suggestion && !touched.current) setCodePrefix(res.suggestion)
        })
        .catch(() => {})
    }, 350)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [name])

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await cloneProject(project.id, {
        name: name.trim(),
        codePrefix: codePrefix.trim(),
        description: description.trim() || undefined,
      })
      setResult(res)
      onCloned?.(res)
    } catch (err) {
      setError(plusErrorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  if (result) {
    const c = result.copied || {}
    // Kısmi kopya yok: yalnız okuma izni olmayan türler atlanır; sıfırsa satır hiç görünmez.
    const hidden = Object.values(result.skipped || {}).reduce((sum, v) => sum + (Number(v) || 0), 0)
    return (
      <Modal open onClose={onClose} title={t('adp.clone.doneTitle')} maxWidth="max-w-lg">
        <div className="space-y-3" data-testid="clone-result">
          <div className="ap-note ap-note--ok" role="status">
            {t('adp.clone.done', {
              name: result.project?.name,
              reqs: c.requirements ?? 0,
              tests: c.testCases ?? 0,
              links: c.links ?? 0,
              docs: c.documents ?? 0,
            })}
          </div>
          {hidden > 0 && (
            <div className="ap-note ap-note--warn">{t('adp.clone.hidden', { n: hidden })}</div>
          )}
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('adp.clone.notCopied')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.close')}
            </button>
            <button type="button" className="btn-primary" onClick={() => onOpen?.(result.project)}>
              {t('adp.clone.open')}
            </button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      open
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('adp.clone.title')}
      subtitle={project.name}
      maxWidth="max-w-lg"
    >
      <form onSubmit={submit} className="space-y-3" data-testid="clone-form">
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('adp.clone.intro')}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('adp.clone.notCopied')}</p>
        {error && (
          <div role="alert" className="ap-note ap-note--error">
            {error}
          </div>
        )}
        <div>
          <label className="label" htmlFor="ap-clone-name">
            {t('adp.clone.name')}
          </label>
          <input
            id="ap-clone-name"
            className="input"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </div>
        <div>
          <label className="label" htmlFor="ap-clone-prefix">
            {t('adp.clone.prefix')}
          </label>
          <input
            id="ap-clone-prefix"
            className="input font-mono"
            value={codePrefix}
            maxLength={40}
            onChange={(e) => {
              touched.current = true
              setCodePrefix(e.target.value)
            }}
            required
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('adp.clone.prefixHint')}
          </p>
        </div>
        <div>
          <label className="label" htmlFor="ap-clone-desc">
            {t('adp.clone.desc')}
          </label>
          <textarea
            id="ap-clone-desc"
            className="input"
            rows={2}
            maxLength={5000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={busy || !name.trim() || !codePrefix.trim()}
          >
            {busy ? t('adp.clone.working') : t('adp.clone.submit')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
