import { useId } from 'react'
import { Button } from '../../components/ui/index.js'
import { errorText } from './whatIfText.js'

export const field =
  'ui-focus block w-full min-w-0 rounded border border-ui-field bg-ui-surface px-2 py-1.5 text-ui-text'

export function ReadStatus({ resource, t }) {
  if (resource.loading) return <p role="status">{t.busy}</p>
  if (resource.error)
    return (
      <div role="alert">
        {errorText(resource.error, t)} <Button onClick={resource.reload}>{t.retry}</Button>
      </div>
    )
  return null
}

export function WorkbenchSection({ title, children, className = '' }) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className={`min-w-0 space-y-3 ${className}`}>
      <h3 id={heading} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
  )
}
