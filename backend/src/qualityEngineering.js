// Original GİTSİS checks informed by NALABS and Manual Test Sensei.
// https://github.com/eduardenoiu/NALABS
// https://github.com/easy-software-ufal/manual-test-sensei/blob/main/ManualTestSensei/matchers.py
// https://github.com/gherkin-lint/gherkin-lint (only-one-when)
import { fold } from './textFold.js';
import { tadHtml, tadVisibleText } from './tadRich.js';

export const engineeringRules = [
  {
    id: 'QA-TEST-CRITERIA',
    severity: 'major',
    scope: 'link',
    advisory: true,
    gtwr: 'Verifiability',
    title: { tr: 'Test kabul ölçütü uyuşmuyor', en: 'Conflicting test acceptance criterion' },
    explanation: {
      tr: 'Beklenen sonuç, gereksinimin sınırı dışındaki bir değeri kabul ediyor.',
      en: 'The expected result allows a value outside the requirement.',
    },
    suggestion: {
      tr: 'Gereksinimi ve ilgili test adımının beklenen sonucunu birlikte gözden geçirin.',
      en: 'Review the requirement and the expected result of the linked test step together.',
    },
  },
  {
    id: 'QA-BOUNDS',
    severity: 'major',
    scope: 'text',
    gtwr: 'Verifiability',
    title: { tr: 'Alt ve üst sınır çelişiyor', en: 'Conflicting bounds' },
    explanation: {
      tr: 'Aynı birimde verilen alt sınır üst sınırdan büyük.',
      en: 'The lower bound exceeds the upper bound for the same unit.',
    },
    suggestion: { tr: 'Kabul edilebilir aralığı kontrol edin.', en: 'Check the accepted range.' },
  },
  {
    id: 'QA-REFERENCE',
    severity: 'minor',
    scope: 'text',
    gtwr: 'Verifiability',
    title: { tr: 'Kaynak belirsiz', en: 'Unclear reference' },
    explanation: {
      tr: 'Hangi standardın veya dokümanın esas alınacağı açık olmayabilir.',
      en: 'The applicable standard or document may be unclear.',
    },
    suggestion: {
      tr: 'Kısa kodu ve gerekiyorsa ilgili bölüm veya sürümü belirtin.',
      en: 'Give a reference code and, if needed, a section or version.',
    },
  },
  {
    id: 'QA-TEST-ACTION',
    severity: 'major',
    scope: 'item',
    gtwr: 'Manual test design',
    title: { tr: 'Test eylemi eksik', en: 'Missing test action' },
    explanation: {
      tr: 'Beklenen sonuca nasıl ulaşılacağı belirtilmemiş.',
      en: 'The action that produces the expected result is missing.',
    },
    suggestion: {
      tr: 'Uygulanacak işlemi ve gerekli girdiyi yazın.',
      en: 'State the operation and any required input.',
    },
  },
  {
    id: 'QA-TEST-EXPECTED',
    severity: 'major',
    scope: 'item',
    gtwr: 'Manual test design',
    title: { tr: 'Beklenen sonuç eksik', en: 'Missing expected result' },
    explanation: { tr: 'Bu adım için geçme ölçütü eksik.', en: 'The step lacks a pass criterion.' },
    suggestion: {
      tr: 'Ekranda görülecek değeri, çıktıyı veya durum değişikliğini belirtin.',
      en: 'Specify the visible value, output or state change.',
    },
  },
  {
    id: 'QA-TEST-OBSERVABLE',
    severity: 'major',
    scope: 'item',
    gtwr: 'Manual test design',
    title: { tr: 'Sonuç doğrulanabilir mi?', en: 'Is the result verifiable?' },
    explanation: {
      tr: 'Sonuç eylemi tekrarlıyor veya neyin gözleneceğini açıklamıyor.',
      en: 'The expected result repeats the action or lacks an observable outcome.',
    },
    suggestion: {
      tr: '“Doğru çalışır” yerine gözlenebilir sonucu yazın. Örneğin “Hazır ışığı yanar.”',
      en: 'Replace “works correctly” with an observable result such as “The ready light turns on.”',
    },
  },
  {
    id: 'QA-TEST-REPEAT',
    severity: 'info',
    scope: 'item',
    gtwr: 'Manual test design',
    title: { tr: 'Aynı adım art arda yazılmış', en: 'Consecutive repeated step' },
    explanation: {
      tr: 'Bir önceki adımla eylem ve sonuç aynı.',
      en: 'The previous step has the same action and outcome.',
    },
    suggestion: {
      tr: 'Tekrar gerekiyorsa sayısını veya değişen girdiyi açıklayın.',
      en: 'If intentional, specify the repeat count or the changed input.',
    },
  },
  {
    id: 'QA-TEST-SPLIT',
    severity: 'minor',
    scope: 'item',
    gtwr: 'Manual test design',
    title: { tr: 'Aynı adımda birden çok işlem', en: 'Multiple operations in one step' },
    explanation: {
      tr: 'Ayrı ayrı uygulanabilecek işlemler bir adımda toplanmış olabilir.',
      en: 'The step may combine independent operations.',
    },
    suggestion: {
      tr: 'Sonuçları farklıysa her işlemi kendi sonucuyla ayrı bir adımda gösterin.',
      en: 'If outcomes differ, give each action its own step and outcome.',
    },
  },
];

