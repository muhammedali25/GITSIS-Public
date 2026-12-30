// ============================================================================
//  BulkActionBar.jsx  —  Birden fazla satir secildiginde tablonun hemen ustunde
//  beliren "Toplu Islemler" paneli. Secim sayisini gosterir; Toplu Sil ve
//  (destekleniyorsa) Toplu Linkle / Toplu Ata eylemlerini sunar.
//  Tek asıl iş düğmedir, ötekiler tek menüdedir. Silme menünün en altındadır.
//
//  Issue #120: "Toplu Ata" yalnizca `onAssign` verilir VE `canAssign` true
//  olursa gorunur — izin kurali tek tek duzenlemeyle aynidir (write).
// ============================================================================
import {
  IconTrash,
  IconLink,
  IconRefresh,
  IconUsers,
  IconClose,
  IconEdit,
  IconCopy,
  IconPlay,
} from './Icons.jsx'
import ContextActions from '../ui/ContextActions.jsx'
import { Button, IconButton } from '../ui/index.js'
import '../../styles/motion-lists.css'
import '../../styles/interactionDetails.css'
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
  // Liste kartının üst şeridinde durur: seçim yapılınca liste aşağı kaymaz.
  inline = false,
}) {
  const { t } = useLang()
  if (!count || count < 2) return null
  // Hicbir eylem yetkisi yoksa serit hic cizilmez (silme yetkisiz kullaniciya
  // "Toplu Sil" gostermek 403 ile biter).
  const actions = [
    onRun && { key: 'run', Icon: IconPlay, label: t('tf.run'), onSelect: onRun },
    onEdit && { key: 'edit', Icon: IconEdit, label: t('tbl2.bulk.btn'), onSelect: onEdit },
    onTransition && {
      key: 'transition',
      Icon: IconRefresh,
      label: t('wf.bulk.btn'),
      onSelect: onTransition,
    },
    onDuplicate && {
      key: 'duplicate',
      Icon: IconCopy,
      label: t('tbl2.dup.btn'),
      onSelect: onDuplicate,
    },
    canAssign &&
      onAssign && {
        key: 'assign',
        Icon: IconUsers,
        label: t('bulk.assignBtn'),
        onSelect: onAssign,
      },
    canLink &&
      onLink && { key: 'link', Icon: IconLink, label: t('bulk.linkBtn'), onSelect: onLink },
    onDelete && {
      key: 'delete',
      Icon: IconTrash,
      label: t('bulk.deleteBtn'),
      onSelect: onDelete,
      danger: true,
    },
  ].filter(Boolean)
  if (!actions.length) return null
  // Silme yalnız tek iş olduğunda düğmedir.
  const [{ Icon, ...main }, ...rest] = actions

  return (
    <div
      className={
        inline
          ? 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2'
          : 'flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-ui-line bg-ui-accent-soft/40 px-4 py-1.5'
      }
    >
      <div className="min-w-0 text-[13px]">
        <div className="flex items-center gap-1.5 overflow-hidden font-semibold text-ui-text">
          <span key={count} className="gx-selection-stack" aria-hidden="true">
            <i />
            {count > 2 && <i />}
            <i />
          </span>
          <span key={'count-' + count} className="ml-roll">
            {t('bulk.selected', { count })}
          </span>
        </div>
        {note && (
          <div className="text-xs text-ui-text-2" data-testid="bulk-note">
            {note}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={main.danger ? 'danger' : 'soft'}
          onClick={main.onSelect}
          data-testid={`bulk-${main.key}-btn`}
        >
          <Icon size={16} /> {main.label}
        </Button>
        <ContextActions
          label={t('bulk.title')}
          testId="bulk-more"
          items={rest.map(({ Icon: ItemIcon, ...item }) => ({
            ...item,
            icon: <ItemIcon size={16} />,
            testId: `bulk-${item.key}-btn`,
            primary: true, // hepsi ilk düzeyde durur, ikinci menü açılmaz
          }))}
        />
        <IconButton label={t('bulk.clear')} onClick={onClear}>
          <IconClose size={16} />
        </IconButton>
      </div>
    </div>
  )
}
