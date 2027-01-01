// ============================================================================
//  Field.jsx — Form alanı sarmalayıcıları: etiket üstte, yardım altta, hata
//  satır içi; giriş kenarlığı `--ui-field` (>= 3:1). Native <select> yalnız
//  <= 7 sabit seçenekte (combobox için shell/CommandPalette deseni).
// ============================================================================
import { cloneElement, forwardRef, useId, useState } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { translate } from '../../i18n/translate.js'
import OutcomeIcon from './OutcomeIcon.jsx'

export function Field({ label, help = null, error = null, children, className = '' }) {
  const id = useId()
  const describedBy = [
    children.props['aria-describedby'],
    help && `${id}-help`,
    error && `${id}-err`,
  ]
    .filter(Boolean)
    .join(' ')
  const control = cloneElement(children, {
    id,
    'aria-describedby': describedBy || undefined,
    'aria-invalid': error ? true : undefined,
  })
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-ui-text-2">
        {label}
      </label>
      {control}
      {help && (
        <p id={`${id}-help`} className="mt-1 text-xs text-ui-text-3">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-ui-err">
          {error}
        </p>
      )}
    </div>
  )
}

const CONTROL =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text placeholder:text-ui-text-3 disabled:opacity-60'

/** Parola kutusu: sağındaki göz yazılanı gösterir ya da gizler. Alan kapanınca yine gizli başlar. */
export const SecretInput = forwardRef(function SecretInput({ className = '', ...props }, ref) {
  const t = useLangOptional()?.t || translate
  const [shown, setShown] = useState(false)
  const name = t(shown ? 'pw.hidePassword' : 'pw.showPassword')
  return (
    <span className="relative block">
      <input
        ref={ref}
        spellCheck={false}
        autoCapitalize="off"
        {...props}
        type={shown ? 'text' : 'password'}
        className={`${className} !pr-10`}
      />
      <button
        type="button"
        aria-label={name}
        title={name}
        disabled={props.disabled}
        // Odak yazı kutusunda kalır; imleç yerini kaybetmez.
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => setShown(!shown)}
        className="ui-focus absolute inset-y-0 right-1 my-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-ui-text-2 hover:text-ui-text disabled:opacity-60"
      >
        <OutcomeIcon an="goz" state={shown} />
      </button>
    </span>
  )
})

export const Input = forwardRef(function Input({ className = '', reveal = true, ...props }, ref) {
  const Tag = reveal && props.type === 'password' ? SecretInput : 'input'
  return <Tag ref={ref} {...props} className={`${CONTROL} ${className}`} />
})

export function Select({ className = '', children, ...props }) {
  return (
    <select {...props} className={`${CONTROL} ${className}`}>
      {children}
    </select>
  )
}

export const SearchInput = forwardRef(function SearchInput({ className = '', ...props }, ref) {
  return <input ref={ref} type="search" {...props} className={`${CONTROL} ${className}`} />
})
