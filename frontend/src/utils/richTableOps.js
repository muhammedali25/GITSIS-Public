// ============================================================================
//  tableOps.js — Zengin metin düzenleyicisi için tablo işlemleri (14 §2.1): satır / sütun ekleme ve
//  silme, hücre birleştirme ve bölme, başlık satırı, hizalama, sütun genişliği, başlık metni (caption).
//  Doğrudan bir <table> öğesi üzerinde çalışır (jsdom ile test edilir). Izgara, HTML "tablo ızgarası"
//  algoritmasıyla (colspan / rowspan doluluk) kurulur. Üretilen yapı izin listesindedir:
//  caption, colgroup/col, thead/tbody, tr, th/td (colspan, rowspan, style: text-align, width).
// ============================================================================

export const MAX_SPAN = 100
export const MAX_ROW_SPAN = 2000

/** Izgara: { grid: [satır][sütun] = { cell, r, c } (kapsanan konumlar da asıl hücreyi gösterir), rows, cols }. */
export function buildGrid(table) {
  const trs = [...table.querySelectorAll('tr')].filter((tr) => tr.closest('table') === table)
  const grid = trs.map(() => [])
  let cols = 0
  trs.forEach((tr, r) => {
    let c = 0
    for (const cell of [...tr.children].filter((x) => x.tagName === 'TD' || x.tagName === 'TH')) {
      while (grid[r][c]) c += 1
      const cs = Math.min(MAX_SPAN, Math.max(1, parseInt(cell.getAttribute('colspan'), 10) || 1))
      const rs = Math.min(
        MAX_ROW_SPAN,
        Math.max(1, parseInt(cell.getAttribute('rowspan'), 10) || 1),
      )
      for (let i = 0; i < rs && r + i < trs.length; i += 1)
        for (let j = 0; j < cs; j += 1)
          grid[r + i][c + j] = { cell, r, c, rowspan: rs, colspan: cs }
      c += cs
      cols = Math.max(cols, c)
    }
  })
  return { grid, trs, rows: trs.length, cols }
}

/** Bir hücrenin ızgaradaki asıl konumu: { r, c, rowspan, colspan } ya da null. */
export function cellPos(table, cell) {
  const { grid } = buildGrid(table)
  for (let r = 0; r < grid.length; r += 1)
    for (let c = 0; c < grid[r].length; c += 1)
      if (grid[r][c]?.cell === cell)
        return { r, c, rowspan: grid[r][c].rowspan, colspan: grid[r][c].colspan }
  return null
}

/** Izgara konumundaki (asıl) hücre; yoksa en yakın geçerli hücre ya da null. */
export function cellAtPos(table, pos) {
  const { grid } = buildGrid(table)
  if (!grid.length) return null
  const r = Math.min(pos.r, grid.length - 1)
  const row = grid[r]
  const g = row[Math.min(pos.c, row.length - 1)] || row.find(Boolean)
  return g?.cell || null
}

const doc = (table) => table.ownerDocument

function newCell(table, tag) {
  const cell = doc(table).createElement(tag)
  cell.appendChild(doc(table).createElement('br'))
  return cell
}

function setSpan(cell, name, n) {
  if (n > 1) cell.setAttribute(name, String(n))
  else cell.removeAttribute(name)
}

/** Boş (içeriksiz) satır ve boş tablo temizliği: hiç hücresi kalmayan tr kaldırılır. */
function pruneEmptyRows(table) {
  for (const tr of [...table.querySelectorAll('tr')])
    if (tr.closest('table') === table && !tr.children.length) tr.remove()
  for (const sec of [...table.children])
    if (['THEAD', 'TBODY', 'TFOOT'].includes(sec.tagName) && !sec.children.length) sec.remove()
}

