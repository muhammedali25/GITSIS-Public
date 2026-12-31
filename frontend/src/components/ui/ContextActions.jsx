import Menu from './Menu.jsx'
export { actionTarget } from './actionContext.js'

// Kept next to its own target. Permissions and callbacks come from the current
// render, including during a change of role or a background refresh.
export default function ContextActions({
  label,
  items,
  className = '',
  testId,
  header,
  trigger,
  onOpen,
  align,
}) {
  const commands = items.filter(
    (i) => i && !i.hidden && (i.disabled || typeof i.onSelect === 'function'),
  )
  if (!commands.length) return null
  return (
    <Menu
      key={label}
      context
      label={label}
      header={header ?? label}
      onOpen={onOpen}
      align={align}
      buttonProps={{ 'data-context-button': '', 'data-testid': testId }}
      tooltip={false}
      buttonClassName={'context-trigger shrink-0 ' + className}
      trigger={
        trigger ?? (
          <svg
            data-oa6="more"
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <circle data-oa6-part="pulse" cx="4" cy="10" r="1.6" />
            <circle data-oa6-part="pulse" cx="10" cy="10" r="1.6" />
            <circle data-oa6-part="pulse" cx="16" cy="10" r="1.6" />
          </svg>
        )
      }
      items={commands}
    />
  )
}
