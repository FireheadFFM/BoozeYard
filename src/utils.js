/* Reine Hilfsfunktionen (ohne React), damit sie testbar sind */

export const SIZES = [20, 30, 50, 100, 200, 350, 500, 700, 750, 1000, 1500, 1750]
export const STATUS = { closed: 'Geschlossen', open: 'Offen', empty: 'Leer' }
export const BUCKET = 'bottle-images'
export const APP_VERSION = 'U37'

/* ---------- Rum-Kategorien nach dem Smuggler's-Cove-System ----------
   Nur das System (die Kategorienamen). Die Zuordnung der einzelnen Rums ist eine eigene Einordnung nach
   Destillationsart, Reifung und Herkunft, keine Abschrift einer Liste. */
export const SC_GROUPS = [
  ['Melasse / eingedampfter Zuckerrohrsaft', [
    'Pot Still Unaged', 'Pot Still Lightly Aged', 'Pot Still Aged', 'Pot Still Long Aged',
    'Blended Lightly Aged', 'Blended Aged', 'Blended Long Aged',
    'Column Still Lightly Aged', 'Column Still Aged', 'Column Still Long Aged',
    'Black Pot Still', 'Black Blended', 'Black Blended Overproof']],
  ['Frischer Zuckerrohrsaft', [
    'Cane Coffey Still Aged', 'Cane Pot Still Unaged', 'Cane Pot Still Aged',
    'Cane AOC Martinique Rhum Agricole Blanc', 'Cane AOC Martinique Rhum Agricole Vieux', 'Cane AOC Martinique Rhum Agricole Long Aged',
    'Pot Still Unaged Cachaça', 'Pot Still Aged Cachaça']],
  ['Eigene Ergänzung (nicht Teil des Systems)', ['Spiced Rum']],
]
export const SC_CATEGORIES = SC_GROUPS.flatMap(([, list]) => list)
export const scCanon = s => {
  const k = normKey(s)
  return SC_CATEGORIES.find(c => normKey(c) === k) || null
}
export const isRumMain = name => /rum|rhum|cacha/i.test(String(name || ''))

/* ---------- Kapazität von Orten (Kisten) ---------- */

// Belegte Plätze: jede nicht leere Flasche zählt, egal ob offen oder geschlossen und egal welche Größe
export const locUsed = (bottles, locId) =>
  bottles.reduce((s, b) => (b.location_id === locId && b.status !== 'empty' ? s + (Number(b.quantity) || 0) : s), 0)

export const locCap = l => (l && Number(l.capacity) > 0 ? Number(l.capacity) : null)

// Für Auswahllisten: "Kiste 4 (3 frei)" / "(voll)" / "(2 zu viel)"; ohne Kapazität nur der Name
export function locLabel(l, bottles) {
  const cap = locCap(l)
  if (!l || !cap) return l ? l.name : ''
  const free = cap - locUsed(bottles, l.id)
  return `${l.name} (${free > 0 ? `${free} frei` : free === 0 ? 'voll' : `${-free} zu viel`})`
}

// Hinweistext zum Ziel; add = Flaschen, die dazukommen sollen. Leer, wenn der Ort keine Kapazität hat.
export function capHint(l, bottles, add = 0) {
  const cap = locCap(l)
  if (!cap) return ''
  const used = locUsed(bottles, l.id)
  const after = used + Math.max(0, add)
  if (add > 0) {
    return after > cap
      ? `Achtung: „${l.name}“ wäre dann überfüllt (${after} Flaschen bei Platz für ${cap}).`
      : `„${l.name}“: ${used} von ${cap} belegt, danach ${after} von ${cap}.`
  }
  return `„${l.name}“: ${used} von ${cap} belegt${cap - used > 0 ? `, ${cap - used} frei` : cap - used === 0 ? ', voll' : `, ${used - cap} zu viel`}.`
}

/* ---------- Bestand je Produkt (Mindestbestand) ---------- */

export const normKey = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