// --- Oluşturma ---------------------------------------------------------------------------------
/** Yeni tablo HTML'i (başlık satırı isteğe bağlı). */
export function newTableHtml(rows, cols, header = true) {
  const R = Math.max(1, Math.min(50, rows | 0 || 1))
  const C = Math.max(1, Math.min(20, cols | 0 || 1))
  const row = (tag) => `<tr>${`<${tag}><br></${tag}>`.repeat(C)}</tr>`
  const body = Array.from({ length: header ? R - 1 : R }, () => row('td')).join('')
  return `<table>${header ? `<thead>${row('th')}</thead>` : ''}${body ? `<tbody>${body}</tbody>` : ''}</table>`
}

// --- Satır işlemleri ------------------------------------------------------------------------------
/** where: 'above' | 'below' — hücrenin bulunduğu satırın üstüne / altına satır ekler. */
export function insertRow(table, cell, where = 'below') {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const { grid, trs, cols } = buildGrid(table)
  const refR = where === 'above' ? pos.r : pos.r + pos.rowspan - 1
  const insertAt = where === 'above' ? pos.r : refR + 1
  const refTr = trs[refR]
  const tr = doc(table).createElement('tr')
  const headerRow = [...refTr.children].every((x) => x.tagName === 'TH')
  const tag = headerRow && where === 'above' ? 'th' : 'td'
  const crossing = new Set()
  for (let c = 0; c < cols; c += 1) {
    const g = grid[insertAt]?.[c]
    const above = insertAt > 0 ? grid[insertAt - 1]?.[c] : null
    // Ekleme sınırından geçen (üstte başlayıp altta devam eden) hücre: rowspan artar.
    if (g && above && g.cell === above.cell) {
      if (!crossing.has(g.cell)) {
        crossing.add(g.cell)
        setSpan(g.cell, 'rowspan', Math.min(MAX_ROW_SPAN, g.rowspan + 1))
      }
      continue
    }
    tr.appendChild(newCell(table, tag))
  }
  const parent = refTr.parentNode
  if (where === 'above') parent.insertBefore(tr, refTr)
  else {
    // `below`: aynı bölümde son satırsa altına, değilse sonraki satırın önüne.
    const next = trs[insertAt]
    if (next && next.parentNode === parent) parent.insertBefore(tr, next)
    else if (refTr.nextSibling) parent.insertBefore(tr, refTr.nextSibling)
    else parent.appendChild(tr)
  }
  if (!tr.children.length) tr.remove()
  return true
}

export function deleteRow(table, cell) {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const built = buildGrid(table)
  if (built.rows <= 1) return deleteTable(table)
  removeRowAt(table, pos.r, built)
  return true
}

// Tek bir satırı kaldırır: o satırda başlayan rowspan>1 hücreler bir alt satıra taşınır, üstten geçen
// hücrelerin rowspan'ı azalır.
function removeRowAt(table, r, built) {
  const { grid, trs, cols } = built
  if (r >= trs.length) return
  const tr = trs[r]
  const nextTr = trs[r + 1]
  const seen = new Set()
  for (let c = 0; c < cols; c += 1) {
    const g = grid[r]?.[c]
    if (!g || seen.has(g.cell)) continue
    seen.add(g.cell)
    if (g.r < r) {
      setSpan(g.cell, 'rowspan', g.rowspan - 1)
    } else if (g.rowspan > 1 && nextTr) {
      setSpan(g.cell, 'rowspan', g.rowspan - 1)
      // Alt satırda doğru konuma yerleştir: aynı sütundan önce başlayan hücrelerin sonrasına.
      let ref = null
      for (let k = c + g.colspan; k < cols; k += 1) {
        const o = grid[r + 1]?.[k]
        if (o && o.r === r + 1 && o.cell.parentNode === nextTr) {
          ref = o.cell
          break
        }
      }
      nextTr.insertBefore(g.cell, ref)
    }
  }
  const parent = tr.parentNode
  tr.remove()
  if (parent && !parent.children.length && parent !== table) parent.remove()
}

export function deleteTable(table) {
  table.remove()
  return true
}

