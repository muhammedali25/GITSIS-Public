import { getUiLang } from './uiLang.js'

// Page, window, tab and column titles only, before substitution; buttons and menu rows stay in
// sentence case. Never alter values typed by users.
const labelKey =
  /(?:^|\.)(?:title|heading|header|tab|dialogTitle|pageTitle|sectionTitle|tabLabel|columnTitle|groupTitle|panelTitle|toolbarTitle|[a-zA-Z]+(?:Title|Heading))$|^(?:nav|sn\.nav|tabs|vmg\.phase)\.[^.]+$|^vmg\.[^.]+\.[ab]$|\.(?:tabs|headings|columns|phases)\.[^.]+$/

// Conjunctions and short function words stay small inside a title (TDK; English title case).
const smallWords = {
  tr: new Set(['ve', 'veya', 'ile', 'ya', 'da', 'de', 'ki', 'mi', 'mı', 'mu', 'mü']),
  en: new Set('a an the and or but nor of to in on at by for from with as'.split(' ')),
}

export function uiHeading(template, lang = 'tr') {
  if (typeof template !== 'string') return template
  // Preserve variables, URLs, file paths, commands, mixed-case names and abbreviations.
  return template.replace(
    /\{[^{}]+\}|https?:\/\/\S+|\S*[/\\]\S*|\S+@\S+|\b\w+\.\w+\b|[\p{L}\p{M}\d_]+(?:['’][\p{L}\p{M}]+)*/gu,
    (word, offset) => {
      if (!/^\p{Ll}/u.test(word) || /[\p{Lu}\d_./\\@]/u.test(word)) return word
      if (offset > 0 && smallWords[lang]?.has(word)) return word
      return word[0].toLocaleUpperCase(lang) + word.slice(1)
    },
  )
}

// Column menus also contain notices and sentences, which retain sentence case. So do audit records and
// button texts that a window also shows as its title (that window calls windowTitle).
const sentenceKey =
  /^audit\.s\.|^matrix\.columns\.(?:atLeastOne|limit|noAttributes|notForRows|unknownDropped|moreSelected|down|up|remove|newAttribute|more|reset)$|^nav\.manageMenu$|^(?:dmap\.del\.title|docsel\.formTitle|ep\.first\.heading|junit\.title|link\.unlinkTitle|linkadd\.title|mapEx\.title|matrix\.export\.title|rolesAdmin\.deleteTitle|rte\.table\.header|sourceCompare\.title|spec\.node\.delete\.title|spec\.props\.title|topbar\.projectsTitle|tpl\.help\.title|transfer\.receiptTitle)$/

export function interfaceText(key, value, lang) {
  return labelKey.test(key) && !sentenceKey.test(key) ? uiHeading(value, lang) : value
}

export function prepareUiHeadings(dictionary, lang) {
  for (const [key, value] of Object.entries(dictionary)) {
    dictionary[key] = interfaceText(key, value, lang)
  }
}

// Title of a window whose text is also a button: same words, title capitals.
export const windowTitle = (text) => uiHeading(text, getUiLang())
