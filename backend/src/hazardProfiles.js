// ============================================================================
//  hazardProfiles.js — Adim 10 (IP-9.7, 09 SK-5): tehlike / risk modulunun profil
//  verisi. Varsayilan risk matrisi GENEL bir 4 x 5 (siddet x olasilik) tablodur:
//  emniyet kritik sistemlerde yaygin kullanilan kategori adlarina benzer (ornegin
//  MIL-STD-882E / ARP4761 tarzi siniflandirma), ancak HICBIR standardin metni ya da
//  tablosu kopyalanmamistir; hucre -> sinif eslemesi bu urunun kendi ornegidir ve
//  proje verisi olarak tamamen degistirilebilir (sozlesme 17 §2).
//
//  Modul her profilde varsayilan KAPALIDIR (bugunku davranis); `do178c` profili icin
//  ayar ekrani "acilmasi onerilir" bilgisini dondurur (RECOMMENDED_PROFILES).
// ============================================================================

export const RECOMMENDED_PROFILES = Object.freeze(['do178c']);

// DAL / emniyet seviyesi listesi (T2-E, sahip karari): yalniz `do178c` profilinde varsayilan olarak A..E gelir.
// Ad uygulamanin kendi ozetidir (standardin metni degil); alan ZORUNLU DEGILDIR. `label` Turkce, `labelEn` Ingilizce.
const DO178C_SAFETY_LEVELS = [
  { key: 'A', label: 'Felaket', labelEn: 'Catastrophic', rank: 1 },
  { key: 'B', label: 'Tehlikeli', labelEn: 'Hazardous', rank: 2 },
  { key: 'C', label: 'Büyük', labelEn: 'Major', rank: 3 },
  { key: 'D', label: 'Küçük', labelEn: 'Minor', rank: 4 },
  { key: 'E', label: 'Etkisiz', labelEn: 'No Effect', rank: 5 },
];
const SAFETY_LEVELS_OF_PROFILE = Object.freeze({ do178c: DO178C_SAFETY_LEVELS });

const SEVERITIES = [
  { key: 'catastrophic', label: 'Felaket', rank: 1, description: 'Can kaybı ya da sistemin kalıcı kaybı' },
  { key: 'critical', label: 'Kritik', rank: 2, description: 'Ağır yaralanma ya da büyük hasar' },
  { key: 'marginal', label: 'Marjinal', rank: 3, description: 'Hafif yaralanma ya da sınırlı hasar' },
  { key: 'negligible', label: 'İhmal edilebilir', rank: 4, description: 'Önemsiz etki' },
];

const PROBABILITIES = [
  { key: 'frequent', label: 'Sık', rank: 1, description: 'Kullanım ömründe sık sık beklenir' },
  { key: 'probable', label: 'Muhtemel', rank: 2, description: 'Kullanım ömründe birkaç kez beklenir' },
  { key: 'occasional', label: 'Ara sıra', rank: 3, description: 'Kullanım ömründe bazen beklenir' },
  { key: 'remote', label: 'Uzak', rank: 4, description: 'Olası değil ama mümkün' },
  { key: 'improbable', label: 'Olasılık dışı', rank: 5, description: 'Beklenmez' },
];

// acceptability: 'unacceptable' (kabul edilemez — azaltma zorunlu) | 'requires_acceptance'
// (yetkili rolun gerekceli kabulu gerekir) | 'acceptable' (kabul istege bagli).
// acceptanceRoles: kabul edebilecek PROJE rolleri; bos dizi = `manage_hazards` izni olan herkes.
const CLASSES = [
  { key: 'high', label: 'Yüksek', rank: 1, acceptability: 'unacceptable', acceptanceRoles: [] },
  { key: 'serious', label: 'Ciddi', rank: 2, acceptability: 'requires_acceptance', acceptanceRoles: ['pm'] },
  {
    key: 'medium',
    label: 'Orta',
    rank: 3,
    acceptability: 'requires_acceptance',
    acceptanceRoles: ['pm', 'system_engineer'],
  },
  { key: 'low', label: 'Düşük', rank: 4, acceptability: 'acceptable', acceptanceRoles: [] },
];

const GRID = {
  catastrophic: ['high', 'high', 'high', 'serious', 'medium'],
  critical: ['high', 'high', 'serious', 'medium', 'medium'],
  marginal: ['serious', 'serious', 'medium', 'medium', 'low'],
  negligible: ['medium', 'medium', 'low', 'low', 'low'],
};

function defaultCells() {
  const cells = {};
  for (const s of SEVERITIES) PROBABILITIES.forEach((p, i) => (cells[`${s.key}|${p.key}`] = GRID[s.key][i]));
  return cells;
}

/** Varsayilan ayarlar (her cagrida yeni kopya). `profile` verilirse profile ozgu DAL listesi gelir. */
export function defaultHazardSettings(profile = null) {
  return {
    matrix: {
      severities: SEVERITIES.map((x) => ({ ...x })),
      probabilities: PROBABILITIES.map((x) => ({ ...x })),
      classes: CLASSES.map((x) => ({ ...x, acceptanceRoles: [...x.acceptanceRoles] })),
      cells: defaultCells(),
    },
    // DAL / emniyet seviyesi: yalniz do178c profilinde A..E; diger profillerde BOS (alan kullanilmaz).
    safetyLevels: (SAFETY_LEVELS_OF_PROFILE[profile] ?? []).map((x) => ({ ...x })),
    // Emniyet gereksinimi olcutu: madde tipi anahtarlari ve/veya dogru-degerli oznitelik.
    safetyRequirementTypes: [],
    safetyRequirementAttribute: null,
    // Kalinti risk kabulu: e-imza zorunlu mu, dort goz (proje politikasindan bagimsiz ek kural).
    acceptance: { requireSignature: false, fourEyes: false },
  };
}
