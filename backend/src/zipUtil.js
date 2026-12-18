// ============================================================================
//  zipUtil.js  —  Bagimliliksiz, minimal ZIP okuyucu (.reqifz destegi icin).
//  Sadece STANDART (non-Zip64) merkezi dizin + DEFLATE/STORE yontemlerini
//  destekler; ReqIFz arsivleri (birkac kucuk XML/ekli dosya) bu kapsama
//  rahatlikla girer. `npm install` bu ortamda calismadigindan (kayit
//  defterine erisim yok) yeni bir bagimlilik eklemek yerine Node'un yerlesik
//  `zlib` modulu uzerine ince bir ZIP ayristirici yazildi.
// ============================================================================
import zlib from 'node:zlib';
import { once } from 'node:events';

// Zip-bomb korumasi: arsiv basina toplam acilmis boyut sinirı. Asilirsa hata
// `.status = 413` tasir (cagiran 400/413 dondurebilir).
export const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;

const tooLarge = (msg) => Object.assign(new Error(msg), { status: 413 });
const badZip = (msg) => Object.assign(new Error(msg), { status: 400 });

// Yol gezinme / mutlak yol: arsiv diske ACILMAZ (adlar yalniz eslesme icin kullanilir) ama
// kotu niyetli adlar baska bir tuketiciye (kullanici disari acarsa) tasinmasin diye reddedilir.
function assertSafeEntryName(name) {
  const norm = name.replace(/\\/g, '/');
  if (
    norm.startsWith('/') ||
    /^[A-Za-z]:/.test(norm) ||
    norm.split('/').some((seg) => seg === '..') ||
    name.includes('\0')
  ) {
    throw badZip(`ZIP arşivinde güvensiz girdi yolu: "${name.slice(0, 120)}".`);
  }
}

const LOC_SIG = 0x04034b50; // "PK\x03\x04" — yerel dosya basligi
const CEN_SIG = 0x02014b50; // "PK\x01\x02" — merkezi dizin kaydi
const EOCD_SIG = 0x06054b50; // "PK\x05\x06" — merkezi dizin sonu

/** Buffer'in bir ZIP arsivi (yerel dosya basligiyla basliyor) olup olmadigini kontrol eder. */
export function isZip(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 4 && buf.readUInt32LE(0) === LOC_SIG;
}

function findEOCD(buf) {
  // Yorum alani degisken uzunlukta (maks 65535 bayt) oldugundan sondan geriye tarar.
  const minPos = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

/**
 * ZIP arsivindeki tum girdileri (merkezi dizin uzerinden) listeler.
 * @returns {{ name: string, read: () => Buffer }[]}
 */
export function readZipEntries(buf, { maxEntries = 65535, maxTotalBytes = MAX_UNZIPPED_BYTES } = {}) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  const eocdOffset = findEOCD(buf);
  if (eocdOffset === -1) throw new Error('Geçersiz ZIP arşivi (merkezi dizinin sonu bulunamadı).');

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  if (totalEntries > maxEntries) throw tooLarge('ZIP arşivinde çok fazla girdi var.');
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const entries = [];
  let declaredTotal = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== CEN_SIG) {
      throw new Error('Bozuk ZIP merkezi dizin kaydı.');
    }
    const flags = buf.readUInt16LE(cdOffset + 8);
    const compressionMethod = buf.readUInt16LE(cdOffset + 10);
    const crc = buf.readUInt32LE(cdOffset + 16);
    const compressedSize = buf.readUInt32LE(cdOffset + 20);
    const uncompressedSize = buf.readUInt32LE(cdOffset + 24);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw badZip('ZIP64 arşivleri desteklenmiyor.');
    }
    declaredTotal += uncompressedSize;
    if (uncompressedSize > MAX_UNZIPPED_BYTES || declaredTotal > maxTotalBytes) {
      throw tooLarge('ZIP arşivinin açılmış boyutu sınırı aşıyor (en fazla 100 MB).');
    }
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buf.readUInt32LE(cdOffset + 42);
    const name = buf.toString('utf8', cdOffset + 46, cdOffset + 46 + nameLen);
    assertSafeEntryName(name);

    const entry = {
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      crc,
      encrypted: Boolean(flags & 1),
      localHeaderOffset,
    };
    entries.push({
      name,
      size: uncompressedSize,
      encrypted: entry.encrypted,
      read: (maxBytes = MAX_UNZIPPED_BYTES) => extractEntry(buf, entry, maxBytes),
    });
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractEntry(buf, entry, maxBytes) {
  if (entry.uncompressedSize > maxBytes) throw tooLarge('ZIP girdisi boyut sınırını aşıyor.');
  const off = entry.localHeaderOffset;
  if (off + 30 > buf.length || buf.readUInt32LE(off) !== LOC_SIG) {
    throw new Error(`Bozuk ZIP yerel dosya başlığı: "${entry.name}".`);
  }
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  if (entry.encrypted) throw badZip(`Şifreli ZIP girdisi desteklenmiyor: "${entry.name}".`);
  if (dataStart + entry.compressedSize > buf.length) {
    throw badZip(`ZIP girdisi kesilmiş (arşiv yarıda bitiyor): "${entry.name}".`);
  }
  const raw = buf.subarray(dataStart, dataStart + entry.compressedSize);

  let out;
  if (entry.compressionMethod === 0) {
    out = raw; // STORE (sikistirmasiz)
  } else if (entry.compressionMethod === 8) {
    // DEFLATE — beyan edilen boyuta GUVENILMEZ; gercek cikti da sinirlanir.
    try {
      out = zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
    } catch (e) {
      if (e?.code === 'ERR_BUFFER_TOO_LARGE')
        throw tooLarge('ZIP girdisi açılırken boyut sınırı aşıldı (en fazla 100 MB).');
      throw badZip(`ZIP girdisi açılamadı ("${entry.name}"): ${e?.message || e}`);
    }
  } else {
    throw badZip(`Desteklenmeyen ZIP sıkıştırma yöntemi (${entry.compressionMethod}): "${entry.name}".`);
  }
  // Butunluk: beyan edilen boyut ve CRC-32 gercek icerikle eslesmeli (bozuk/oynanmis arsiv).
  if (out.length !== entry.uncompressedSize) {
    throw badZip(`ZIP girdisinin boyutu bildirilen boyutla uyuşmuyor: "${entry.name}".`);
  }
  if (crc32(out) !== entry.crc) {
    throw badZip(`ZIP girdisinde CRC-32 hatası (bozuk arşiv): "${entry.name}".`);
  }
  return out;
}

