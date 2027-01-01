// ============================================================================
//  DropZone.jsx — Dosya bırakma alanı: ne yapılacağı, kabul edilen biçimler ve düğme. Sayfanın tek
//  işiyken ortalı ve geniştir; altında liste ya da seçilmiş dosya varken (`compact`) tek satırdır.
//  Sürükleme olaylarını ve dosya alanını kullanan sayfa verir. `onPick`: alanın boş yerine tıklanınca
//  da dosya seçilir (klavyede bu iş düğmenindir). `progress` (0–100): yükleme çizgisi, yer kaplamaz.
//    <DropZone over={over} title={…} hint={…} onDrop={…}><Button …>Dosya seç</Button></DropZone>
// ============================================================================
import EmptyState from '../ui/EmptyState.jsx'
import { IconUpload } from './Icons.jsx'
import Meter from '../ui/Meter.jsx'

export default function DropZone({
  over = false,
  compact = false,
  title,
  hint = null,
  onPick = null,
  progress = null,
  children = null,
  ...rest
}) {
  return (
    <div
      {...rest}
      onClick={
        onPick ? (e) => !e.target.closest('button, select, input, label, a') && onPick() : undefined
      }
      className={`relative rounded-xl border-2 border-dashed motion-safe:transition-colors ${
        onPick ? 'cursor-pointer' : ''
      } ${over ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-field bg-ui-surface-2'}`}
    >
      {compact ? (
        <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-[15px] py-2">
          <IconUpload size={16} className="shrink-0 text-ui-text-3" />
          <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-baseline gap-x-2 text-[13px]">
            {title}
            {hint}
          </div>
          {children}
        </div>
      ) : (
        <EmptyState
          icon={<IconUpload size={32} />}
          title={title}
          hint={hint}
          action={children}
          className="!py-8 [&>p]:max-w-2xl"
        />
      )}
      {progress != null && (
        <Meter
          role="progressbar"
          label={typeof title === 'string' ? title : undefined}
          value={progress}
          className="absolute inset-x-4 bottom-1 h-1 bg-ui-surface-3"
          fill="bg-ui-accent motion-safe:transition-all"
        />
      )}
    </div>
  )
}
