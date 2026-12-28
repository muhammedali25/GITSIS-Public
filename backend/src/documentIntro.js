import { cleanRichText } from './sanitize.js';
import { fingerprint } from './systemInfo.js';

// These layouts have no shared 1.1–1.3 outline. Create ordinary editable
// paragraphs once, only in an empty, explicitly selected new outline. Dates,
// results, quantities and contractual commitments are not template defaults.
const introductions = {
  tdk04: {
    konu: [
      'Bu şartname, teslim edilecek ürün veya hizmet için aranan özellikleri ve bunların nasıl kontrol edileceğini açıklar. Genel özellikler ile belirli kalemlere ait gereksinimler ayrı bölümlerde ele alınır.',
      'This specification describes the required characteristics of the product or service and how to check them. General characteristics and requirements for individual items appear in separate sections.',
    ],
  },
  tdk14b: {
    amac: [
      'Bu planın amacı, sistem gereksinimlerinin hangi testlerle ve hangi koşullarda doğrulanacağını tanımlamaktır.',
      'This plan identifies the tests and conditions needed to verify system requirements.',
    ],
    ozet: [
      'Plan, test kapsamını ve hazırlıkları açıklar. Doğrulama matrisi gereksinimleri ilgili testlerle eşleştirir. Faaliyet tablosu çalışmaların sırasını gösterir.',
      'The plan describes test scope and preparation. The verification matrix relates requirements to tests. The activity table shows the sequence of work.',
    ],
  },
  tdk38: {
    giris: [
      'Bu rapor, seçilen dönemdeki konfigürasyon değişikliklerini ve dönem sonundaki durumu ayrı ayrı ele alır. Kapsam bölümünde raporun dayandığı plan ve dönem bilgileri yer alır.',
      'This report distinguishes configuration changes during the reporting period from the position at its close. The scope section identifies the reporting period and the applicable plan.',
    ],
  },
};

export function addIntroBodies(generated, doc, { cover, plan }) {
  const { purposeKey, language } = cover;
  if (!Object.hasOwn(introductions, purposeKey) || !['tr', 'en'].includes(language)) return;
  const title = (language === 'en' && cover.documentTitle) || doc.title;
  for (const [key, lines] of Object.entries(introductions[purposeKey])) {
    const rows = plan.filter((row) => row.key === key);
    if (rows.length !== 1 || rows[0].body || generated.has(key) || cover.details?.[key]?.trim()) continue;
    const text = [title, lines[language === 'en' ? 1 : 0]].filter(Boolean).join(' — ');
    const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const body = cleanRichText('<p>' + escaped + '</p>');
    generated.set(key, {
      body,
      attributes: { commonSection: { key, purposeKey, language, bodyHash: fingerprint(body) } },
    });
  }
}
