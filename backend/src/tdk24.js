import {
  closing,
  commonBlocks,
  field,
  form,
  heading,
  marker,
  notes,
  overview,
  referenceRows,
  scope,
} from './tdkDesignB.js';

export const fields = [
  field(
    'kimlik',
    'Sistem ve yazılım kimliği, kısaltma ve sürüm',
    'System and software identifiers, abbreviations and version',
  ),
  ...overview,
  field('versiyon', 'Yazılım versiyonu, sürüm numarası ve kapsamı', 'Software version, release number and scope'),
  field(
    'materyaller',
    'Teslim ortamları, belgeler ve saklama koşulları',
    'Delivery media, documents and storage conditions',
  ),
  field(
    'yazilim',
    'Dosyalar, kaynak kodları, sürümler ve derleme araçları',
    'Files, source code, versions and build tools',
  ),
  field('degisiklikler', 'Değişiklikler, nedenleri ve kayıt numaraları', 'Changes, reasons and record identifiers'),
  field('uyarlama', 'Kurulum yerine özgü veriler', 'Site-specific data'),
  field('ilgili', 'Teslimata dahil olmayan ilgili dokümanlar', 'Related documents outside the delivery'),
  field(
    'kurulum',
    'Kurulum adımları, önlemler, doğrulama ve destek',
    'Installation steps, precautions, verification and support',
  ),
  field('hatalar', 'Bilinen hatalar, etkileri ve geçici çözümler', 'Known errors, effects and workarounds'),
  ...notes.filter((f) => f.key !== 'tanimlar'),
];

export const markers = [...fields.map(({ key }) => marker('tdk24', key)), 'tdk24.belgeler'];

export function blocks(ctx, helpers) {
  return {
    ...commonBlocks('tdk24', fields, ctx, helpers),
    // A reference establishes a relationship, not membership in a software release.
    'tdk24.belgeler': form(ctx, helpers.purpose, 'related', () => referenceRows(ctx)),
  };
}

export const purpose = {
  content: 'structured',
  sections: [
    ...scope(
      'Sürümün kapsadığı yazılımı ve hedef kurulum ortamlarını belirtin.',
      'Identify the software and installation environments covered by this release.',
      'Sistemin ve yazılımın tam adını, kodunu, kısaltmasını, versiyonunu ve sürüm numarasını verin.',
      'Give the full name, identifier, abbreviation, version and release number of the system and software.',
    ),
    heading(
      'versiyon',
      1,
      'Versiyon Tanımı',
      'Version Description',
      'Yazılımın sürüm numarasını, teslim kapsamını ve önceki sürümle ilişkisini belirtin.',
      'Identify the software release, the scope of delivery and its relationship to the previous release.',
      { field: 'versiyon' },
    ),
    heading(
      'materyaller',
      2,
      'Sürümü Yapılan Materyallerin Envanteri',
      'Inventory of Materials Released',
      'Her ortam ve belge için kimlik, başlık, tarih ve sürüm verin. Taşıma ve saklama koşullarını ekleyin.',
      'List media and documents by identifier, title, date and version. Include handling and storage instructions.',
      { field: 'materyaller' },
    ),
    heading(
      'yazilim',
      2,
      'Yazılım İçeriği Envanteri',
      'Inventory of Software Contents',
      'Dosyaların adını, yolunu ve sürümünü kaydedin. Kaynak kodu, kütüphane ve derleme araçlarını belirtin.',
      'Record file names, paths and versions. Include source code, libraries and build tools.',
      { field: 'yazilim' },
    ),
    heading(
      'degisiklikler',
      2,
      'Yapılan Değişiklikler',
      'Changes Installed',
      'Önceki sürümden bu yana uygulanan her değişikliği gerekçesi ve değişiklik kaydıyla eşleştirin.',
      'Link each change made since the previous release to its reason and change record.',
      { field: 'degisiklikler' },
    ),
    heading(
      'uyarlama',
      2,
      'Uyarlama / Adaptasyon Verileri',
      'Adaptation Data',
      'Kurulum yerine göre değişen verileri ve her ortam için uygulanacak ayarları belirtin.',
      'Identify site-specific data and the settings to apply at each installation site.',
      { field: 'uyarlama' },
    ),
    heading(
      'ilgili',
      2,
      'İlgili Dokümanlar',
      'Related Documents',
      'İlişkili belgeleri inceleyin. Teslimata girmeyen belgeleri numara, tarih ve sürümle belirtin.',
      'Review the related documents. Identify those excluded from delivery by number, date and version.',
      { field: 'ilgili', auto: 'references', action: 'references' },
    ),
    heading(
      'kurulum',
      2,
      'Yükleme Talimatları',
      'Installation Instructions',
      'Ön koşulları, güvenlik önlemlerini, yükleme sırasını, doğrulama adımlarını ve destek noktasını verin.',
      'Give prerequisites, safety and security precautions, installation order, verification steps and a support contact.',
      { field: 'kurulum' },
    ),
    heading(
      'hatalar',
      2,
      'Olası Problemler ve Bilinen Hatalar',
      'Possible Problems and Known Errors',
      'Hatanın ortaya çıktığı koşulları, etkisini, geçici çözümü ve ilgili sorun kaydını belirtin.',
      'Describe the trigger, impact, workaround and issue record for each problem.',
      { field: 'hatalar' },
    ),
    ...closing.slice(0, 2),
  ],
};