/* ---------- Gleiche Produkte erkennen ----------
   Stufe 1 (automatisch): Schreibweisen werden vereinheitlicht (Punkte, Apostroph, Akzente, Groß-/Kleinschreibung, Füllwort am Ende wie "Rum").
   Stufe 2 (bestätigt): Gleichsetzungen aus der Tabelle product_aliases (z. B. Plantation = Planteray), von der App vorgeschlagen und vom Benutzer bestätigt. */
const GENERIC_TAIL = new Set(['rum', 'rhum', 'ron', 'whisky', 'whiskey', 'gin', 'vodka', 'wodka', 'liqueur', 'likor', 'liquor', 'spirit', 'spirits', 'brandy', 'cachaca'])
export const tidyTokens = s => {
  const t = String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’`´]/g, '').replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  while (t.length > 1 && GENERIC_TAIL.has(t[t.length - 1])) t.pop()
  return t
}
export const tidy = s => tidyTokens(s).join('')

let REG = { brand: new Map(), prod: new Map(), labels: new Map(), groups: new Map(), different: new Set() }
const rootOf = (map, k) => { let n = 0; while (map.has(k) && map.get(k) !== k && n++ < 50) k = map.get(k); return k }
const pairKey = (a, b) => (a < b ? `${a}~${b}` : `${b}~${a}`)

// Lädt die bestätigten Gleichsetzungen (Zeilen aus product_aliases); ohne Zeilen gilt nur die automatische Vereinheitlichung
export function setAliases(rows) {
  const reg = { brand: new Map(), prod: new Map(), labels: new Map(), groups: new Map(), different: new Set() }
  const union = (map, a, b) => {
    const ra = rootOf(map, a), rb = rootOf(map, b)
    if (!map.has(ra)) map.set(ra, ra)
    if (!map.has(rb)) map.set(rb, rb)
    if (ra === rb) return
    const [keep, drop] = ra < rb ? [ra, rb] : [rb, ra]
    map.set(drop, keep)
  }
  for (const r of rows || []) {
    const map = r.kind === 'brand' ? reg.brand : reg.prod
    if (r.same === false) { reg.different.add(`${r.kind}:${pairKey(r.a_key, r.b_key)}`); continue }
    union(map, r.a_key, r.b_key)
    if (r.a_label) reg.labels.set(`${r.kind}:${r.a_key}`, r.a_label)
    if (r.b_label) reg.labels.set(`${r.kind}:${r.b_key}`, r.b_label)
  }
  for (const [kind, map] of [['brand', reg.brand], ['prod', reg.prod]]) {
    for (const k of map.keys()) {
      const root = rootOf(map, k)
      const g = reg.groups.get(`${kind}:${root}`) || new Set()
      const label = reg.labels.get(`${kind === 'brand' ? 'brand' : 'product'}:${k}`)
      if (label) g.add(label)
      reg.groups.set(`${kind}:${root}`, g)
    }
  }
  REG = reg
}
// Lockerer Schlüssel: Marke und Name zusammen (für freie Einträge ohne getrennte Marke, z. B. Einkaufsliste)
export const looseKey = (brand, name) => tidy(`${brand || ''} ${name || ''}`)
export const brandCanon = brand => rootOf(REG.brand, tidy(brand))
// Gemeinsamer Schlüssel für Marke + Name (ohne Größe und Alkohol)
export const productCore = (brand, name) => {
  const raw = `${tidy(brand)}|${tidy(name)}`
  const r = rootOf(REG.prod, raw)
  return r !== raw ? r : `${brandCanon(brand)}|${tidy(name)}`
}
export const isDifferentPair = (kind, a, b) => REG.different.has(`${kind === 'brand' ? 'brand' : 'product'}:${pairKey(a, b)}`)
// Weitere Schreibweisen desselben Produkts (für die Suche)
export const aliasTerms = b => {
  const out = []
  const bg = REG.groups.get(`brand:${brandCanon(b.brand)}`)
  if (bg) out.push(...bg)
  const raw = `${tidy(b.brand)}|${tidy(b.name)}`
  const pg = REG.groups.get(`prod:${rootOf(REG.prod, raw)}`)
  if (pg) out.push(...pg)
  return out
}

// Ein Produkt = gleiche Marke, Name, Größe und Alkoholgehalt (egal ob geschlossen, offen oder in mehreren Einträgen)
export const productKey = b =>
  `${productCore(b.brand, b.name)}|${b.size_ml ?? ''}|${b.abv === null || b.abv === undefined || b.abv === '' ? '' : Number(b.abv)}`

// Gruppiert alle Einträge je Produkt. low = Mindestbestand gesetzt und weniger geschlossene Flaschen vorhanden.
// Offene Flaschen zählen nicht mit: ist nur noch eine offene übrig, ist das Produkt "unter Mindestbestand".
export function stockGroups(bottles) {
  const map = new Map()
  for (const b of bottles) {
    const key = productKey(b)
    let g = map.get(key)
    if (!g) { g = { key, entries: [], closed: 0, open: 0, live: 0, min: null, reorder: false, rep: null }; map.set(key, g) }
    g.entries.push(b)
    if (b.status === 'closed') g.closed += b.quantity
    if (b.status === 'open') g.open += b.quantity
    if (b.status !== 'empty') g.live += 1
    if (b.min_stock !== null && b.min_stock !== undefined && (g.min === null || b.min_stock > g.min)) g.min = b.min_stock
    if (b.reorder) g.reorder = true
  }
  const rank = { closed: 0, open: 1, empty: 2 }
  for (const g of map.values()) {
    g.rep = [...g.entries].sort((x, y) => rank[x.status] - rank[y.status])[0]
    g.low = g.min !== null && g.min > 0 && g.closed < g.min
    g.need = g.low ? Math.max(1, g.min - g.closed) : 1
  }
  return map
}

// Holt alle Zeilen seitenweise (Supabase liefert pro Abfrage höchstens 1000).
// make() muss bei jedem Aufruf eine frische Abfrage mit fester Sortierung liefern.
export async function fetchAll(make, page = 1000) {
  const out = []
  for (let from = 0; ; from += page) {
    const { data, error } = await make().range(from, from + page - 1)
    if (error) return { data: null, error }
    out.push(...data)
    if (data.length < page) break
  }
  return { data: out, error: null }
}

export function lsGet(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function lsSet(key, value) {
  try { localStorage.setItem(key, value) } catch { /* ignorieren */ }
}

export function abvLabel(abv) {
  if (abv === null || abv === undefined || abv === '') return null
  const a = Number(abv)
  if (a <= 0.5) return 'Alkoholfrei'
  if (a < 46) return 'Standard'
  if (a < 56.5) return 'High Proof'
  if (a <= 57.5) return 'Navy Strength'
  if (a < 75) return 'Overproof'
  if (a < 76) return '151'
  return 'Ultra High Proof'
}

export function parseSize(q) {
  if (!q) return null
  const m = String(q).toLowerCase().replace(',', '.').match(/([\d.]+)\s*(ml|cl|l)\b/)
  if (!m) return null
  const v = parseFloat(m[1])
  return Math.round(m[2] === 'ml' ? v : m[2] === 'cl' ? v * 10 : v * 1000)
}

/* ---------- Barcodes ---------- */

export function digitsOnly(s) {
  return String(s || '').replace(/\D/g, '')
}

// Prüfziffer für EAN-8, UPC-A (12), EAN-13 (gleiches Verfahren)
export function checkDigitOk(code) {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$/.test(code)) return false
  const d = code.split('').map(Number)
  const check = d.pop()
  let sum = 0
  for (let i = d.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += d[i] * w
  return (10 - (sum % 10)) % 10 === check
}

// UPC-A (12 Ziffern) und EAN-13 mit führender Null sind derselbe Code
export function codeVariants(code) {
  const c = digitsOnly(code)
  const out = [c]
  if (c.length === 12) out.push('0' + c)
  if (c.length === 13 && c[0] === '0') out.push(c.slice(1))
  return out
}

export function codeWarning(code) {
  const c = digitsOnly(code)
  if (![8, 12, 13].includes(c.length)) {
    return `Der Code hat ${c.length} Ziffern – gültige Barcodes haben 8, 12 oder 13. Bitte prüfen.`
  }
  if ((c.length === 12 || c.length === 13) && !checkDigitOk(c)) {
    return 'Die Prüfziffer des Codes stimmt nicht – möglicherweise falsch gelesen. Bitte prüfen.'
  }
  return ''
}

/* ---------- Open Food Facts ---------- */

const CATEGORY_RULES = [
  [/(^|-)(rums?|rhums?)$/, 'Rum'],
  [/whisk(e)?y|whiskies|whiskeys/, 'Whisky/Whiskey'],
  [/^gins?$|-gins?$/, 'Gin'],
  [/vodka/, 'Wodka'],
  [/tequila|mezcal/, 'Tequila/Mezcal'],
  [/cognac|brandy|brandies|armagnac|calvados|pisco|grappa/, 'Cognac/Brandy/Armagnac'],
  [/vermouth|vermut/, 'Wermut/Vermouth'],
  [/bitter|aperitif|amaro/, 'Aperitif/Bitter'],
  [/liqueur/, 'Likör'],
]

export function mainCategoryFromTags(tags, mains) {
  for (const raw of tags || []) {
    const t = String(raw).replace(/^[a-z]{2}:/, '')
    for (const [re, name] of CATEGORY_RULES) {
      if (re.test(t)) {
        const hit = mains.find(m => m.name === name)
        if (hit) return hit.id
      }
    }
  }
  return ''
}

// Kostenlose offene Datenbanken, der Reihe nach abgefragt: erst Lebensmittel, dann allgemeine Produkte
const FACT_SOURCES = [
  ['Open Food Facts', 'world.openfoodfacts.org'],
  ['Open Products Facts', 'world.openproductsfacts.org'],
]

export async function lookupBarcode(variants, mains) {
  for (const [source, host] of FACT_SOURCES) {
    for (const v of variants) {
      try {
        const url = `https://${host}/api/v2/product/${encodeURIComponent(v)}.json?fields=product_name,brands,quantity,categories_tags,nutriments`
        const r = await fetch(url, typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(7000) } : undefined)
        const j = await r.json()
        if (j.status !== 1 || !j.product) continue
        const p = j.product
        const n = p.nutriments || {}
        const abvRaw = [n.alcohol, n.alcohol_100g, n.alcohol_value].find(x => typeof x === 'number' && x > 0)
        const out = {
          brand: (p.brands || '').split(',')[0].trim(),
          name: p.product_name || '',
          size_ml: parseSize(p.quantity),
          abv: abvRaw ?? null,
          mainId: mainCategoryFromTags(p.categories_tags, mains),
        }
        const got = []
        if (out.brand) got.push('Marke')
        if (out.name) got.push('Name')
        if (out.size_ml) got.push('Größe')
        if (out.abv !== null) got.push('Alkoholgehalt')
        if (out.mainId) got.push('Kategorie')
        if (got.length > 0) return { ...out, got, source }
      } catch { /* nächste Variante oder Quelle */ }
    }
  }
  return null
}

/* ---------- Bilder verkleinern ---------- */

export function resizeImage(file, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const w = Math.max(1, Math.round(img.width * scale))
      const h = Math.max(1, Math.round(img.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      canvas.getContext('2d').drawImage(img, 0, 0, w, h)
      URL.revokeObjectURL(url)
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Bild konnte nicht umgewandelt werden'))), 'image/jpeg', quality)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Bild konnte nicht gelesen werden'))
    }
    img.src = url
  })
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1])
    r.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'))
    r.readAsDataURL(blob)
  })
}

// Bildpfade, die von anderen Einträgen (außer den genannten) noch genutzt werden
export function pathsInUse(bottles, exceptIds) {
  const skip = new Set(exceptIds)
  const used = new Set()
  for (const x of bottles) {
    if (skip.has(x.id)) continue
    for (const p of [x.image_front, x.image_back, x.image_side, x.image_thumb]) if (p) used.add(p)
  }
  return used
}
