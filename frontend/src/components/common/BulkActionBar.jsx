// ============================================================================
//  BulkActionBar.jsx  —  Birden fazla satir secildiginde tablonun hemen ustunde
//  beliren "Toplu Islemler" paneli. Secim sayisini gosterir; Toplu Sil ve
//  (destekleniyorsa) Toplu Linkle / Toplu Ata eylemlerini sunar.
//
//  Issue #120: "Toplu Ata" yalnizca `onAssign` verilir VE `canAssign` true
//  olursa gorunur — izin kurali tek tek duzenlemeyle aynidir (write).
// ============================================================================
import {
  IconTrash,
  IconLink,
  IconUsers,
  IconClose,
  IconEdit,
  IconCopy,
  IconPlay,
} from './Icons.jsx'
import '../../styles/motion-lists.css'
import { useLang } from '../../context/LanguageContext.jsx'

export default function BulkActionBar({
  count,
  // Toplu koşum (testler): yalnız işlev verilirse görünür; birincil eylemdir.
  onRun,
  // Seçime ilişkin kısa açıklama (örn. onaylı kayıtların atlanacağı).
  note = null,
  onDelete,
  onLink,
  onAssign,
  // 2b-2: "Toplu değiştir" (alan değiştirme) ve "Çoğalt"; ikisi de yalnız işlev verilirse görünür.
  onEdit,
  onDuplicate,
  // Adım 10 Ek A.5: "Durum değiştir" (toplu yaşam döngüsü geçişi); yalnız işlev verilirse görünür.
  onTransition,
  onClear,
  canLink = true,
  canAssign = true,
}) {
  const { t } = useLang()
  if (!count || count < 2) return null
  // Hicbir eylem yetkisi yoksa serit hic cizilmez (silme yetkisiz kullaniciya
  // "Toplu Sil" gostermek 403 ile biter).
  const showAssign = canAssign && Boolean(onAssign)
  const showLink = canLink && Boolean(onLink)
  const showDelete = Boolean(onDelete)
  const showEdit = Boolean(onEdit)
  const showDuplicate = Boolean(onDuplicate)
  const showTransition = Boolean(onTransition)
  const showRun = Boolean(onRun)
  const actions = [showAssign, showLink, showDelete, showEdit, showDuplicate, showTransition]
  if (!showRun && !actions.some(Boolean)) return null

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-3 shadow-sm dark:border-brand-900/50 dark:bg-brand-950/30">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-brand-600 overflow-hidden px-2 text-sm font-bold text-white">
          <span key={count} className="ml-roll">
            {count}
          </span>
        </span>
        <div className="text-sm">
          <div className="font-bold text-brand-800 dark:text-brand-200">{t('bulk.title')}</div>
          <div className="text-xs text-brand-600 dark:text-brand-300">
            {t('bulk.selected', { count })}
          </div>
          {note && (
            <div className="text-xs text-ui-text-2" data-testid="bulk-note">
              {note}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showRun && (
          <button onClick={onRun} data-testid="bulk-run-btn" className="btn-primary !py-1.5">
            <IconPlay size={16} /> {t('tf.run')}
          </button>
        )}
        {showEdit && (
          <button onClick={onEdit} data-testid="bulk-edit-btn" className="btn-secondary !py-1.5">
            <IconEdit size={16} /> {t('tbl2.bulk.btn')}
          </button>
        )}
        {showTransition && (
          <button
            onClick={onTransition}
            data-testid="bulk-transition-btn"
            className="btn-secondary !py-1.5"
          >
            {t('wf.bulk.btn')}
          </button>
        )}
        {showDuplicate && (
          <button
            onClick={onDuplicate}
            data-testid="bulk-duplicate-btn"
            className="btn-secondary !py-1.5"
          >
            <IconCopy size={16} /> {t('tbl2.dup.btn')}
          </button>
        )}
        {showAssign && (
          <button
            onClick={onAssign}
            data-testid="bulk-assign-btn"
            className="btn-secondary !py-1.5"
          >
            <IconUsers size={16} /> {t('bulk.assignBtn')}
          </button>
        )}
        {showLink && (
          <button onClick={onLink} className="btn-secondary !py-1.5">
            <IconLink size={16} /> {t('bulk.linkBtn')}
          </button>
        )}
        {showDelete && (
          <button
            onClick={onDelete}
            data-testid="bulk-delete-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-bold text-white transition-colors hover:bg-rose-700"
          >
            <IconTrash size={16} /> {t('bulk.deleteBtn')}
          </button>
        )}
        <button onClick={onClear} className="btn-ghost !px-2 !py-1.5" title={t('bulk.clear')}>
          <IconClose size={16} />
        </button>
      </div>
    </div>
  )
}
