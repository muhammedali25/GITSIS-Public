import { useLang } from '../../context/LanguageContext.jsx'
import { levelStroke } from '../../utils/levelTokens.js'
import '../../styles/motion-trace.css'

const ROW_H = 56
const GAP = 14

function Box({ level, title, count, extra, testId, align = 'left', delay = 0 }) {
  return (
    <div
      data-testid={testId}
      style={{ borderColor: levelStroke(level), height: ROW_H }}
      className={`flex min-w-0 flex-col justify-center gap-0.5 rounded-lg border bg-ui-surface px-3 ${
        align === 'right' ? 'items-end text-right' : 'items-start'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span className="truncate text-[12px] font-semibold text-ui-text">{title}</span>
      </div>
      <span
        className="tm-count-in text-[12px] tabular-nums text-ui-text-2"
        style={{ '--tm-d': delay }}
      >
        {count}
        {extra ? <span className="text-ui-text-3"> · {extra}</span> : null}
      </span>
    </div>
  )
}

export default function VModel({ data, className = '' }) {
  const { t } = useLang()
  const pairs = data?.pairs || []
  return (
    <section
      data-testid="vmodel"
      aria-label={t('ovv.vm.title')}
      className={`card p-5 ${className}`}
    >
      <h3 className="mb-3 text-sm font-bold text-ui-text">{t('ovv.vm.title')}</h3>
      <div className="grid grid-cols-[1fr_44px_1fr] items-start">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
          {t('ovv.vm.left')}
        </p>
        <span aria-hidden="true" />
        <p className="mb-2 text-right text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
          {t('ovv.vm.right')}
        </p>
        {pairs.map((p, i) => (
          <PairRow key={p.id} p={p} t={t} inset={i} total={pairs.length} />
        ))}
      </div>
      <ul className="sr-only" data-testid="vmodel-text">
        {pairs.map((p) => (
          <li key={p.id}>
            {t('ovv.vm.pair', {
              a: t(`ovv.level.${p.reqLevel}`),
              ra: p.reqCount,
              b: t(`ovv.level.${p.testLevel}`),
              tb: p.testCount,
              v: p.verified,
            })}
          </li>
        ))}
      </ul>
    </section>
  )
}

// V biçimi: derin seviye (ASGD) içte; sol/sağ kutular kenarlardan içeri doğru kayar.
// 49: bağlar sırayla çizilir (LINK_MS arayla), sayılar kendi bağları çizildikten sonra belirir.
const LINK_MS = 450
function PairRow({ p, t, inset }) {
  const linkAt = inset * LINK_MS
  const countAt = linkAt + 600
  const pad = { paddingLeft: inset * 14, paddingRight: inset * 14, marginBottom: GAP }
  return (
    <>
      <div style={pad}>
        <Box
          level={p.reqLevel}
          title={t(`ovv.level.${p.reqLevel}`)}
          count={t('ovv.vm.reqs', { n: p.reqCount })}
          testId={`vmodel-req-${p.id}`}
          delay={countAt}
        />
      </div>
      <div
        aria-hidden="true"
        className="flex items-center"
        style={{ height: ROW_H }}
        data-testid={`vmodel-link-${p.id}`}
      >
        <div
          className="tm-reveal-x w-full border-t-2 border-dashed"
          style={{ borderColor: levelStroke(p.reqLevel), '--tm-d': linkAt }}
        />
      </div>
      <div style={pad}>
        <Box
          level={p.testLevel}
          title={t(`ovv.level.${p.testLevel}`)}
          count={t('ovv.vm.tests', { n: p.testCount })}
          extra={t('ovv.vm.ratio', { v: p.verified, n: p.testCount })}
          testId={`vmodel-test-${p.id}`}
          align="right"
          delay={countAt}
        />
      </div>
    </>
  )
}
