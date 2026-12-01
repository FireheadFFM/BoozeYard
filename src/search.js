/* Schlaue Suche: Schreibweisen glätten, Begriffsgruppen, Tippfehler.
   Reine Funktionen ohne React, damit sie testbar sind. */

// Klein, ohne Akzente/Umlaute-Punkte, ß -> ss
export const fold = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '')
// Nur Buchstaben und Ziffern: "O.F.T.D." -> "oftd", "Maker's" -> "makers", "Curaçao" -> "curacao"
export const compact = s => fold(s).replace(/[^a-z0-9]/g, '')
const words = s => fold(s).split(/[^a-z0-9]+/).filter(Boolean)

// ae/oe/ue -> a/o/u (nur für die Suchwörter: "orangenlikoer" soll wie "Orangenlikör" wirken)
const umlautless = s => s.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')

/* ---------- Begriffsgruppen ----------
   t = Suchwörter, die die Gruppe auslösen (ohne Umlaute/Akzente, nur Buchstaben und Ziffern;
       ab 5 Zeichen reicht auch der Anfang, damit es beim Tippen schon greift)
   x = Begriffe, die zusätzlich gesucht werden
   Neue Gruppen einfach ergänzen. */
export const GROUPS = [
  { t: ['orangenlikor', 'orangenliqueur', 'orangeliqueur', 'orangenlikor'],
    x: ['curacao', 'triplesec', 'cointreau', 'grandmarnier', 'orange', 'shrub', 'mandarine'] },
  { t: ['obstbrand', 'obstbrande', 'obstler', 'obstschnaps', 'eaudevie'],
    x: ['obstbrand', 'kirsch', 'kirschwasser', 'slivovitz', 'zwetschge', 'williams', 'himbeergeist', 'obstler', 'apfelbrand', 'marille', 'aprikose', 'mirabelle', 'schlehe', 'eaudevie'] },
  { t: ['amaro', 'bitterlikor', 'bitter'],
    x: ['amaro', 'bitterlikor', 'bitter', 'aperitif', 'aperol', 'campari', 'averna', 'montenegro', 'fernet', 'cynar', 'nonino'] },
  { t: ['krauterlikor', 'kraeuterlikor', 'herbal'],
    x: ['krauter', 'chartreuse', 'benedictine', 'jagermeister', 'strega', 'galliano', 'becherovka', 'amaro'] },
  { t: ['whisky', 'whiskey'], x: ['whisky', 'whiskey', 'bourbon', 'scotch', 'rye', 'malt'] },
  { t: ['rhum', 'agricole'], x: ['rhum', 'rum', 'agricole'] },
  { t: ['wodka', 'vodka'], x: ['wodka', 'vodka'] },
  { t: ['wermut', 'vermouth', 'vermut'], x: ['wermut', 'vermouth', 'vermut'] },
  { t: ['brandy', 'weinbrand', 'branntwein'], x: ['brandy', 'weinbrand', 'cognac', 'armagnac', 'calvados', 'pisco', 'grappa'] },
  { t: ['agavenbrand', 'agave'], x: ['agave', 'tequila', 'mezcal', 'sotol'] },
  { t: ['sirup', 'syrup'], x: ['sirup', 'syrup', 'shrub', 'orgeat', 'grenadine', 'falernum'] },
  { t: ['bitters'], x: ['bitters', 'angostura', 'peychaud'] },
  { t: ['likor', 'liqueur'], x: ['likor', 'liqueur', 'creme'] },
  { t: ['anis', 'anisschnaps'], x: ['anis', 'pastis', 'absinth', 'ouzo', 'sambuca', 'pernod', 'arak', 'raki'] },
]

function groupTerms(nt) {
  const out = new Set()
  const variants = new Set([nt, umlautless(nt)])
  for (const g of GROUPS) {
    const hit = g.t.some(k => [...variants].some(v => k === v || (v.length >= 5 && k.startsWith(v))))
    if (hit) g.x.forEach(x => out.add(x))
  }
  return [...out]
}

/* ---------- Tippfehler ---------- */
// Editierabstand mit Buchstabendreher (Damerau/OSA), bricht früh ab
export function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const d = []
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; for (let j = 1; j <= b.length; j++) d[i][j] = i === 0 ? j : 0 }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

function fuzzyHit(nt, tokens) {
  if (nt.length < 5) return false
  const max = nt.length >= 9 ? 2 : 1
  for (const tk of tokens) {
    if (tk.length < 4) continue
    if (dist(nt, tk, max) <= max) return true
    // Wort wird noch getippt: Anfang des Worts vergleichen
    if (tk.length > nt.length && dist(nt, tk.slice(0, nt.length), max) <= max) return true
  }
  return false
}

/* ---------- Suche ----------
   prepare(fields) bereitet die Felder eines Eintrags einmal auf, matchPrepared prüft ihn. */
export function prepare(fields) {
  const parts = fields.filter(x => x !== null && x !== undefined && x !== '')
  return { c: parts.map(compact).join(''), tokens: parts.flatMap(words) }
}

// Gibt eine Prüffunktion für eine Suche zurück; alle Suchwörter müssen passen (UND)
export function makeMatcher(q) {
  const terms = String(q ?? '').split(/\s+/).map(compact).filter(Boolean)
  if (terms.length === 0) return null
  const prepared = terms.map(nt => ({ nt, alt: groupTerms(nt) }))
  return function match(p) {
    return prepared.every(({ nt, alt }) =>
      p.c.includes(nt) || alt.some(a => p.c.includes(a)) || fuzzyHit(nt, p.tokens))
  }
}

export function matchFields(q, fields) {
  const m = makeMatcher(q)
  return m ? m(prepare(fields)) : true
}

// Bekannte Produkte (eine Zeile je Produkt) zu einem Suchtext, für Vorschläge
export function searchList(q, items, fieldsOf, limit = 8) {
  const m = makeMatcher(q)
  if (!m) return []
  const out = []
  for (const it of items) {
    if (m(prepare(fieldsOf(it)))) { out.push(it); if (out.length >= limit) break }
  }
  return out
}
