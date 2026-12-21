// QA-TEST-CRITERIA yalnızca doğrulanmış iki sınırın etiketlerini döndürür.
// Serbest metin, ileti ve alıntıdan ölçüt çıkarmayız. Sembollerde harf boyutu önemlidir.
const units = new Map()
function register(dimension, factor, symbols, offset = 0) {
  for (const symbol of symbols.split(' ')) units.set(symbol, { dimension, factor, offset })
}
register('time', 1e-9, 'ps')
register('time', 1e-6, 'ns')
register('time', 0.001, 'µs μs us')
register('time', 1, 'ms millisecond milliseconds milisaniye')
register('time', 1000, 's sn sec second seconds saniye')
register('time', 60000, 'min dk minute minutes dakika')
register('time', 3600000, 'h hr hour hours saat')
register('time', 86400000, 'd day days gün')
register('percent', 1, '% percent yüzde')
register('count', 1, 'attempt attempts retry retries deneme tekrar')
register('voltage', 1, 'V')
register('voltage', 0.001, 'mV')
register('frequency', 1, 'Hz hz')
register('frequency', 1000, 'kHz khz')
register('frequency', 1e6, 'MHz mhz')
register('frequency', 1e9, 'GHz ghz')
register('pressure', 1, 'Pa')
register('pressure', 1000, 'kPa')
register('pressure', 100000, 'bar')
register('volume', 1, 'ml mL')
register('volume', 1000, 'L')
register('temperature', 1, '°C ℃')
register('temperature', 5 / 9, '°F ℉', -32)
register('bytes', 1, 'B byte bytes bayt')
register('bytes', 1000, 'kB KB kilobyte kilobytes')
register('bytes', 1e6, 'MB megabyte megabytes')
register('bytes', 1e9, 'GB gigabyte gigabytes')
register('bytes', 1024, 'KiB kibibyte kibibytes')
register('bytes', 1048576, 'MiB mebibyte mebibytes')
register('bytes', 1073741824, 'GiB gibibyte gibibytes')
register('bytes', 0.125, 'b')
register('bytes', 125, 'kb')
register('bytes', 125000, 'Mb')
register('bytes', 125000000, 'Gb')

function boundary(label) {
  if (typeof label !== 'string' || label.length > 64) return null
  const parts = /^([≤≥<>=]?)\s*(%\s*)?([+−-]?\d+(?:[.,]\d+)?)\s*(%|°\s?[CF]|℃|℉|\p{L}+)?$/u.exec(
    label,
  )
  if (!parts || Boolean(parts[2]) === Boolean(parts[4])) return null
  const raw = parts[3].replace('−', '-')
  if (/^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(raw)) return null
  const symbol = parts[2] ? '%' : parts[4].replace(/\s/g, '')
  const unit = units.get(symbol)
  if (!unit) return null
  const number = Number(raw.replace(',', '.'))
  const value = (number + unit.offset) * unit.factor
  return Number.isFinite(value) ? { ...unit, number, value, symbol, op: parts[1] || '=' } : null
}

const upper = (op) => op === '<' || op === '≤'

// Round the axis outward, never the limits. For example, 25 and 27 share 0–30.
function axisEnd(value) {
  if (!value) return 0
  const step = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / step) * step
}

export function acceptanceScale(finding) {
  if (finding?.ruleId !== 'QA-TEST-CRITERIA' || !finding.advisory || finding.waived) return null
  const req = boundary(finding.data?.required)
  const test = boundary(finding.data?.expected)
  if (!req || !test || req.dimension !== test.dimension) return null
  const delta = test.value - req.value
  // Salt karşılaştırma işareti farkına sayısal bir şerit uydurma.
  if (Math.abs(delta) <= 1e-10 * Math.max(1, Math.abs(req.value), Math.abs(test.value))) return null
  // Daha sıkı veya kesişen bir test sınırı için aşım işareti gösterme.
  if (req.op !== '=' && upper(req.op) !== delta > 0) return null
  if (req.op === '=' && test.op !== '=' && upper(test.op) === delta > 0) return null
  // Kaynak Fahrenheit ise sıfır noktası da Fahrenheit ölçeğine ait olmalı.
  const a = req.number
  const b = test.value / req.factor - req.offset
  const min = -axisEnd(Math.max(0, -a, -b)) || 0
  const max = axisEnd(Math.max(0, a, b))
  const span = max - min
  if (!Number.isFinite(span) || !span) return null
  const at = (value) => ((value - min) / span) * 100
  return {
    min,
    max,
    zero: at(0),
    required: at(a),
    expected: at(b),
    difference: Math.abs(delta) / req.factor,
    direction: delta > 0 ? 'above' : 'below',
    requiredOp: req.op,
    expectedOp: test.op,
    requiredValue: a,
    expectedValue: test.number,
    convertedValue: b,
    expectedUnit: test.symbol,
    unit: req.dimension === 'percent' ? '%' : req.symbol,
  }
}
