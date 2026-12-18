// ============================================================================
//  InlineRedline.jsx — Sunucunun noktalama düzeyindeki fark işlemlerini (ops) blok içinde çizer.
//  Eklenen <ins> (altı çizili, kişi renginde), silinen <del> (üstü çizili). Tek karakter ve yalnız
//  boşluk işlemleri en az genişlik + çerçeveyle görünür. Her işaretin ipucu "Ad Soyad · tarih";
//  ekran okuyucu "eklendi: …, Ad Soyad" okur (renk tek işaret değildir).
// ============================================================================
import { memo } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { formatDateTime } from '../../../utils/format.js'
import { isTinyOp } from './changeModel.js'
import '../../../styles/motion-changes.css'

function InlineRedline({
  ops,
  name = '',
  at = null,
  color = 0,
  pending = false,
  className = '',
  testId,
}) {
  const { t } = useLang()
  const tip = name ? t('bd.mark.tip', { name, at: at ? formatDateTime(at) : '' }) : undefined
  const by = name ? t('bd.mark.by', { name }) : ''
  return (
    <span className={`tc-redline ${className}`} data-testid={testId}>
      {(ops || []).map((o, i) => {
        if (o.op === 'eq') return <span key={i}>{o.text}</span>
        const Tag = o.op === 'ins' ? 'ins' : 'del'
        const tiny = isTinyOp(o.text)
        return (
          <Tag
            key={i}
            className={`tc-mark tc-${o.op} tc-c${color}${tiny ? ' tc-tiny' : ''}`}
            data-tc-tip={tip}
            data-tiny={tiny ? 'true' : undefined}
            data-pending={pending ? 'true' : undefined}
            data-testid={`tc-${o.op}`}
          >
            <span className="sr-only">{t(o.op === 'ins' ? 'bd.mark.ins' : 'bd.mark.del')}</span>
            {o.text}
            {by && <span className="sr-only">{by}</span>}
          </Tag>
        )
      })}
    </span>
  )
}

export default memo(InlineRedline)
