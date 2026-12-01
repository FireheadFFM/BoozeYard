/* Vorschläge für "gleiches Produkt?" (Stufe 2 der Namenserkennung). Nur Vorschläge, bestätigt wird in der App. */
import { tidy, tidyTokens, productCore, brandCanon, isDifferentPair } from './utils'
import { dist } from './search'

// Eindeutige Produkte (ohne Größe/Alkohol) mit Anzahl der Einträge
export function distinctProducts(bottles) {
  const m = new Map()
  for (const b of bottles) {
    if (!b.brand && !b.name) continue
    const core = productCore(b.brand, b.name)
    let p = m.get(core)
    if (!p) { p = { core, brand: b.brand || '', name: b.name || '', n: 0 }; m.set(core, p) }
    p.n += 1
  }
  return [...m.values()]
}

const subsetOf = (a, b) => a.length > 0 && a.every(t => b.includes(t))

// Liefert Paare { kind: 'brand'|'product', a, b, aKey, bKey, why }
export function suggestPairs(bottles, extra = []) {
  const list = distinctProducts(bottles)
  const out = []
  const seen = new Set()
  const add = (kind, a, b, why) => {
    const aKey = kind === 'brand' ? tidy(a.brand) : `${tidy(a.brand)}|${tidy(a.name)}`
    const bKey = kind === 'brand' ? tidy(b.brand) : `${tidy(b.brand)}|${tidy(b.name)}`
    if (aKey === bKey) return
    if (isDifferentPair(kind, aKey, bKey)) return
    const id = `${kind}:${aKey < bKey ? aKey + '~' + bKey : bKey + '~' + aKey}`
    if (seen.has(id)) return
    seen.add(id)
    out.push({ id, kind, a, b, aKey, bKey, why })
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]
      const na = tidy(a.name), nb = tidy(b.name)
      const ba = tidyTokens(a.brand), bb = tidyTokens(b.brand)
      const sameBrand = brandCanon(a.brand) === brandCanon(b.brand)
      if (!sameBrand && na && na === nb && (na.length >= 8 || subsetOf(ba, bb) || subsetOf(bb, ba))) {
        add('brand', a, b, 'Gleicher Name, andere Marke')
      } else if (sameBrand && na !== nb) {
        const ta = tidyTokens(a.name), tb = tidyTokens(b.name)
        const near = Math.min(na.length, nb.length) >= 5 && dist(na, nb, na.length >= 9 ? 2 : 1) <= (na.length >= 9 ? 2 : 1)
        if (subsetOf(ta, tb) || subsetOf(tb, ta)) add('product', a, b, 'Name nur anders ausführlich')
        else if (near) add('product', a, b, 'Sehr ähnliche Schreibweise')
      }
    }
  }
  // Vorschläge der KI (Index-Paare aus distinctProducts), nur wenn noch nicht gleichgesetzt oder abgelehnt
  for (const e of extra) {
    const a = list[e.a], b = list[e.b]
    if (!a || !b || a.core === b.core) continue
    const sameName = tidy(a.name) === tidy(b.name)
    add(sameName ? 'brand' : 'product', a, b, e.reason || 'Von der KI vorgeschlagen')
  }
  return out
}

// Zeile für product_aliases
export function aliasRow(pair, same) {
  const lab = p => (pair.kind === 'brand' ? p.brand : `${p.brand} ${p.name}`.trim())
  return { kind: pair.kind, a_key: pair.aKey, b_key: pair.bKey, a_label: lab(pair.a), b_label: lab(pair.b), same }
}