function stripBOM(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Bir .reqif / .reqifz / .xml dosyasinin ham byte icerigini alir; ZIP ise
 * (imza kontrolu ile — DOSYA UZANTISINA BAKMAZ) icindeki ilk .reqif girdisini
 * bulup metne cevirir, degilse dogrudan metne cevirir. BOM temizlenir.
 */
export function extractReqIFText(buf) {
  if (isZip(buf)) {
    // macOS artiklari (__MACOSX/, ._dosya) ve klasor girdileri aday degildir.
    const entries = readZipEntries(buf).filter((e) => !/\/$/.test(e.name) && !/(^|\/)(__MACOSX\/|\._)/.test(e.name));
    const reqifs = entries.filter((e) => /\.reqif$/i.test(e.name));
    if (reqifs.length > 1) {
      // Sessizce ilkini almak veri kaybidir: acik hata (IMX: coklu .reqif).
      throw badZip(
        `.reqifz arşivinde birden fazla .reqif var (${reqifs.map((e) => e.name).join(', ')}). ` +
          'Her birini ayrı dosya olarak içe aktarın.',
      );
    }
    const reqifEntry = reqifs[0] || entries.find((e) => /\.xml$/i.test(e.name));
    if (!reqifEntry) {
      throw badZip('.reqifz arşivinde .reqif dosyası bulunamadı.');
    }
    return stripBOM(reqifEntry.read().toString('utf8'));
  }
  return stripBOM(buf.toString('utf8'));
}

// --- ZIP YAZMA (.reqifz export icin) ----------------------------------------
//  Sadece STORE (sikistirmasiz) yontemi kullanilir: dogru CRC32/boyut
//  hesabini DEFLATE'e gore cok daha az kod ve risk ile garanti eder — export
//  edilen .reqif metni zaten kucuktur (birkac MB), sikistirma kazanci burada
//  guvenilirlikten daha degerli degildir. Format standart ZIP (non-Zip64):
//  her girdi icin yerel dosya basligi + veri, sonda merkezi dizin + EOCD.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

// Artimli CRC32: `state` 0xffffffff ile baslar, her parca icin dondurulen
// deger bir sonrakine verilir; sonda (state ^ 0xffffffff) >>> 0 alinir.
function crc32Update(state, buf) {
  let crc = state;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc >>> 0;
}

function crc32(buf) {
  return (crc32Update(0xffffffff, buf) ^ 0xffffffff) >>> 0;
}

// DOS tarih/saat kodlamasi (ZIP formatinin gerektirdigi, saniye cozunurlugu
// 2sn) — export'un OLUSTURULMA aninin kaydedilmesi disinda islevsel bir
// onemi yok, herhangi bir sabit deger de kabul edilebilirdi.
function dosDateTime(date) {
  const dosTime =
    ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0xf) << 5) | (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Verilen girdilerden (STORE yontemiyle) bir ZIP arsivi olusturur.
 * @param {{ name: string, data: string|Buffer }[]} files
 * @returns {Buffer}
 */
export function createZip(files) {
  const { dosTime, dosDate } = dosDateTime(new Date());
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), 'utf8');
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOC_SIG, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(0, 8); // compression = STORE
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18); // compressed size
    localHeader.writeUInt32LE(dataBuf.length, 22); // uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length
    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CEN_SIG, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8); // flags
    centralHeader.writeUInt16LE(0, 10); // compression = STORE
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // local header offset
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralStart = offset;
  const centralBuf = Buffer.concat(centralParts);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk with central dir
  eocd.writeUInt16LE(files.length, 8); // entries on this disk
  eocd.writeUInt16LE(files.length, 10); // total entries
  eocd.writeUInt32LE(centralBuf.length, 12); // central dir size
  eocd.writeUInt32LE(centralStart, 16); // central dir offset
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

