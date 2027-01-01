// ============================================================================
//  Button.jsx — Düğme ve simge düğmesi. Birincil / vurgulu / ikincil / hayalet / tehlikeli.
//  Boy: 28 (sm, satır içi) · 32 (md) · 40 (lg, dokunmatik ve giriş). Ekranda tek birincil
//  düğme bulunur; sayfa içindeki ana iş vurguludur. Simge düğmesi `label` ister.
// ============================================================================
import { forwardRef } from 'react'
import { formatPercent } from '../../utils/percent.js'
import ActionMark from './ActionMark.jsx'
import Tooltip from './Tooltip.jsx'

const VARIANT = {
  primary: 'ui-accent-fill bg-ui-accent text-ui-accent-fg border border-transparent',
  soft: 'btn-soft border border-transparent bg-ui-accent-soft text-ui-accent-soft-fg hover:brightness-95 dark:hover:brightness-110',
  secondary: 'border border-ui-field bg-ui-surface text-ui-text hover:bg-ui-surface-2',
  ghost: 'border border-transparent text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text',
  danger: 'border border-ui-err/50 bg-ui-err-bg text-ui-err hover:brightness-95',
}
const SIZE = {
  sm: 'h-7 gap-1 px-2 text-xs',
  md: 'h-8 gap-1.5 px-3 text-[13px]',
  lg: 'h-10 gap-2 px-4 text-sm',
}
const ICON_SIZE = { sm: 'h-7 w-7', md: 'h-8 w-8', lg: 'h-10 w-10' }

const base =
  'ui-focus inline-flex shrink-0 select-none items-center justify-center rounded-md font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50'

export const Button = forwardRef(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    progress,
    actionIcon,
    actionState = 'idle',
    className = '',
    children,
    ...rest
  },
  ref,
) {
  const busy = loading || actionState === 'pending'
  const measured = busy && Number.isFinite(progress)
  const percent = measured ? Math.min(100, Math.max(0, Math.round(progress))) : null
  const state = busy ? 'pending' : actionState
  return (
    <button
      ref={ref}
      type="button"
      aria-busy={busy || undefined}
      {...rest}
      data-action-state={state === 'idle' ? undefined : state}
      disabled={rest.disabled || busy}
      className={`gx-press ${busy && (!actionIcon || measured) ? 'relative' : ''} ${base} ${VARIANT[variant]} ${SIZE[size]} ${className}`}
    >
      {actionIcon && <ActionMark state={state}>{actionIcon}</ActionMark>}
      {children}
      {measured && <span className="tabular-nums">{formatPercent(percent)}</span>}
      {busy && (!actionIcon || measured) && (
        <span
          aria-hidden="true"
          className="gx-button-progress"
          data-measured={measured || undefined}
          style={measured ? { '--gx-transferred': percent + '%' } : undefined}
        />
      )}
    </button>
  )
})

export const IconButton = forwardRef(function IconButton(
  { label, shortcut = null, variant = 'ghost', size = 'md', className = '', children, ...rest },
  ref,
) {
  return (
    <Tooltip label={label} shortcut={shortcut}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        data-shortcut={shortcut || undefined}
        {...rest}
        className={`gx-press ${base} ${VARIANT[variant]} ${ICON_SIZE[size]} ${className}`}
      >
        {children}
      </button>
    </Tooltip>
  )
})

export default Button
