import { normalizeCellForDef } from './importColumns.js';

// Localize only the seeded choices. A project can replace the definition or
// introduce its own labels, including a distinct choice named "Orta".
const tr = new Map([
  ['High', 'Yüksek'],
  ['Medium', 'Orta'],
  ['Low', 'Düşük'],
]);

export function xlsxPriorityLabel(def, value, lang) {
  if (lang !== 'tr' || def?.key !== 'priority' || def.dataType !== 'select' || !Array.isArray(def.options))
    return value;
  const label = tr.get(value);
  if (!label || !def.options.some((o) => o?.value === value && o.label === value)) return value;
  // The editable view importer resolves option names before translated aliases.
  const parsed = normalizeCellForDef(def, label);
  return (def.multiple ? parsed[0] : parsed) === value ? label : value;
}