const clean = (value) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
const normal = (value) =>
  fold(clean(value))
    .replace(/[.!:;]+$/u, '')
    .trim();
const placeholder = /^(?:-|—|\.{2,}|tbd|tbc|tbr|\?+|belirlenecek|to be determined|todo)$/;
const vague =
  /^(?:(?:sistem|uygulama|cihaz|islem|sonuc|test|the system|the application|it|system|application|device|operation|test) )?(?:ok|basarili(?:dir| olur| olmali(?:dir)?)?|uygun(?:dur)?|dogru(?:dur)?|sorun yok|hata yok|(?:dogru|duzgun|normal|beklendigi gibi|gerektigi gibi|istenildigi gibi|sorunsuz|uygun sekilde) (?:calisir|calismali(?:dir)?|olur|olmali(?:dir)?|tamamlanir)|calisir|calismali(?:dir)?|works?(?: correctly| properly| as expected| normally)?|is successful|successful|success|pass(?:es)?|as expected|correct|expected result)$/;
const command =
  /^(?:tikla(?:yin)?|bas(?:in)?|sec(?:in)?|ac(?:in)?|kapat(?:in)?|gir(?:in)?|gonder(?:in)?|kaydet|kaydedin|click|press|select|open|close|enter|send|save)$/;
const isCommand = (part) => {
  const words = part.trim().split(/\s+/);
  return command.test(words[0]) || command.test(words.at(-1));
};

export function stepIssues(steps) {
  const issues = [];
  let last = '';
  if (!Array.isArray(steps)) return issues;
  // A picture is content the wording rules cannot judge. Two pictures are not
  // evidence of a repeated step or of an outcome that restates the action.
  const picture = '▧';
  steps.forEach((step, index) => {
    const row = {
      action: tadVisibleText(step?.action, { image: picture }),
      expected: tadVisibleText(step?.expected, { image: picture }),
    };
    const a = normal(row.action),
      e = normal(row.expected);
    const pictured = [step?.action, step?.expected].some((v) => /<img\b/i.test(tadHtml(v) ?? ''));
    const key = JSON.stringify([a, e]);
    const issue = (ruleId, field) =>
      issues.push({
        ruleId,
        step: index + 1,
        field,
        key,
        excerpt: clean(row[field] || row.action || row.expected),
      });
    if (!a && !e) {
      last = '';
      return;
    }
    if (!a || placeholder.test(a)) issue('QA-TEST-ACTION', 'action');
    else if (a.split(/\s*(?:;|\bve ardindan\b|\band then\b)\s*/).filter(isCommand).length >= 2)
      issue('QA-TEST-SPLIT', 'action');
    if (!e || placeholder.test(e)) issue('QA-TEST-EXPECTED', 'expected');
    else if ((e === a && !pictured) || vague.test(e)) issue('QA-TEST-OBSERVABLE', 'expected');
    else if (key === last && !pictured) issue('QA-TEST-REPEAT', 'action');
    last = key;
  });
  return issues;
}

export function* vagueReferences(sentence) {
  const f = fold(sentence);
  // A named identifier elsewhere in this sentence can already resolve the reference.
  if (/\b(?:[a-z]{2,}[- /]\d{2,}|[a-z]{2,}(?:-[a-z\d]+){1,}|[a-z]{2,}\d{2,})\b/i.test(f) || /[“"«]/.test(f)) return;
  const refs =
    /\b(?:(?:yururlukteki|gecerli|mevcut) (?:standart|dokuman|sartname|prosedur)(?:lar|ler)?(?:a|e|ya|ye|in|un|nin|nun)?|(?:the )?(?:applicable|relevant|current) (?:standards?|documents?|specifications?|procedures?))\b/gu;
  yield* f.matchAll(refs);
}