// --- Sütun işlemleri -----------------------------------------------------------------------------
/** where: 'left' | 'right'. */
export function insertColumn(table, cell, where = 'right') {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const { grid, trs, rows } = buildGrid(table)
  const at = where === 'left' ? pos.c : pos.c + pos.colspan
  const crossed = new Set()
  for (let r = 0; r < rows; r += 1) {
    const g = grid[r]?.[at]
    const left = at > 0 ? grid[r]?.[at - 1] : null
    if (g && left && g.cell === left.cell) {
      if (!crossed.has(g.cell)) {
        crossed.add(g.cell)
        setSpan(g.cell, 'colspan', Math.min(MAX_SPAN, g.colspan + 1))
      }
      continue
    }
    if (g && g.r !== r) continue // üstten gelen rowspan hücresinin devamı: yeni hücre gerekmez
    const tag =
      trs[r].children[0]?.tagName === 'TH' && [...trs[r].children].every((x) => x.tagName === 'TH')
        ? 'th'
        : 'td'
    const nc = newCell(table, tag)
    // Yeni hücrenin ekleneceği yer: bu satırda `at`'ten sonra başlayan ilk hücrenin önü.
    let ref = null
    for (let k = at; k < grid[r].length; k += 1) {
      const o = grid[r][k]
      if (o && o.r === r) {
        ref = o.cell
        break
      }
    }
    trs[r].insertBefore(nc, ref)
  }
  // Sütun grubu varsa genişlik kaydı da kayar.
  const cg = table.querySelector(':scope > colgroup')
  if (cg) {
    const cols = expandCols(cg)
    const col = doc(table).createElement('col')
    cols.splice(at, 0, col)
    cg.replaceChildren(...cols)
  }
  return true
}

export function deleteColumn(table, cell) {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const { grid, rows, cols } = buildGrid(table)
  if (cols <= 1) return deleteTable(table)
  for (let c = pos.c + pos.colspan - 1; c >= pos.c; c -= 1) {
    const done = new Set()
    for (let r = 0; r < rows; r += 1) {
      const g = grid[r]?.[c]
      if (!g || done.has(g.cell)) continue
      done.add(g.cell)
      if (g.colspan > 1) setSpan(g.cell, 'colspan', g.colspan - 1)
      else g.cell.remove()
    }
    const cg = table.querySelector(':scope > colgroup')
    if (cg) {
      const list = expandCols(cg)
      list.splice(c, 1)
      cg.replaceChildren(...list)
    }
    // Izgara değişti: sonraki sütun için yeniden kur.
    const again = buildGrid(table)
    grid.length = 0
    again.grid.forEach((row) => grid.push(row))
  }
  pruneEmptyRows(table)
  return true
}

// --- Birleştirme / bölme ------------------------------------------------------------------------------
function mergeInto(a, b) {
  const aEmpty = !a.textContent.trim() && !a.querySelector('img,a')
  const bEmpty = !b.textContent.trim() && !b.querySelector('img,a')
  if (!bEmpty) {
    if (!aEmpty) a.appendChild(doc(a).createElement('br'))
    else a.replaceChildren()
    while (b.firstChild) a.appendChild(b.firstChild)
  }
  b.remove()
}

/** Sağdaki hücreyle birleştirir (aynı satır aralığında olmalı). */
export function mergeRight(table, cell) {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const { grid } = buildGrid(table)
  const right = grid[pos.r]?.[pos.c + pos.colspan]
  if (!right || right.r !== pos.r || right.rowspan !== pos.rowspan) return false
  if (pos.colspan + right.colspan > MAX_SPAN) return false
  mergeInto(cell, right.cell)
  setSpan(cell, 'colspan', pos.colspan + right.colspan)
  return true
}

/** Alttaki hücreyle birleştirir (aynı sütun aralığında olmalı). */
export function mergeDown(table, cell) {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const { grid } = buildGrid(table)
  const below = grid[pos.r + pos.rowspan]?.[pos.c]
  if (!below || below.c !== pos.c || below.colspan !== pos.colspan) return false
  if (pos.rowspan + below.rowspan > MAX_ROW_SPAN) return false
  mergeInto(cell, below.cell)
  setSpan(cell, 'rowspan', pos.rowspan + below.rowspan)
  return true
}

