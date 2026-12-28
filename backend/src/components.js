// ============================================================================
//  components.js — ELLE tanimlanan BILESENLER (Issue #138).
//
//  NEDEN BU DOSYA VAR?
//    Issue #129'da bilesen listesi TURETILMISTI: PBS agacinda alt kirilimi
//    olan her gereksinim dugumu bir bilesen sayiliyordu. Yani bilesenin var
//    olabilmesi icin once GEREKSINIM girilmis olmasi gerekiyordu — gercek
//    calisma sirasinin tersi. Ekip once urunun bilesenlerini tanimlar
//    (Su Pompasi Unitesi, MODA, MODB...), gereksinimler bunun USTUNE kurulur.
//
//  BURADAKI MODEL
//    Bilesen KENDI BASINA bir kayittir (Component tablosu):
//      * gereksinim olmadan tek basina var olabilir,
//      * kullanicinin verdigi SIRAYI korur (sortIndex),
//      * kendi altina alt bilesen alabilir (elle urun kirilimi),
//      * kendi Parca No'sunu tasir (#135) — otomatik atama yalnizca ONERI.
//    Gereksinim -> bilesen bagi Requirement.componentId ile kurulur ve
//    ZORUNLU DEGILDIR (iki yon de bagimsiz var olabilir).
//
//  MEVCUT PROJELER BOZULMAZ
//    Bu tablo PBS turetmesinin YERINE GECMEZ; frontend her iki kaynagi da
//    sunar. `importFromPbs` tek seferlik bir ICE AKTARMADIR: bugunku turetilmis
//    agaci bire bir Component satirlarina cevirir (ad, Parca No, kirilim ve
//    gereksinim baglari korunarak), boylece kullanici elle duzenlemeye devam
//    edebilir. Idempotenttir: ayni PBS dugumu iki kez ice aktarilmaz.
//
//  SAFLIK: prisma disaridan verilir (transaction icinden de cagirilabilir).
// ============================================================================
import { assertClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { MAX_COMPONENT_DEPTH } from './constants.js';
import {
  assertValidBlock,
  blockOf,
  inheritedChildBlock,
  configOf,
  partNoConflict,
  acceptedFormatsText,
  isAcceptedPartNo,
  nextPartNoInBlock,
  nextRootBlock,
  registerPartNo,
  usedPartNos,
  withProjectLock,
} from './partNo.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { scopeReason } from './reason.js';

const bad = (msg, status, code) => Object.assign(new Error(msg), { status, code });

const NAME_MAX = 200;
const DESCRIPTION_MAX = 2000;

/** Kardesler arasi siralama: kullanicinin verdigi sira (esitlikte olusum ani). */
const BY_ORDER = [{ sortIndex: 'asc' }, { createdAt: 'asc' }];

async function loadProject(prisma, projectId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, partNoFormat: true, partNoBlockStep: true },
  });
  if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  return project;
}

// REQ-18: NUL bayti PostgreSQL metin/JSONB'ye yazilamaz (500 olurdu); ad reddedilir, aciklamadan atilir.
const NUL = '\u0000';

function cleanName(value) {
  if (String(value ?? '').includes(NUL))
    throw bad('Bileşen adı geçersiz karakter (NUL) içeriyor.', 400, 'COMPONENT_NAME_INVALID');
  const name = String(value ?? '').trim();
  if (!name) throw bad('Bileşen adı zorunludur.', 400, 'COMPONENT_NAME_REQUIRED');
  if (name.length > NAME_MAX)
    throw bad(`Bileşen adı en fazla ${NAME_MAX} karakter olabilir.`, 400, 'COMPONENT_NAME_TOO_LONG');
  return name;
}

function cleanDescription(value) {
  return String(value ?? '')
    .replaceAll(NUL, '')
    .trim()
    .slice(0, DESCRIPTION_MAX);
}

/** Proje kapsaminda bileseni getirir (IDOR: baska projenin kaydi 404). */
async function loadComponent(prisma, projectId, id) {
  const row = await prisma.component.findUnique({ where: { id: String(id || '') } });
  if (!row || row.projectId !== projectId) throw bad('Bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
  return row;
}

/**
 * Bileseni + tum alt kirilimini (kendisi dahil) dondurur.
 * Bozuk/dongusel parentId zincirine karsi `seen` korumasi vardir.
 */
export function subtreeOf(rows, rootId) {
  const byParent = new Map();
  for (const row of rows) {
    const key = row.parentId ?? null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(row);
  }
  const out = [];
  const seen = new Set();
  const walk = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    const row = rows.find((r) => r.id === id);
    if (row) out.push(row);
    for (const child of byParent.get(id) || []) walk(child.id);
  };
  walk(rootId);
  return out;
}

/** Bir bilesenin derinligi (kok = 0); dongude MAX_COMPONENT_DEPTH'te durur. */
function depthOf(byId, id) {
  let depth = 0;
  let cursor = byId.get(id);
  const seen = new Set();
  while (cursor?.parentId && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    cursor = byId.get(cursor.parentId);
    depth += 1;
    if (depth > MAX_COMPONENT_DEPTH) break;
  }
  return depth;
}

// --- Listeleme --------------------------------------------------------------

/**
 * Projenin TUM bilesenleri, kullanicinin verdigi sirada + bagli gereksinim
 * sayisiyla. Liste duzdur (parentId tasinir); agaci istemci kurar — ayni
 * veri hem liste hem harita gorunumunu besler.
 */
