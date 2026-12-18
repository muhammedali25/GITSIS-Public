// Only interface labels, before substitution. Never alter values typed by users.
const labelKey =
  /(?:^|\.)(?:title|heading|header|button|btn|cta|tab|menuItem|dialogTitle|pageTitle|sectionTitle|actionLabel|buttonLabel|tabLabel|columnTitle|groupTitle|panelTitle|toolbarTitle|[a-zA-Z]+(?:Title|Heading|Button|Btn|CTA))$|^(?:nav|tabs|vmg\.phase)\.[^.]+$|^vmg\.[^.]+\.[ab]$|\.(?:tabs|buttons|headings|columns|phases)\.[^.]+$/

export function uiHeading(template, lang = 'tr') {
  if (typeof template !== 'string') return template
  // Preserve variables, URLs, file paths, commands, mixed-case names and abbreviations.
  return template.replace(
    /\{[^{}]+\}|https?:\/\/\S+|\S*[/\\]\S*|\S+@\S+|\b\w+\.\w+\b|[\p{L}\p{M}\d_]+(?:['’][\p{L}\p{M}]+)*/gu,
    (word) => {
      if (!/^\p{Ll}/u.test(word) || /[\p{Lu}\d_./\\@]/u.test(word)) return word
      return word[0].toLocaleUpperCase(lang) + word.slice(1)
    },
  )
}

export function prepareUiHeadings(dictionary, lang) {
  for (const [key, value] of Object.entries(dictionary)) {
    if (labelKey.test(key)) dictionary[key] = uiHeading(value, lang)
  }
}
