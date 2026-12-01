import { useMemo, useState } from 'react'
import { productKey, isRumMain } from './utils'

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

export default function Pruefen({ bottles, cats, rooms, locations, onEdit }) {
  const [filter, setFilter] = useState('')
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