export async function listComponents(prisma, projectId) {
  const rows = await prisma.component.findMany({
    where: { projectId },
    orderBy: BY_ORDER,
    // _count alt sorgulari da istegin gizlilik suzgecinden gecer (db.js nestedPolicy):
    // documentCount yalniz okuyanin GOREBILDIGI belgelere giden baglari sayar.
    include: { _count: { select: { requirements: true, children: true, documentLinks: true } } },
  });
  return rows.map(({ _count, ...row }) => ({
    ...row,
    requirementCount: _count.requirements,
    childCount: _count.children,
    documentCount: _count.documentLinks,
  }));
}

// --- Parca No (oneri) -------------------------------------------------------

/**
 * Bilesen icin bir sonraki BOS Parca No'yu onerir. Bu bir ONERIDIR: kullanici
 * numarayi bos birakabilir ya da elle baska bir numara verebilir (Issue #138).
 * Numara uzayi gereksinimlerle ORTAKTIR (bkz. partNo.js usedPartNos) — ayni
 * numara iki farkli kayitta duramaz.
 */
export async function suggestPartNo(prisma, projectId, parentId = null) {
  const project = await loadProject(prisma, projectId);
  const cfg = configOf(project);
  const [used, parent, roots] = await Promise.all([
    usedPartNos(prisma, projectId),
    parentId ? prisma.component.findUnique({ where: { id: String(parentId) } }) : Promise.resolve(null),
    prisma.component.findMany({
      where: { projectId, parentId: null },
      select: { partNo: true, partNoBlock: true },
    }),
  ]);
  if (parentId && (!parent || parent.projectId !== projectId))
    throw bad('Üst bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
  let block = await inheritedChildBlock(parent, cfg.format, (id) =>
    prisma.component.findFirst({
      where: { id, projectId },
      select: { parentId: true, partNo: true, partNoBlock: true },
    }),
  );
  if (!block) {
    const existing = roots.map((r) => String(r.partNoBlock || '').trim() || blockOf(r.partNo, cfg.format));
    block = nextRootBlock(existing, cfg);
  }
  return { partNo: nextPartNoInBlock(block, used, cfg.format), format: cfg.format, block };
}

/**
 * Elle verilen Parca No'yu dogrular. Bos deger GECERLIDIR (numarasiz bilesen
 * da bir bilesendir); doluysa bicime uymali ve projede BENZERSIZ olmalidir.
 * `selfId` verilirse kaydin kendi numarasi cakisma sayilmaz.
 */
async function validatePartNo(prisma, projectId, value, selfId = null) {
  const partNo = String(value ?? '').trim();
  if (!partNo) return null;
  const project = await loadProject(prisma, projectId);
  const { format } = configOf(project);
  if (!isAcceptedPartNo(partNo, format)) {
    throw bad(`Parça numarası beklenen biçime uymuyor (${acceptedFormatsText(format)}).`, 400, 'INVALID_PART_NO');
  }
  const [clashComponent, clashRequirement] = await Promise.all([
    prisma.component.findFirst({ where: { projectId, partNo }, select: { id: true, name: true } }),
    prisma.requirement.findFirst({ where: { projectId, partNo }, select: { id: true, text_id: true } }),
  ]);
  if (clashComponent && clashComponent.id !== selfId) {
    throw bad(`Parça numarası zaten kullanımda: ${partNo} ("${clashComponent.name}").`, 409, 'DUPLICATE_PART_NO');
  }
  if (clashRequirement) {
    throw bad(`Parça numarası zaten kullanımda: ${partNo} (${clashRequirement.text_id}).`, 409, 'DUPLICATE_PART_NO');
  }
  // Gizlilik yüzünden görülmeyen ya da çöpte duran kayıt. Silinmiş parçanın numarası serbesttir.
  const conflict = await partNoConflict(prisma, projectId, partNo);
  if (conflict) throw conflict;
  return partNo;
}

// --- Olusturma / guncelleme / silme ----------------------------------------

/** Kardeslerin sonuna eklenecek sira degeri. */
async function nextSortIndex(prisma, projectId, parentId) {
  const last = await prisma.component.findFirst({
    where: { projectId, parentId: parentId ?? null },
    orderBy: { sortIndex: 'desc' },
    select: { sortIndex: true },
  });
  return (last?.sortIndex ?? -1) + 1;
}

/**
 * Yeni bilesen. GEREKSINIM GEREKTIRMEZ — bos bir projede ilk kayit bu olabilir.
 * Parca No verilmezse: `autoPartNo` true ise onerilen numara yazilir, degilse
 * numarasiz kalir (kullanici sonra verebilir).
 */
export async function createComponent(prisma, projectId, input = {}) {
  return withProjectLock(prisma, projectId, (tx) => createComponentTx(tx, projectId, input));
}

async function createComponentTx(prisma, projectId, input) {
  const name = cleanName(input.name);
  const parentId = input.parentId ? String(input.parentId) : null;
  let clearanceLevel = input.clearanceLevel == null ? 1 : Number(input.clearanceLevel);
  if (!isValidClearanceLevel(clearanceLevel))
    throw bad('Gizlilik seviyesi 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
  if (parentId) {
    const parent = await loadComponent(prisma, projectId, parentId);
    clearanceLevel = Math.max(clearanceLevel, parent.clearanceLevel);
    const rows = await prisma.component.findMany({ where: { projectId }, select: { id: true, parentId: true } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    if (depthOf(byId, parent.id) + 1 >= MAX_COMPONENT_DEPTH) {
      throw bad(`Bileşen kırılımı en fazla ${MAX_COMPONENT_DEPTH} seviye olabilir.`, 400, 'MAX_DEPTH');
    }
  }
  const project = await loadProject(prisma, projectId);
  const partNoBlock = assertValidBlock(input.partNoBlock, configOf(project).format);
  let partNo = await validatePartNo(prisma, projectId, input.partNo);
  if (!partNo && input.autoPartNo) {
    try {
      partNo = (await suggestPartNo(prisma, projectId, parentId)).partNo;
    } catch {
      partNo = null; // numara uretilemedi: bilesen yine de olusur (oneri, zorunluluk degil)
    }
  }
  assertClearance(clearanceLevel);
  // Numara kalici kayda (kara liste) YAZILIR; proje kilidi altinda oldugumuz icin
  // onerilen numara baska istege gitmis olamaz.
  if (partNo) await registerPartNo(prisma, projectId, partNo);
  return prisma.component.create({
    data: {
      projectId,
      clearanceLevel,
      parentId,
      name,
      description: cleanDescription(input.description),
      partNo,
      partNoBlock,
      sortIndex: await nextSortIndex(prisma, projectId, parentId),
    },
  });
}

/**
 * Ad / aciklama / Parca No / blok / ust bilesen guncellemesi.
 * Ust degisiminde DONGU ve derinlik kontrolu yapilir: bir bilesen kendi alt
 * kiriliminin altina tasinamaz.
 */
export async function updateComponent(prisma, projectId, id, input = {}) {
  return withProjectLock(prisma, projectId, (tx) => updateComponentTx(tx, projectId, id, input));
}

async function updateComponentTx(prisma, projectId, id, input) {
  const before = await loadComponent(prisma, projectId, id);
  const data = {};
  if (input.name !== undefined) data.name = cleanName(input.name);
  if (input.description !== undefined) data.description = cleanDescription(input.description);
  if (input.partNo !== undefined) {
    const next = String(input.partNo ?? '').trim();
    // Degismeyen numara yeniden dogrulanmaz/kaydedilmez (kendi numarasi kara listede).
    if (next !== (before.partNo || '')) {
      data.partNo = await validatePartNo(prisma, projectId, input.partNo, before.id);
      if (data.partNo) await registerPartNo(prisma, projectId, data.partNo);
    }
  }
  if (input.partNoBlock !== undefined) {
    const project = await loadProject(prisma, projectId);
    data.partNoBlock = assertValidBlock(input.partNoBlock, configOf(project).format);
  }
  if (input.parentId !== undefined) {
    const parentId = input.parentId ? String(input.parentId) : null;
    if (parentId === before.id) throw bad('Bileşen kendi altına taşınamaz.', 400, 'HIERARCHY_CYCLE');
    if (parentId) {
      await loadComponent(prisma, projectId, parentId);
      const rows = await prisma.component.findMany({ where: { projectId }, select: { id: true, parentId: true } });
      if (subtreeOf(rows, before.id).some((r) => r.id === parentId)) {
        throw bad('Bileşen kendi alt kırılımının altına taşınamaz.', 400, 'HIERARCHY_CYCLE');
      }
      const byId = new Map(rows.map((r) => [r.id, r]));
      if (depthOf(byId, parentId) + 1 + heightOf(rows, before.id) >= MAX_COMPONENT_DEPTH) {
        throw bad(`Bileşen kırılımı en fazla ${MAX_COMPONENT_DEPTH} seviye olabilir.`, 400, 'MAX_DEPTH');
      }
    }
    if (parentId !== before.parentId) {
      data.parentId = parentId;
      data.sortIndex = await nextSortIndex(prisma, projectId, parentId);
    }
  }
  if (Object.keys(data).length === 0) return before;
  return prisma.component.update({ where: { id: before.id }, data });
}

/**
 * Silmeden ONCE etkiyi ozetler: alt bilesenler + bagli gereksinimler.
 * UI bunu uyari olarak gosterir; `force` verilmeden silme reddedilir.
 */
export async function deleteImpact(prisma, projectId, id) {
  const target = await loadComponent(prisma, projectId, id);
  const rows = await prisma.component.findMany({
    where: { projectId },
    select: { id: true, parentId: true, name: true },
  });
  const subtree = subtreeOf(rows, target.id);
  const ids = subtree.map((r) => r.id);
  const requirementCount = await prisma.requirement.count({ where: { projectId, componentId: { in: ids } } });
  // Silinecek belge baglari (belgeler SILINMEZ; yalniz bag kalkar). Gizlilik suzgecli sayim.
  const documentCount = await prisma.componentDocument.count({ where: { projectId, componentId: { in: ids } } });
  return {
    component: { id: target.id, name: target.name },
    childCount: subtree.length - 1,
    requirementCount,
    documentCount,
    // Urun agaci sayfasinin bekledigi kisa adlar (eski anahtarlar korunur).
    children: subtree.length - 1,
    requirements: requirementCount,
    documents: documentCount,
    ids,
  };
}

/**
 * Bileseni siler. Alt kirilimi ya da bagli gereksinimi varsa `force`
 * ISTENIR — kullanici uyariyi gormeden veri kaybi olmaz.
 * Bagli gereksinimler SILINMEZ: yalnizca baglari bosa duser (SetNull).
 */
export async function deleteComponent(prisma, projectId, id, { force = false } = {}) {
  return withProjectLock(prisma, projectId, (tx) => deleteComponentTx(tx, projectId, id, force));
}

async function deleteComponentTx(prisma, projectId, id, force) {
  const impact = await deleteImpact(prisma, projectId, id);
  // Deleting a whole branch must not silently remove its interface definitions.
  const { interfacesInstalled } = await import('./interfacesAccess.js');
  if (await interfacesInstalled(prisma)) {
    const interfaces = await prisma.$queryRaw`
      SELECT 1 FROM "ProjectInterface" WHERE "projectId" = ${projectId}
        AND ("sourceId" = ANY(${impact.ids}::text[]) OR "targetId" = ANY(${impact.ids}::text[])) LIMIT 1`;
    if (interfaces.length)
      throw bad(
        'Bu dalda arayüze bağlı bileşen var. Önce Arayüz Yönetimi’nde bağlantıyı güncelleyin.',
        409,
        'COMPONENT_HAS_INTERFACE',
      );
  }
  if (force !== true && (impact.childCount > 0 || impact.requirementCount > 0 || impact.documentCount > 0)) {
    throw Object.assign(
      new Error(
        `Bu bileşenin ${impact.childCount} alt bileşeni, ${impact.requirementCount} bağlı gereksinimi ve ` +
          `${impact.documentCount} bağlı belgesi var. Silmek için onay gerekir.`,
      ),
      { status: 409, code: 'COMPONENT_HAS_DEPENDENTS', impact },
    );
  }
  // Birincil kalemi silinen belgeler sonra kalan baglarindan birine gecer.
  const affected = await documentsTouching(prisma, impact.ids);
  // Alt kirilim FK cascade ile silinir; gereksinim baglari SetNull ile
  // kendiliginden bosa duser (gereksinimin kendisine dokunulmaz). Belge baglari
  // (ComponentDocument) cascade ile gider; belgeler kalir.
  await prisma.component.delete({ where: { id: impact.component.id } });
  await syncPrimaryComponents(prisma, affected);
  return impact;
}

// --- Urun agaci: tasima (ust + sira tek islemde) ----------------------------

/** Alt agacin yuksekligi (yaprak = 0). */
function heightOf(rows, rootId) {
  const byParent = new Map();
  for (const r of rows) {
    const key = r.parentId ?? null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(r.id);
  }
  const seen = new Set();
  const walk = (id) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    let h = 0;
    for (const child of byParent.get(id) || []) h = Math.max(h, walk(child) + 1);
    return h;
  };
  return walk(rootId);
}

/**
 * Kalemi `parentId` altina, YENI ustun cocuklari arasinda `index` konumuna tasir.
 * `index`, tasinan kalem eski yerinden CIKARILDIKTAN SONRAKI listede konumdur ve
 * [0, n] araligina kisilir. Etkilenen kardes listelerinin sortIndex'i 0..n-1 olarak
 * yeniden numaralanir. Dongu -> 409 COMPONENT_CYCLE; derinlik -> 409 COMPONENT_DEPTH.
 * Gizlilik kalitimi PATCH ile aynidir (parentId degisimi DB tetikleyicisiyle ustun
 * etiketini alt agaca yayar).
 * @returns {Promise<{changed:boolean, before:object, after:object|null, index:number, fromParent:object|null, toParent:object|null}>}
 */
export async function moveComponent(prisma, projectId, id, input = {}, { after } = {}) {
  if (!input || typeof input !== 'object' || !('parentId' in input))
    throw bad('Hedef üst kalem (parentId) belirtilmelidir; köke taşımak için null verin.', 400, 'INVALID_MOVE');
  if (input.parentId !== null && typeof input.parentId !== 'string')
    throw bad('parentId metin ya da null olmalıdır.', 400, 'INVALID_MOVE');
  const rawIndex = Number(input.index);
  if (input.index === null || input.index === undefined || input.index === '' || !Number.isFinite(rawIndex))
    throw bad('Sıra (index) bir sayı olmalıdır.', 400, 'INVALID_MOVE');
  return withProjectLock(prisma, projectId, async (tx) => {
    const result = await moveComponentTx(tx, projectId, id, input.parentId || null, rawIndex);
    if (after) await after(tx, result);
    return result;
  });
}

async function moveComponentTx(prisma, projectId, id, parentId, rawIndex) {
  const before = await loadComponent(prisma, projectId, id);
  const toParent = parentId ? await loadComponent(prisma, projectId, parentId) : null;
  const rows = await prisma.component.findMany({ where: { projectId }, select: { id: true, parentId: true } });
  if (parentId && (parentId === before.id || subtreeOf(rows, before.id).some((r) => r.id === parentId)))
    throw bad('Kalem kendi altına ya da alt kırılımının altına taşınamaz.', 409, 'COMPONENT_CYCLE');
  if (parentId) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const newDepth = depthOf(byId, parentId) + 1;
    if (newDepth + heightOf(rows, before.id) >= MAX_COMPONENT_DEPTH)
      throw bad(`Ürün ağacı en fazla ${MAX_COMPONENT_DEPTH} seviye olabilir.`, 409, 'COMPONENT_DEPTH');
  }
  const oldParentId = before.parentId ?? null;
  const sameParent = oldParentId === parentId;
  const siblings = await prisma.component.findMany({
    where: { projectId, parentId },
    orderBy: BY_ORDER,
    select: { id: true, sortIndex: true },
  });
  const others = siblings.filter((s) => s.id !== before.id);
  const index = Math.min(Math.max(Math.trunc(rawIndex), 0), others.length);
  const fromParent = oldParentId
    ? await prisma.component.findFirst({ where: { id: oldParentId, projectId }, select: { id: true, name: true } })
    : null;
  if (sameParent && siblings.findIndex((s) => s.id === before.id) === index)
    return { changed: false, before, after: before, index, fromParent, toParent };

  if (!sameParent) await prisma.component.update({ where: { id: before.id }, data: { parentId } });
  const order = [...others];
  order.splice(index, 0, { id: before.id, sortIndex: null });
  for (let i = 0; i < order.length; i += 1) {
    if (order[i].sortIndex !== i) await prisma.component.update({ where: { id: order[i].id }, data: { sortIndex: i } });
  }
  if (!sameParent) {
    const old = await prisma.component.findMany({
      where: { projectId, parentId: oldParentId },
      orderBy: BY_ORDER,
      select: { id: true, sortIndex: true },
    });
    for (let i = 0; i < old.length; i += 1) {
      if (old[i].sortIndex !== i) await prisma.component.update({ where: { id: old[i].id }, data: { sortIndex: i } });
    }
  }
  const after = await prisma.component.findUnique({ where: { id: before.id } });
  return { changed: true, before, after, index, fromParent, toParent };
}

// --- Urun agaci: kalem <-> belge baglari --------------------------------------

export const DEFAULT_COMPONENT_LEVELS = Object.freeze(['Ürün', 'Alt sistem', 'Birim', 'Parça']);
const LEVELS_MAX = 10;
const LEVEL_NAME_MAX = 30;
const LINK_BATCH_MAX = 200;

/** Verilen kalem(ler)e bagli ya da birincil kalemi bunlar olan belge kimlikleri (gizlilikten bagimsiz). */
async function documentsTouching(prisma, componentIds) {
  if (!componentIds.length) return [];
  const rows = await prisma.$queryRaw`
    SELECT "documentId" AS id FROM "ComponentDocument" WHERE "componentId" = ANY(${componentIds}::text[])
    UNION SELECT id FROM "Document" WHERE "componentId" = ANY(${componentIds}::text[])`;
  return rows.map((r) => r.id);
}

/**
 * Birincil kalem (Document.componentId) esitlemesi: birincili bos olan ya da artik bagli
 * olmayan belgede birincil, kalan EN ESKI baga (yoksa null) gecer. Ham SQL: secim okuyanin
 * gizlilik seviyesinden bagimsizdir (gorunmeyen bag da gecerli bir birincildir) ve
 * belgenin updatedAt'i degismez (icerik degisikligi degildir).
 */
export async function syncPrimaryComponents(prisma, documentIds) {
  const ids = [...new Set((documentIds || []).filter(Boolean).map(String))];
  if (!ids.length) return;
  await prisma.$executeRaw`
    UPDATE "Document" d SET "componentId" = (
      SELECT cd."componentId" FROM "ComponentDocument" cd WHERE cd."documentId" = d.id
       ORDER BY cd."createdAt" ASC, cd.id ASC LIMIT 1)
     WHERE d.id = ANY(${ids}::text[])
       AND (d."componentId" IS NULL OR NOT EXISTS (
         SELECT 1 FROM "ComponentDocument" x WHERE x."documentId" = d.id AND x."componentId" = d."componentId"))`;
}

/**
 * Belge olusturma / PATCH yolunda componentId verildiginde bag satirinin var oldugunu
 * garanti eder (birincil kalem her zaman bir bagdir). Idempotent.
 */
export async function ensureComponentLink(prisma, projectId, documentId, componentId, actor = null) {
  if (!componentId || !documentId) return;
  await prisma.$executeRaw`
    INSERT INTO "ComponentDocument" ("id", "projectId", "componentId", "documentId", "createdAt", "createdBy")
    VALUES (gen_random_uuid()::text, ${projectId}, ${componentId}, ${documentId}, CURRENT_TIMESTAMP, ${actor})
    ON CONFLICT ("componentId", "documentId") DO NOTHING`;
}

/** Projedeki gorunur (iki ucu da okunabilir) baglar. */
export async function listComponentDocumentPairs(prisma, projectId) {
  return prisma.componentDocument.findMany({
    where: { projectId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { componentId: true, documentId: true },
  });
}

/** Bir kaleme bagli, okuyanin gorebildigi belgeler (koda gore). */
export async function listDocumentsOfComponent(prisma, projectId, id) {
  const component = await loadComponent(prisma, projectId, id);
  const links = await prisma.componentDocument.findMany({
    where: { projectId, componentId: component.id },
    select: { documentId: true },
  });
  if (!links.length) return [];
  const docs = await prisma.document.findMany({
    where: { projectId, id: { in: links.map((l) => l.documentId) } },
    select: { id: true, code: true, title: true, status: true, typeKey: true, versionLabel: true },
    orderBy: [{ code: 'asc' }, { id: 'asc' }],
  });
  const types = new Map(
    (
      await prisma.documentType.findMany({
        where: { projectId, key: { in: [...new Set(docs.map((d) => d.typeKey))] } },
        select: { key: true, shortCode: true },
      })
    ).map((t) => [t.key, t.shortCode]),
  );
  return docs.map((d) => ({
    id: d.id,
    code: d.code,
    title: d.title,
    status: d.status,
    typeCode: types.get(d.typeKey) || null,
    versionLabel: d.versionLabel,
  }));
}

/**
 * Belgeleri kaleme baglar (idempotent). Tum belgeler projeye ait ve okunabilir olmali.
 * Birincil kalemi olmayan belgede bu kalem birincil olur.
 * @returns {Promise<{linked:number, component:object, documents:{id:string, code:string}[]}>}
 *   linked = YENI kurulan bag sayisi (zaten bagli olanlar sayilmaz).
 */
export async function linkDocuments(
  prisma,
  projectId,
  id,
  documentIds,
  { actor = null, after, mayChangePrimary = null } = {},
) {
  if (!Array.isArray(documentIds) || documentIds.length === 0 || documentIds.length > LINK_BATCH_MAX)
    throw bad(
      `documentIds 1 ile ${LINK_BATCH_MAX} arasında belge kimliği içermelidir.`,
      400,
      'INVALID_DOCUMENT_SELECTION',
    );
  if (documentIds.some((d) => typeof d !== 'string' || !d.trim()))
    throw bad('documentIds yalnızca belge kimlikleri içermelidir.', 400, 'INVALID_DOCUMENT_SELECTION');
  const ids = [...new Set(documentIds.map((d) => d.trim()))];
  return withProjectLock(prisma, projectId, async (tx) => {
    const component = await loadComponent(tx, projectId, id);
    const docs = await tx.document.findMany({
      where: { projectId, id: { in: ids } },
      select: {
        id: true,
        code: true,
        clearanceLevel: true,
        status: true,
        approvalCompletedAt: true,
        ownerId: true,
        typeKey: true,
        workflowState: true,
      },
    });
    if (docs.length !== ids.length)
      throw bad('Seçilen belgelerden bazıları bu projede bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
    const existing = new Set(
      (
        await tx.$queryRaw`SELECT "documentId" FROM "ComponentDocument"
          WHERE "componentId" = ${component.id} AND "documentId" = ANY(${ids}::text[])`
      ).map((r) => r.documentId),
    );
    const fresh = docs.filter((d) => !existing.has(d.id));
    // Kalem bağı dokümanın gözden geçirilen bilgisidir. Dal ekleme ve sıralama gerekçe istemez.
    await assertReviewReasonTx(
      tx,
      fresh.map((d) => d.id),
    );
    if (fresh.length)
      await tx.componentDocument.createMany({
        data: fresh.map((d) => ({ projectId, componentId: component.id, documentId: d.id, createdBy: actor })),
        skipDuplicates: true,
      });
    // Tur 3 (11): bag her zaman kurulur; birincil kalem yalniz onayi tamamlanmamis ve baglayanin
    // componentId'sini PATCH edebilecegi belgede esitlenir.
    const primaryIds = [];
    for (const d of fresh) {
      if (d.status === 'approved' || d.approvalCompletedAt) continue;
      if (mayChangePrimary && !(await mayChangePrimary(d))) continue;
      primaryIds.push(d.id);
    }
    await syncPrimaryComponents(tx, primaryIds);
    const result = { linked: fresh.length, component, documents: fresh };
    if (after) await after(tx, result);
    return result;
  });
}

/** Bagi kaldirir; birincil kalem buysa kalan baglardan birine (yoksa null) gecer. */
export async function unlinkDocument(prisma, projectId, id, documentId, { after } = {}) {
  return withProjectLock(prisma, projectId, async (tx) => {
    const component = await loadComponent(tx, projectId, id);
    const link = await tx.componentDocument.findFirst({
      where: { projectId, componentId: component.id, documentId: String(documentId || '') },
      include: { document: { select: { id: true, code: true, clearanceLevel: true } } },
    });
    if (!link) throw bad('Bu kalemde böyle bir belge bağlantısı yok.', 404, 'COMPONENT_DOCUMENT_NOT_FOUND');
    await assertReviewReasonTx(tx, link.documentId);
    await tx.componentDocument.delete({ where: { id: link.id } });
    await syncPrimaryComponents(tx, [link.documentId]);
    const result = { component, document: link.document };
    if (after) await after(tx, result);
    return result;
  });
}

// --- Urun agaci: seviye adlari -------------------------------------------------

export async function getComponentLevels(prisma, projectId) {
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { componentLevels: true } });
  if (!p) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  const stored = Array.isArray(p.componentLevels) ? p.componentLevels : [];
  // Tur 3 (e): isDefault = proje kendi adlarini kaydetmedi (varsayilan liste).
  return { levels: stored.length ? stored : [...DEFAULT_COMPONENT_LEVELS], isDefault: !stored.length };
}

export function cleanComponentLevels(levels) {
  if (!Array.isArray(levels) || levels.length < 1 || levels.length > LEVELS_MAX)
    throw bad(`Seviye listesi 1 ile ${LEVELS_MAX} arasında ad içermelidir.`, 400, 'INVALID_COMPONENT_LEVELS');
  const out = [];
  const seen = new Set();
  for (const raw of levels) {
    if (typeof raw !== 'string' || raw.includes(NUL))
      throw bad('Seviye adları metin olmalıdır.', 400, 'INVALID_COMPONENT_LEVELS');
    const name = raw.trim();
    if (!name || name.length > LEVEL_NAME_MAX)
      throw bad(`Seviye adı 1 ile ${LEVEL_NAME_MAX} karakter arasında olmalıdır.`, 400, 'INVALID_COMPONENT_LEVELS');
    const key = name.toLocaleLowerCase('tr');
    if (seen.has(key)) throw bad(`Seviye adı tekrar ediyor: "${name}".`, 400, 'DUPLICATE_COMPONENT_LEVELS');
    seen.add(key);
    out.push(name);
  }
  return out;
}

export async function setComponentLevels(prisma, projectId, levels, { after } = {}) {
  const next = cleanComponentLevels(levels);
  return withProjectLock(prisma, projectId, async (tx) => {
    const before = await getComponentLevels(tx, projectId);
    await tx.project.update({ where: { id: projectId }, data: { componentLevels: next } });
    const result = { levels: next, before: before.levels };
    if (after) await after(tx, result);
    return result;
  });
}

/**
 * Kardesler arasinda YENIDEN SIRALAMA. `orderedIds` kullanicinin gordugu
 * sirayi tasir; listede olmayan kardesler sona eklenir (sira kaybolmaz).
 */
export async function reorderComponents(prisma, projectId, parentId, orderedIds) {
  return withProjectLock(prisma, projectId, async (tx) => {
    const ids = [...new Set(Array.isArray(orderedIds) ? orderedIds.map(String) : [])];
    const siblings = await tx.component.findMany({
      where: { projectId, parentId: parentId ? String(parentId) : null },
      orderBy: BY_ORDER,
      select: { id: true },
    });
    const known = new Set(siblings.map((s) => s.id));
    for (const id of ids) {
      if (!known.has(id))
        throw bad('Sıralama listesinde bu kırılıma ait olmayan bir bileşen var.', 400, 'INVALID_COMPONENT_ORDER');
    }
    const listed = new Set(ids);
    const finalOrder = [...ids, ...siblings.map((s) => s.id).filter((id) => !listed.has(id))];
    for (let i = 0; i < finalOrder.length; i += 1) {
      await tx.component.update({ where: { id: finalOrder[i] }, data: { sortIndex: i } });
    }
    return { ordered: finalOrder.length };
  });
}

// --- Gereksinim <-> bilesen bagi -------------------------------------------

/**
 * Gereksinimleri bir bilesene baglar (componentId = id) ya da bagi kaldirir
 * (componentId = null). Bilesen bagi PUT /requirements/:id ile ayni korumalara
 * tabidir: bagi DEGISECEK oge onayli/kilitliyse (APPROVAL_LOCKED), baskasinin
 * duzenleme kilidindeyse (ITEM_LOCKED) ya da degisiklik talebi kapisina
 * takiliyorsa (CHANGE_REQUEST_REQUIRED) toplu duzenlemedeki gibi ATLANIR ve
 * `skipped` listesinde nedeniyle raporlanir. `opts.guard(tx, row)` cagiranin
 * (istek baglamli) ek denetimidir; `opts.actor` verilirse degisen her oge icin
 * denetim satiri yazilir.
 */
export async function setRequirementComponent(prisma, projectId, requirementIds, componentId, opts = {}) {
  return withProjectLock(prisma, projectId, (tx) =>
    setRequirementComponentTx(tx, projectId, requirementIds, componentId, opts),
  );
}

async function setRequirementComponentTx(prisma, projectId, requirementIds, componentId, { guard, actor } = {}) {
  const ids = [...new Set((Array.isArray(requirementIds) ? requirementIds : []).map(String))].filter(Boolean);
  if (ids.length === 0) throw bad('En az bir gereksinim seçin.', 400, 'REQUIREMENT_SELECTION_REQUIRED');
  if (componentId) await loadComponent(prisma, projectId, componentId);
  const found = await prisma.requirement.findMany({
    where: { projectId, id: { in: ids } },
    select: { id: true, text_id: true, componentId: true, locked: true },
  });
  if (found.length !== ids.length)
    throw bad('Seçilen gereksinimlerden bazıları bu projede bulunamadı.', 404, 'NOT_FOUND');
  const next = componentId ? String(componentId) : null;
  const skipped = [];
  const changed = [];
  for (const r of found) {
    if ((r.componentId ?? null) === next) continue; // degismiyor: dokunulmaz
    try {
      if (r.locked)
        throw bad(
          'Bu gereksinim onaylandı ve kilitli. Düzenlemek için önce PM kilidi açmalıdır.',
          403,
          'APPROVAL_LOCKED',
        );
      if (guard) await guard(prisma, r);
      changed.push(r);
    } catch (e) {
      if (!e?.status || e.status >= 500) throw e;
      skipped.push({
        id: r.id,
        textId: r.text_id,
        code: typeof e.code === 'string' ? e.code : 'INVALID_VALUE',
        message: e.message,
        ...(e.holder ? { holder: e.holder } : {}),
      });
    }
  }
  await assertItemReviewReasonTx(
    prisma,
    changed.map((r) => r.id),
  );
  if (changed.length)
    await prisma.requirement.updateMany({
      where: { projectId, id: { in: changed.map((r) => r.id) } },
      data: { componentId: next },
    });
  // Tur 2 (R3): count = bagi GERCEKTEN degisen oge sayisi (zaten o bilesende olan sayilmaz);
  // atlananlar `skipped` listesinde nedeniyle.
  const count = changed.length;
  if (actor && changed.length)
    await prisma.auditLog.createMany({
      data: changed.map((r) => ({
        projectId,
        action: 'UPDATE',
        entityType: 'requirement',
        entityId: r.id,
        textId: r.text_id,
        actor,
        field: 'componentId',
        oldValue: r.componentId ?? null,
        newValue: next,
        message: next
          ? `Gereksinim bileşene bağlandı: "${r.text_id}".`
          : `Gereksinimin bileşen bağlantısı kaldırıldı: "${r.text_id}".`,
        reason: scopeReason(),
      })),
    });
  return { count, skipped };
}

// --- Tek seferlik ICE AKTARMA (PBS -> Component) ---------------------------

/**
 * Bugunku TURETILMIS bilesenleri kalici kayitlara cevirir (Issue #138 gecisi).
 *
 * Kural, #129'daki turetmeyle BIREBIR aynidir: alt kirilimi olan her PBS
 * dugumu bir bilesendir. Her dugum icin:
 *   ad      = baslik (yoksa text_id)
 *   partNo  = dugumun Parca No'su (varsa; cakisirsa bos birakilir)
 *   ust     = en yakin bilesen olan ATA (arada bilesen olmayan dugumler atlanir)
 * Gereksinimler, kendisini iceren EN YAKIN bilesene baglanir (kendisi bilesen
 * ise kendisine) — boylece ice aktarmadan sonra liste bugunkuyle ayni okunur.
 *
 * IDEMPOTENT: ayni ada + ayni ust sahip bir bilesen zaten varsa yenisi
 * uretilmez; var olan kullanilir. Boylece ikinci calistirma kopya uretmez.
 *
 * @returns {Promise<{created:number, linked:number, skipped:number}>}
 */
export async function importFromPbs(prisma, projectId) {
  return withProjectLock(prisma, projectId, (tx) => importFromPbsTx(tx, projectId), {
    maxWait: 10000,
    timeout: 120000,
  });
}

async function importFromPbsTx(prisma, projectId) {
  const requirements = await prisma.requirement.findMany({
    where: { projectId },
    select: {
      id: true,
      parentId: true,
      title: true,
      text_id: true,
      partNo: true,
      partNoBlock: true,
      componentId: true,
    },
  });
  const byId = new Map(requirements.map((r) => [r.id, r]));
  const childrenOf = new Map();
  for (const r of requirements) {
    const key = r.parentId && byId.has(r.parentId) && r.parentId !== r.id ? r.parentId : null;
    if (!childrenOf.has(key)) childrenOf.set(key, []);
    childrenOf.get(key).push(r);
  }
  for (const list of childrenOf.values()) {
    list.sort((a, b) => String(a.text_id || '').localeCompare(String(b.text_id || ''), undefined, { numeric: true }));
  }
  // Bağsız madde, alt kırılımı varsa ya da bir üstün altındaysa bileşene bağlanacaktır.
  const roots = new Set((childrenOf.get(null) || []).map((r) => r.id));
  await assertItemReviewReasonTx(
    prisma,
    requirements.filter((r) => !r.componentId && (childrenOf.has(r.id) || !roots.has(r.id))).map((r) => r.id),
  );

  const existing = await prisma.component.findMany({
    where: { projectId },
    select: { id: true, name: true, parentId: true },
    orderBy: BY_ORDER,
  });
  const keyOf = (parentId, name) => `${parentId || ''}::${name.toLowerCase()}`;
  // Ayni ust + ayni ad birden fazla bilesende olabilir (iki ayni adli kardes dugum):
  // her PBS dugumu bu kuyruktan SIRAYLA bir bilesen tuketir; boylece kardesler tek
  // bilesende birlesmez (REQ-35) ve ikinci calistirma yine kopya uretmez.
  const existingByKey = new Map();
  for (const c of existing) {
    const k = keyOf(c.parentId, c.name);
    if (!existingByKey.has(k)) existingByKey.set(k, []);
    existingByKey.get(k).push(c.id);
  }

  let created = 0;
  let skipped = 0;
  const componentIdOf = new Map(); // requirement id -> component id

  // Yukaridan asagi: ust bilesen olusmadan cocugu olusturulamaz.
  const walk = async (requirementId, parentComponentId) => {
    for (const node of childrenOf.get(requirementId) || []) {
      const kids = childrenOf.get(node.id) || [];
      let componentId = parentComponentId;
      if (kids.length > 0) {
        const name = String(node.title || '').trim() || node.text_id || 'Bilesen';
        const key = keyOf(parentComponentId, name);
        const queue = existingByKey.get(key);
        if (queue?.length) {
          componentId = queue.shift();
          skipped += 1;
        } else {
          // Parca No KOPYALANMAZ: ayni numara hem gereksinim hem bilesen satirinda
          // duramaz (numara uzayi ortak, REQ-35). Numara PBS dugumunde kalir; bilesene
          // gerekirse elle ya da oneriyle yeni numara verilir.
          const row = await prisma.component.create({
            data: {
              projectId,
              parentId: parentComponentId,
              name,
              partNo: null,
              partNoBlock: node.partNoBlock || null,
              sortIndex: await nextSortIndex(prisma, projectId, parentComponentId),
            },
          });
          componentId = row.id;
          created += 1;
        }
      }
      if (componentId) componentIdOf.set(node.id, componentId);
      await walk(node.id, componentId);
    }
  };
  await walk(null, null);

  // Gereksinim baglari: yalnizca HENUZ BAGSIZ olanlar yazilir (kullanicinin
  // elle kurdugu bag ice aktarmayla EZILMEZ).
  let linked = 0;
  const groups = new Map();
  for (const [requirementId, componentId] of componentIdOf) {
    if (!groups.has(componentId)) groups.set(componentId, []);
    groups.get(componentId).push(requirementId);
  }
  for (const [componentId, ids] of groups) {
    const { count } = await prisma.requirement.updateMany({
      where: { projectId, componentId: null, id: { in: ids } },
      data: { componentId },
    });
    linked += count;
  }

  return { created, linked, skipped };
}
