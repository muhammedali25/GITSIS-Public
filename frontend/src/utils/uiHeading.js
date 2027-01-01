// Interface titles are written in sentence case in the dictionaries themselves, so nothing is
// recased at run time. These functions remain the single place a caller passes a title through.
export const interfaceText = (key, value) => value

export function prepareUiHeadings(dictionary, lang) {
  for (const [key, value] of Object.entries(dictionary)) {
    dictionary[key] = interfaceText(key, value, lang)
  }
}

// Title of a window whose text is also a button: same words.
export const windowTitle = (text) => text
