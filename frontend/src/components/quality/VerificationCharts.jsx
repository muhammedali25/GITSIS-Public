// ============================================================================
//  VerificationCharts.jsx — Kapsam raporu için iki grafik: doğrulama yöntemleri (halka) ve test
//  sonuçları (yığın çubuk). Veri saf yardımcılardan (visualUtils.js) gelir.
// ============================================================================
import { useT } from '../rich/useT.js'
import { verificationMethodLabel } from '../../utils/testVerification.js'
import { seriesColor } from '../metrics/chartParts.jsx'
import DonutChart from './DonutChart.jsx'
import StackedBar from './StackedBar.jsx'
import { methodCounts, resultCounts } from './visualUtils.js'

export function VerificationMethodDonut({ requirements, mono = false }) {
  const t = useT()
  const c = methodCounts(requirements)
  // Yöntemler kategoridir: seri rengi (sıra sabit). "Yöntemsiz" nötr kalır.
  const seg = (key, label, tone, n) => ({
    key,
    label,
    value: c[key],
    tone,
    ...(n ? { color: seriesColor(n, tone) } : {}),
  })
  const segments = [
    seg('T', verificationMethodLabel('Test', t), 'accent', 1),
    seg('A', verificationMethodLabel('Analysis', t), 'info', 2),
    seg('I', verificationMethodLabel('Inspection', t), 'warn', 3),
    seg('D', verificationMethodLabel('Demonstration', t), 'ok', 4),
    seg('C', t('qv.method.C'), 'err', 5),
    seg('none', t('qv.method.none'), 'text-3'),
  ].filter((s) => s.value > 0 || ['T', 'A', 'I', 'D'].includes(s.key))
  return (
    <div>
      <DonutChart
        testId="method-donut"
        title={t('qv.method.title')}
        segments={segments}
        ariaKey="qv.method.aria"
        centerLabel={t('qv.method.center')}
        mono={mono}
      />
      <p className="mt-2 text-xs text-ui-text-3">{t('qv.method.hint')}</p>
    </div>
  )
}

export function TestResultStackedBar({ testCases, mono = false }) {
  const t = useT()
  const c = resultCounts(testCases)
  const segments = [
    { key: 'passed', label: t('tv.passed'), value: c.passed, tone: 'ok' },
    { key: 'failed', label: t('tv.failed'), value: c.failed, tone: 'err' },
    { key: 'notRun', label: t('tv.notRun'), value: c.notRun, tone: 'text-3' },
    { key: 'other', label: t('qv.result.other'), value: c.other, tone: 'warn' },
  ].filter((s) => s.value > 0 || s.key !== 'other')
  return (
    <StackedBar
      testId="result-bar"
      title={t('qv.result.title')}
      segments={segments}
      ariaKey="qv.result.aria"
      mono={mono}
    />
  )
}
