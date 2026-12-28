// Gizlilik derecesinin çıktılardaki adı ve damga metni. Word, Excel ve HTML aynı listeyi kullanır.
// Dört sınıf vardır. 5 yalnız eski kayıtlarda kalan üst seviyedir ve "Çok Gizli" yazılır.
export const MARKS = {
  tr: {
    locale: 'tr-TR',
    marks: ['Tasnif Dışı', 'Hizmete Özel', 'Gizli', 'Çok Gizli', 'Çok Gizli'],
    marking: 'Gizlilik',
  },
  en: {
    locale: 'en-US',
    marks: ['Unclassified', 'Restricted', 'Secret', 'Top Secret', 'Top Secret'],
    marking: 'Classification',
  },
};

// Damga yalnız derecenin adıdır. Önüne "Gizlilik" ve sayı yazılmaz.
export const markLabel = (t, level) => t.marks[level - 1] || String(level);
export const markText = (t, level) => markLabel(t, level).toLocaleUpperCase(t.locale);

// 3.6.1 ve öncesinin damgası: "GİZLİLİK: 1 – TASNİF DIŞI". Eski dokümanların üst ve alt bilgisinde durur.
export const OLD_MARKS = Object.entries({ tr: 'GİZLİLİK', en: 'CLASSIFICATION' }).flatMap(([lang, prefix]) =>
  MARKS[lang].marks.map((_, i) => {
    const text = markText(MARKS[lang], i + 1);
    return { old: `${prefix}: ${i + 1} – ${text}`, text };
  }),
);
