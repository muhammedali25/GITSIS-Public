// ============================================================================
//  writingShortcuts.js — Yerinde düzenleyicinin kısayolları (WritingBlockEditor işler). Ayrı bir durum
//  şeridi yoktur: liste genel "?" penceresinde, belge sayfası açıkken gösterilir (shell/shortcuts.js).
//  Bağımlılıksızdır; kabuk bunu içe aktarınca belge modülleri pakete girmez.
// ============================================================================
export const WRITING_SHORTCUT_GROUP = {
  id: 'writing',
  titleKey: 'wr.help.title',
  items: [
    { keys: ['Ctrl', 'Enter'], labelKey: 'wr.sc.next' },
    { keys: ['Ctrl', 'Shift', 'Enter'], labelKey: 'wr.sc.prev' },
    { keys: ['Alt', 'Enter'], labelKey: 'wr.sc.new' },
    { keys: ['Ctrl', 'S'], labelKey: 'wr.sc.stay' },
    { keys: ['Esc'], labelKey: 'wr.sc.cancel' },
  ],
}