/** Birleşik hücreyi tek hücrelere böler (boşalan konumlara boş hücre eklenir). */
export function splitCell(table, cell) {
  const pos = cellPos(table, cell)
  if (!pos || (pos.colspan === 1 && pos.rowspan === 1)) return false
  const { grid, trs } = buildGrid(table)
  const tag = cell.tagName.toLowerCase()
  cell.removeAttribute('colspan')
  cell.removeAttribute('rowspan')
  for (let r = pos.r; r < pos.r + pos.rowspan; r += 1) {
    // Bu satırda, boşalan konumların sağındaki ilk gerçek hücre (yoksa satır sonuna eklenir).
    let ref = null
    for (let k = pos.c + pos.colspan; k < grid[r].length; k += 1) {
      const o = grid[r][k]
      if (o && o.r === r && o.cell !== cell) {
        ref = o.cell
        break
      }
    }
    for (let c = pos.c; c < pos.c + pos.colspan; c += 1) {
      if (r === pos.r && c === pos.c) continue
      trs[r].insertBefore(newCell(table, tag), ref)
    }
  }
  return true
}

// --- Başlık satırı ---------------------------------------------------------------------------------
export function hasHeaderRow(table) {
  const first = table.querySelector('tr')
  return Boolean(first && first.parentNode.tagName === 'THEAD')
}

function convertCells(row, tag) {
  for (const c of [...row.children]) {
    if (c.tagName.toLowerCase() === tag) continue
    const n = row.ownerDocument.createElement(tag)
    for (const a of [...c.attributes]) if (a.name !== 'scope') n.setAttribute(a.name, a.value)
    while (c.firstChild) n.appendChild(c.firstChild)
    row.replaceChild(n, c)
  }
}

/** İlk satırı başlık satırı yapar / geri alır (thead + th). */
export function toggleHeaderRow(table) {
  const first = table.querySelector('tr')
  if (!first) return false
  const d = doc(table)
  if (hasHeaderRow(table)) {
    const thead = first.parentNode
    convertCells(first, 'td')
    let tbody = table.querySelector(':scope > tbody')
    if (!tbody) {
      tbody = d.createElement('tbody')
      thead.after(tbody)
    }
    const rows = [...thead.children]
    for (const tr of rows.reverse()) {
      convertCells(tr, 'td')
      tbody.insertBefore(tr, tbody.firstChild)
    }
    thead.remove()
    return false
  }
  // Doğrudan <tr> çocukları varsa (tbody'siz) önce tbody'ye sar.
  let tbody = first.parentNode
  if (tbody === table) {
    tbody = d.createElement('tbody')
    for (const tr of [...table.children].filter((x) => x.tagName === 'TR')) tbody.appendChild(tr)
    table.appendChild(tbody)
  }
  const thead = d.createElement('thead')
  convertCells(first, 'th')
  thead.appendChild(first)
  const cap = table.querySelector(':scope > caption')
  const cg = table.querySelector(':scope > colgroup')
  const after = cg || cap
  if (after) after.after(thead)
  else table.insertBefore(thead, table.firstChild)
  if (!tbody.children.length) tbody.remove()
  return true
}

// --- Hizalama / genişlik ----------------------------------------------------------------------------------
function setStyleProp(el, prop, value) {
  const map = new Map()
  for (const part of (el.getAttribute('style') || '').split(';')) {
    const i = part.indexOf(':')
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim())
  }
  if (value) map.set(prop, value)
  else map.delete(prop)
  if (map.size) el.setAttribute('style', [...map].map(([k, v]) => `${k}: ${v}`).join('; '))
  else el.removeAttribute('style')
}

