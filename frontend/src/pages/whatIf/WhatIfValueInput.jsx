import { useState } from 'react'
import RichTextEditor from '../../components/common/RichTextEditor.jsx'
import { TadTextEditor } from '../../components/spec/TadText.jsx'
import { isTadRich } from '../../components/spec/tadText.js'
import { field } from './whatIfUi.jsx'
import { fieldRule } from './whatIfFields.js'
import { parsePlannedMethods, togglePlannedMethod } from '../../utils/plannedMethods.js'

export default function WhatIfValueInput({ name, value, onChange, disabled, title, t }) {
  const rule = fieldRule(name)
  // Once a field has shown formatting, keep its editor: clearing the last bold word
  // must not swap the control while the user is typing.
  const [formatted, setFormatted] = useState('')
  const rich = rule?.format === 'text' && rule.multiline
  if (rich && isTadRich(value) && formatted !== name) setFormatted(name)
  if (!rule) return <p className="text-sm text-ui-text-3">{t.selectField}</p>
  if (rule.format === 'html')
    return (
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{title}</p>
        <RichTextEditor
          value={value}
          ariaLabel={title}
          onChange={onChange}
          readOnly={disabled}
          minHeight={100}
        />
      </div>
    )
  if (rule.format === 'multi') {
    // Bir ya da birkaç yöntem; değer kanonik virgüllü metin ('' = boş).
    const selected = parsePlannedMethods(value)
    return (
      <fieldset className="min-w-0" disabled={disabled} data-testid="whatif-planned-methods">
        <legend className="font-medium">{title}</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {rule.choices.map((option) => (
            <label key={option} className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={selected.includes(option)}
                onChange={(event) =>
                  onChange(togglePlannedMethod(selected, option, event.target.checked))
                }
              />
              {t[`method.${option}`]}
            </label>
          ))}
          {selected.length === 0 && <span className="text-ui-text-3">{t.emptyValue}</span>}
        </div>
      </fieldset>
    )
  }
  if (rule.format === 'enum')
    return (
      <label className="block">
        {title}
        <select
          className={field}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{t.emptyValue}</option>
          {rule.choices.map((option) => (
            <option key={option} value={option}>
              {t[`method.${option}`]}
            </option>
          ))}
        </select>
      </label>
    )
  if (rich && (formatted === name || isTadRich(value)))
    return (
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{title}</p>
        <TadTextEditor
          label={title}
          value={value}
          onChange={onChange}
          limit={rule.max}
          readOnly={disabled}
        />
      </div>
    )
  const Input = rule.multiline || rule.format === 'json' ? 'textarea' : 'input'
  return (
    <label className="block">
      {title}
      <Input
        className={`${field}${rule.format === 'json' ? ' font-mono' : ''}`}
        value={value}
        rows={Input === 'textarea' ? 3 : undefined}
        maxLength={rule.max}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}
