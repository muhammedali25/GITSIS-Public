import { validRelationName } from '../../utils/documentRelations.js'

export default function RelationName({
  t,
  value,
  onChange,
  onSave,
  disabled,
  creating = false,
  nameLabel,
}) {
  const valid = validRelationName(value)
  return (
    <form
      className="my-2 space-y-1 px-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (valid && !disabled) onSave(value.trim())
      }}
    >
      <label className="block font-semibold">
        {nameLabel || t('dmap.link.name')}
        <input
          required
          autoFocus={creating}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!valid && !!value}
          data-testid="dm-custom-name"
          className="ui-focus mt-1 block h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-sm"
        />
      </label>
      {!valid && value && (
        <p role="alert" className="text-ui-err">
          {t('dmap.link.invalid')}
        </p>
      )}
      <button
        type="submit"
        disabled={!valid || disabled}
        data-testid="dm-custom-save"
        className="ui-focus rounded-md bg-ui-accent-soft px-3 py-2 font-semibold text-ui-accent-soft-fg disabled:opacity-50"
      >
        {t(creating ? 'dmap.link.create' : 'dmap.link.save')}
      </button>
    </form>
  )
}
