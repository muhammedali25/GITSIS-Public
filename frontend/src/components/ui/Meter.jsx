// ============================================================================
//  Meter.jsx — Tek değerli ilerleme / doluluk çubuğu. `className` boyu ve zemini, `fill`
//  dolgunun rengini verir; Modern temada `.ot-cubuk` 4 px yapar (ortak-esleme.css). `role` sürmekte olan
//  iş için "progressbar", ölçüm için "meter". `value` verilmezse belirsizdir.
// ============================================================================
export default function Meter({
  value,
  max = 100,
  label,
  valueText,
  role = 'meter',
  as: Tag = 'div',
  className = '',
  fill = 'bg-ui-accent',
  ...rest
}) {
  const known = Number.isFinite(value)
  const width = known && max ? Math.max(0, Math.min(100, (value / max) * 100)) : 100
  return (
    <Tag
      {...rest}
      role={role}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={known ? value : undefined}
      aria-valuetext={valueText}
      className={`ot-cubuk overflow-hidden rounded-full ${className}`}
    >
      <Tag className={`block h-full rounded-full ${fill}`} style={{ width: `${width}%` }} />
    </Tag>
  )
}
