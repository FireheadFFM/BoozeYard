import { useMemo, useState } from 'react'
import { productKey, isRumMain, setAliases } from './utils'
import { supabase } from './supabase'
import { fetchAll } from './utils'
import { suggestPairs, distinctProducts, aliasRow } from './aliases'

// Datenqualität: findet Einträge mit fehlenden oder ungenauen Angaben
const CHECKS = [
  ['sonstige', 'Kategorie „Sonstige“ / ohne Unterkategorie'],
  ['abv', 'Alkoholgehalt fehlt'],
  ['country', 'Herkunftsland fehlt'],
  ['photo', 'Foto Vorderseite fehlt'],
  ['place', 'Ort fehlt'],
  ['dup', 'Mögliche Dublette (gleiches Produkt, gleicher Ort)'],
  ['odd', 'Auffälliger Wert (Alkohol / Größe)'],
  ['sc', 'Rum ohne Smuggler\'s-Cove-Kategorie'],
]
const norm = s => String(s || '').trim().toLowerCase()

export default function Pruefen({ bottles, cats, rooms, locations, onEdit, reload }) {
  const [filter, setFilter] = useState('')
  const [aiPairs, setAiPairs] = useState([])
  const [aiBusy, setAiBusy] = useState(false)
  const [pairMsg, setPairMsg] = useState('')
  const [skipIds, setSkipIds] = useState([])
  const [limit, setLimit] = useState(50)

  const rows = useMemo(() => {
    const catById = Object.fromEntries(cats.map(c => [c.id, c]))
    const roomById = Object.fromEntries(rooms.map(r => [r.id, r]))
    const locById = Object.fromEntries(locations.map(l => [l.id, l]))
    const live = bottles.filter(b => b.status !== 'empty')
    const dupCount = new Map()
    for (const b of live) {
      const k = `${productKey(b)}|${b.room_id || ''}|${b.location_id || ''}|${b.status}`
      dupCount.set(k, (dupCount.get(k) || 0) + 1)
    }
    const out = []
    for (const b of live) {
      const sub = catById[b.category_id]
      const main = sub?.parent_id ? catById[sub.parent_id] : sub
      const probs = []
      if (!sub || !sub.parent_id || /sonstig/.test(norm(sub.name))) probs.push('sonstige')
      const needAbv = sub ? sub.abv_required !== false && main?.abv_required !== false : true
      if (needAbv && (b.abv === null || b.abv === undefined)) probs.push('abv')
      if (needAbv && !norm(b.country)) probs.push('country')
      if (isRumMain(main?.name) && !b.sc_category) probs.push('sc')
      if (!b.image_front) probs.push('photo')
      if (!b.room_id || !b.location_id) probs.push('place')
      if (dupCount.get(`${productKey(b)}|${b.room_id || ''}|${b.location_id || ''}|${b.status}`) > 1) probs.push('dup')
      const abv = b.abv === null || b.abv === undefined ? null : Number(b.abv)
      if ((abv !== null && (abv > 80 || (needAbv && abv > 0 && abv < 5))) || b.size_ml < 20 || b.size_ml > 5000) probs.push('odd')
      if (probs.length) {
        out.push({
          b, probs,
          cat: [main?.name, sub && sub.id !== main?.id ? sub.name : null].filter(Boolean).join(' · ') || 'Keine Kategorie',
          place: [roomById[b.room_id]?.name, locById[b.location_id]?.name].filter(Boolean).join(' › ') || 'ohne Ort',
        })
      }
    }
    out.sort((x, y) => y.probs.length - x.probs.length || `${x.b.brand} ${x.b.name}`.localeCompare(`${y.b.brand} ${y.b.name}`, 'de'))
    return out
  }, [bottles, cats, rooms, locations])

  const pairs = useMemo(() => suggestPairs(bottles, aiPairs).filter(p => !skipIds.includes(p.id)), [bottles, aiPairs, skipIds])

  async function answer(pair, same) {
    setPairMsg('')
    const { error } = await supabase.from('product_aliases').insert(aliasRow(pair, same))
    if (error) { setPairMsg('Konnte nicht gespeichert werden: ' + error.message + ' (Datenbank-Update 14 ausgeführt?)'); return }
    const res = await fetchAll(() => supabase.from('product_aliases').select('*').order('created_at').order('id'))
    setAliases(res.error ? [] : (res.data || []))
    setSkipIds(s => [...s, pair.id])
    if (reload) await reload()
  }

  async function askAi() {
    setAiBusy(true); setPairMsg('')
    const list = distinctProducts(bottles)
    if (list.length > 400) { setAiBusy(false); setPairMsg('Zu viele Produkte für einen Durchlauf.'); return }
    const { data, error } = await supabase.functions.invoke('match-products', { body: { products: list.map((p, i) => ({ i, brand: p.brand, name: p.name })) } })
    setAiBusy(false)
    if (error || data?.error) { setPairMsg('KI-Abgleich nicht möglich: ' + (data?.error || error.message)); return }
    const found = Array.isArray(data?.pairs) ? data.pairs : []
    setAiPairs(found)
    setPairMsg(found.length ? `Die KI hat ${found.length} mögliche Paare gefunden.` : 'Die KI hat keine weiteren Paare gefunden.')
  }

  const counts = Object.fromEntries(CHECKS.map(([k]) => [k, rows.filter(r => r.probs.includes(k)).length]))
  const shown = filter ? rows.filter(r => r.probs.includes(filter)) : rows
  const label = Object.fromEntries(CHECKS.map(([k, l]) => [k, l]))
  const short = { sonstige: 'Kategorie ungenau', abv: 'ohne Alkohol %', country: 'ohne Land', photo: 'ohne Foto', place: 'ohne Ort', dup: 'Dublette?', odd: 'auffälliger Wert', sc: 'ohne SC-Kategorie' }

  return (
    <div className="panel pruefen">
      <p className="hint">
        {rows.length === 0
          ? 'Alles in Ordnung: bei keinem geschlossenen oder offenen Eintrag fehlt etwas Wichtiges.'
          : `${rows.length} von ${bottles.filter(b => b.status !== 'empty').length} Einträgen haben eine Auffälligkeit. Leere Flaschen werden nicht geprüft. Tippe auf einen Zähler, um zu filtern, und auf einen Eintrag, um ihn zu bearbeiten.`}
      </p>
      <div className="pf-pairs">
        <h4>Gleiche Produkte? {pairs.length > 0 && `(${pairs.length})`}</h4>
        <p className="hint">Wenn zwei Schreibweisen dasselbe Produkt meinen (z. B. Plantation und Planteray), gleichsetzen: Die App behandelt sie dann in Suche, Produktkarten, Einkauf und Chat als ein Produkt. Deine Einträge bleiben unverändert.</p>
        {pairs.slice(0, 8).map(p => (
          <div key={p.id} className="pf-pair">
            <div><b>{p.a.brand} {p.a.name}</b> <span className="pf-sub">({p.a.n}×)</span></div>
            <div><b>{p.b.brand} {p.b.name}</b> <span className="pf-sub">({p.b.n}×)</span></div>
            <div className="pf-sub">{p.why}{p.kind === 'brand' ? ' · gilt für die ganze Marke' : ''}</div>
            <div className="pf-pair-btns">
              <button type="button" className="scan-btn" onClick={() => answer(p, true)}>Dasselbe</button>
              <button type="button" className="scan-btn secondary" onClick={() => answer(p, false)}>Verschieden</button>
            </div>
          </div>
        ))}
        {pairs.length > 8 && <p className="hint">{pairs.length - 8} weitere Vorschläge folgen, sobald du diese beantwortet hast.</p>}
        {pairs.length === 0 && <p className="hint">Keine offenen Vorschläge.</p>}
        <button type="button" className="scan-btn secondary" disabled={aiBusy} onClick={askAi}>{aiBusy ? 'KI prüft …' : 'Mit KI nach weiteren Paaren suchen'}</button>
        {pairMsg && <p className="hint">{pairMsg}</p>}
      </div>
      <div className="pf-chips">
        <button type="button" className={'pf-chip' + (filter === '' ? ' on' : '')} onClick={() => { setFilter(''); setLimit(50) }}>Alle ({rows.length})</button>
        {CHECKS.map(([k]) => (
          <button key={k} type="button" disabled={counts[k] === 0} className={'pf-chip' + (filter === k ? ' on' : '')} onClick={() => { setFilter(filter === k ? '' : k); setLimit(50) }}>
            {short[k]} ({counts[k]})
          </button>
        ))}
      </div>
      {filter && <p className="hint">{label[filter]}</p>}
      {shown.slice(0, limit).map(r => (
        <button key={r.b.id} type="button" className="pf-row" onClick={() => onEdit(r.b.id)}>
          <b>{r.b.brand} {r.b.name}</b>
          <span className="pf-sub">{r.cat} · {r.place}{r.b.quantity > 1 ? ` · ×${r.b.quantity}` : ''}</span>
          <span className="pf-tags">{r.probs.map(p => <span key={p} className="tag warn">{short[p]}</span>)}</span>
        </button>
      ))}
      {shown.length > limit && (
        <button type="button" className="scan-btn secondary more-btn" onClick={() => setLimit(l => l + 50)}>Mehr anzeigen ({shown.length - limit} weitere)</button>
      )}
    </div>
  )
}