/** Sütundaki (hücrenin kapladığı) tüm tek-sütun hücrelerin hizası; value: left|center|right|'' (kaldır). */
export function setColumnAlign(table, cell, value) {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const { grid, rows } = buildGrid(table)
  const done = new Set()
  for (let r = 0; r < rows; r += 1) {
    const g = grid[r]?.[pos.c]
    if (!g || done.has(g.cell)) continue
    done.add(g.cell)
    setStyleProp(g.cell, 'text-align', value || '')
  }
  return true
}

/** Yalnız seçili hücrenin dikey hizası: top | middle | bottom | ''. */
export function setCellVAlign(cell, value) {
  setStyleProp(cell, 'vertical-align', value || '')
}

export function cellAlign(cell) {
  const m = /text-align:\s*(left|right|center|justify)/i.exec(cell?.getAttribute('style') || '')
  return m ? m[1].toLowerCase() : ''
}

function expandCols(cg) {
  const out = []
  for (const col of [...cg.children]) {
    const span = Math.max(1, parseInt(col.getAttribute('span'), 10) || 1)
    col.removeAttribute('span')
    out.push(col)
    for (let i = 1; i < span; i += 1) out.push(col.cloneNode(true))
  }
  return out
}

/** Sütun genişliği: '120px' | '30%' | '' (kaldır). Geçersiz değer yok sayılır (false). */
export function setColumnWidth(table, cell, width) {
  const pos = cellPos(table, cell)
  if (!pos) return false
  const w = String(width || '')
    .trim()
    .toLowerCase()
  if (w && !/^\d{1,4}(px|%)$/.test(w)) return false
  const { cols } = buildGrid(table)
  let cg = table.querySelector(':scope > colgroup')
  if (!cg) {
    if (!w) return true
    cg = doc(table).createElement('colgroup')
    const cap = table.querySelector(':scope > caption')
    if (cap) cap.after(cg)
    else table.insertBefore(cg, table.firstChild)
  }
  const list = expandCols(cg)
  while (list.length < cols) list.push(doc(table).createElement('col'))
  setStyleProp(list[pos.c], 'width', w)
  cg.replaceChildren(...list)
  if (list.every((c) => !c.getAttribute('style'))) cg.remove()
  return true
}

export function columnWidth(table, cell) {
  const pos = cellPos(table, cell)
  const cg = table.querySelector(':scope > colgroup')
  if (!pos || !cg) return ''
  const list = expandCols(cg.cloneNode(true))
  const m = /width:\s*([\d]+(?:px|%))/i.exec(list[pos.c]?.getAttribute('style') || '')
  return m ? m[1] : ''
}

// --- Başlık metni (caption) ----------------------------------------------------------------------------------
export function getCaption(table) {
  return table.querySelector(':scope > caption')?.textContent || ''
}

export function setCaption(table, text) {
  const cap = table.querySelector(':scope > caption')
  const v = String(text || '').trim()
  if (!v) {
    cap?.remove()
    return true
  }
  if (cap) cap.textContent = v
  else {
    const c = doc(table).createElement('caption')
    c.textContent = v
    table.insertBefore(c, table.firstChild)
  }
  return true
}

/** Bir düğümden (seçim) kapsayan hücre ve tablo. */
export function cellOf(node, root) {
  let n = node && node.nodeType === 3 ? node.parentNode : node
  while (n && n !== root) {
    if (n.nodeType === 1 && (n.tagName === 'TD' || n.tagName === 'TH')) {
      const table = n.closest('table')
      return table && root.contains(table) ? { cell: n, table } : null
    }
    n = n.parentNode
  }
  return null
}

/** Tab ile sonraki / önceki hücre (sonda yeni satır eklenir). */
export function nextCell(table, cell, back = false) {
  const cells = [...table.querySelectorAll('th,td')].filter((c) => c.closest('table') === table)
  const i = cells.indexOf(cell)
  if (i < 0) return null
  if (back) return cells[i - 1] || null
  if (cells[i + 1]) return cells[i + 1]
  insertRow(table, cell, 'below')
  const after = [...table.querySelectorAll('th,td')].filter((c) => c.closest('table') === table)
  return after[i + 1] || null
}
