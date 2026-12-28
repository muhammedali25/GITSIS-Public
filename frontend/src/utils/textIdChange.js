// Renaming is explicit and conditional on the code the editor actually opened.
export function textIdChange(original, value) {
  if (!original || typeof value !== 'string' || value.trim() === original) return {}
  return { text_id: value.trim(), expectedTextId: original }
}