// --- AKIŞLI ZIP YAZMA (buyuk export'lar icin) -------------------------------
//  createZip() tum girdileri bellekte tutar. Buyuk dosyalar (docx belge
//  export'u, ReqIF) icin ZipStreamWriter her girdiyi DEFLATE ile parca parca
//  hedef akisa (HTTP yaniti) yazar: bellekte yalnizca birkac parca bulunur.
//  Boyut/CRC girdi yazilmadan bilinmedigi icin "data descriptor" (bayrak
//  bit 3) kullanilir — Word/Excel/LibreOffice ve readZipEntries (merkezi
//  dizinden okur) bunu destekler. Zip64 YOK: girdi basina/arsiv basina
//  4 GB siniri asilirsa hata firlatilir.

const DD_SIG = 0x08074b50;
const MAX_ZIP32 = 0xffffffff;

export class ZipStreamWriter {
  /** @param {import('node:stream').Writable} out hedef akis (orn. Express res) */
  constructor(out) {
    this.out = out;
    this.offset = 0;
    this.central = [];
    this.finished = false;
    const { dosTime, dosDate } = dosDateTime(new Date());
    this.dosTime = dosTime;
    this.dosDate = dosDate;
  }

  async _write(buf) {
    if (!buf.length) return;
    this.offset += buf.length;
    if (this.offset > MAX_ZIP32) throw tooLarge('ZIP arşivi 4 GB sınırını aştı.');
    if (this.out.destroyed || this.out.writableEnded) throw new Error('Çıkış akışı kapandı.');
    if (!this.out.write(buf)) await once(this.out, 'drain');
  }

  /**
   * Bir girdi yazar. `produce(write)` icinde `await write(stringOrBuffer)`
   * cagrilir; geri basinc (backpressure) write() icinde beklenir.
   */
  async addEntry(name, produce) {
    const nameBuf = Buffer.from(name, 'utf8');
    const localOffset = this.offset;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(LOC_SIG, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0808, 6); // bit3: data descriptor, bit11: UTF-8 ad
    header.writeUInt16LE(8, 8); // DEFLATE
    header.writeUInt16LE(this.dosTime, 10);
    header.writeUInt16LE(this.dosDate, 12);
    header.writeUInt16LE(nameBuf.length, 26);
    await this._write(Buffer.concat([header, nameBuf]));

    const deflate = zlib.createDeflateRaw({ level: 6 });
    let crc = 0xffffffff;
    let usize = 0;
    let csize = 0;
    const pump = (async () => {
      for await (const chunk of deflate) {
        csize += chunk.length;
        await this._write(chunk);
      }
    })();
    pump.catch(() => {}); // hata asagida await pump ile yukselir
    try {
      await produce(async (data) => {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
        if (!buf.length) return;
        crc = crc32Update(crc, buf);
        usize += buf.length;
        if (usize > MAX_ZIP32) throw tooLarge('ZIP girdisi 4 GB sınırını aştı.');
        if (!deflate.write(buf)) await Promise.race([once(deflate, 'drain'), pump]);
      });
      deflate.end();
      await pump;
    } catch (e) {
      deflate.destroy();
      throw e;
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(DD_SIG, 0);
    dd.writeUInt32LE(crc, 4);
    dd.writeUInt32LE(csize, 8);
    dd.writeUInt32LE(usize, 12);
    await this._write(dd);
    this.central.push({ nameBuf, crc, csize, usize, localOffset });
  }

  /** Kucuk, bellekteki bir girdiyi yazar. */
  addFile(name, data) {
    return this.addEntry(name, (write) => write(data));
  }

  /** Merkezi dizini + EOCD'yi yazar ve akisi sonlandirir (out.end()). */
  /** @param {{endStream?: boolean}} [opts] endStream=false: cagiran akisi kendisi kapatir. */
  async finish({ endStream = true } = {}) {
    if (this.finished) return;
    this.finished = true;
    const centralStart = this.offset;
    const parts = [];
    for (const e of this.central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(CEN_SIG, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0808, 8);
      h.writeUInt16LE(8, 10);
      h.writeUInt16LE(this.dosTime, 12);
      h.writeUInt16LE(this.dosDate, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize, 20);
      h.writeUInt32LE(e.usize, 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      h.writeUInt32LE(e.localOffset, 42);
      parts.push(h, e.nameBuf);
    }
    const centralBuf = Buffer.concat(parts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(EOCD_SIG, 0);
    eocd.writeUInt16LE(this.central.length, 8);
    eocd.writeUInt16LE(this.central.length, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(centralStart, 16);
    await this._write(Buffer.concat([centralBuf, eocd]));
    if (endStream) this.out.end();
  }
}
