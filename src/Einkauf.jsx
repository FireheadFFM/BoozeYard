import { useMemo, useState } from 'react'
import { supabase } from './supabase'
import { SHOPS, shopLink, productQuery } from './shops'
import { stockGroups, looseKey, aliasTerms, lsGet, lsSet } from './utils'
import { searchList } from './search'

const eur = n => (n === null || n === undefined ? '' : Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }))

const BottleIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#c8891a" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 2h4v4l2 3v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9l2-3z" /><path d="M8 13h8" />
  </svg>
)

export default function Einkauf({ bottles, wishlist = [], cats = [], thumbs = {}, reload }) {
  const [prices, setPrices] = useState({})   // id -> {loading, offers, note, error}
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)
  const [newItem, setNewItem] = useState('')
  const [newQty, setNewQty] = useState(1)
  const [editId, setEditId] = useState(null)
  const [ef, setEf] = useState({ brand: '', name: '', qty: '1', size: '', notes: '' })
  const [usOnly, setUsOnly] = useState(false)
  const [compact, setCompact] = useState(() => lsGet('buy_compact') === '1')
  const [openRows, setOpenRows] = useState(() => new Set())
  const [info, setInfo] = useState('')

  // Eine Zeile je Produkt (Marke, Name, Größe, Alkoholgehalt), nicht je Eintrag
  const items = useMemo(() => {
    const list = []
    for (const g of stockGroups(bottles).values()) {
      if (!g.reorder && !g.low) continue
      list.push({ g, b: g.rep, low: g.low, flagged: g.reorder, need: g.need, us: g.entries.some(x => x.is_us) })
    }
    return list.sort((x, y) => (x.b.brand + x.b.name).localeCompare(y.b.brand + y.b.name, 'de'))
  }, [bottles])

  const catById = useMemo(() => Object.fromEntries(cats.map(c => [c.id, c])), [cats])
  const groups = useMemo(() => [...stockGroups(bottles).values()], [bottles])
  // Etikett zu freien Einträgen: gleiche Marke+Name im Bestand (Größe nur, wenn beide sie kennen)
  const thumbByName = useMemo(() => {
    const m = new Map()
    for (const b of bottles) if (b.image_thumb) { const k = looseKey(b.brand, b.name); if (!m.has(k)) m.set(k, b.image_thumb) }
    return m
  }, [bottles])
  const thumbOfGroup = g => { const e = g.rep.image_thumb ? g.rep : g.entries.find(x => x.image_thumb); return e ? thumbs[e.image_thumb] : null }
  const thumbOfWish = w => thumbs[thumbByName.get(looseKey(w.brand, w.name))] || null

  // Vorschläge beim Tippen: bekannte Produkte aus dem Bestand (schlaue Suche)
  const suggestions = useMemo(() => {
    if (newItem.trim().length < 2) return []
    return searchList(newItem, groups, g => {
      const r = g.rep
      const sub = catById[r.category_id]
      const main = sub?.parent_id ? catById[sub.parent_id] : sub
      return [r.brand, r.name, r.size_ml, r.country, r.region, sub?.name, main?.name, r.sc_category, ...aliasTerms(r)]
    }, 6)
  }, [newItem, groups, catById])

  async function pickKnown(g) {
    setMsg(''); setInfo('')
    const label = `${g.rep.brand} ${g.rep.name}`.trim()
    if (g.reorder || g.low) { setInfo(`„${label}“ steht schon auf der Einkaufsliste.`); setNewItem(''); return }
    const { error } = await supabase.from('bottles').update({ reorder: true }).eq('id', g.rep.id)
    if (error) return setMsg('Fehler: ' + error.message)
    setNewItem(''); setNewQty(1)
    setInfo(`„${label}“ ist zum Nachkaufen vorgemerkt.`)
    reload()
  }

  async function toggleUsGroup(g, on) {
    const { error } = await supabase.from('bottles').update({ is_us: on }).in('id', g.entries.map(x => x.id))
    if (error) setMsg('Fehler: ' + error.message)
    else reload()
  }
  async function toggleUsWish(w) {
    const { error } = await supabase.from('wishlist').update({ is_us: !w.is_us }).eq('id', w.id)
    if (error) setMsg('Fehler: ' + error.message)
    else reload()
  }

  function toggleRow(key) {
    setOpenRows(cur => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n })
  }
  function setCompactMode(on) { setCompact(on); lsSet('buy_compact', on ? '1' : '0'); setOpenRows(new Set()) }

  async function clearFlag(g) {
    const ids = g.entries.filter(x => x.reorder).map(x => x.id)
    const { error } = await supabase.from('bottles').update({ reorder: false }).in('id', ids)
    if (error) setMsg('Fehler: ' + error.message)
    else reload()
  }

  async function dropLow(g) {
    const { error } = await supabase.from('bottles').update({ min_stock: 0, reorder: false }).in('id', g.entries.map(x => x.id))
    if (error) setMsg('Fehler: ' + error.message)
    else reload()
  }

  async function addItem() {
    const name = newItem.trim()
    if (!name) return
    const { error } = await supabase.from('wishlist').insert({ brand: '', name, quantity: Math.max(1, parseInt(newQty, 10) || 1) })
    if (error) return setMsg('Fehler: ' + error.message)
    setNewItem(''); setNewQty(1); setMsg(''); setInfo('')
    reload()
  }

  function startEdit(w) {
    setEditId(w.id)
    setEf({ brand: w.brand || '', name: w.name || '', qty: String(w.quantity || 1), size: w.size_ml ? String(w.size_ml) : '', notes: w.notes || '' })
  }
  async function saveEdit(w) {
    const name = ef.name.trim()
    if (!name) return setMsg('Der Name darf nicht leer sein.')
    const size = parseInt(ef.size, 10)
    const { error } = await supabase.from('wishlist').update({
      brand: ef.brand.trim(), name, quantity: Math.max(1, parseInt(ef.qty, 10) || 1), size_ml: size > 0 ? size : null, notes: ef.notes.trim() || null,
    }).eq('id', w.id)
    if (error) return setMsg('Fehler: ' + error.message)
    setEditId(null); setMsg('')
    reload()
  }

  async function removeItem(w) {
    const { error } = await supabase.from('wishlist').delete().eq('id', w.id)
    if (error) setMsg('Fehler: ' + error.message)
    else reload()
  }

  async function searchPrices(b, queryOverride) {
    setPrices(p => ({ ...p, [b.id]: { loading: true } }))
    const { data, error } = await supabase.functions.invoke('shop-prices', {
      body: { product: queryOverride || productQuery(b), abv: b.abv, shops: SHOPS.map(s => ({ name: s.name, domain: s.domain })) },
    })
    if (error) {
      let detail = error.message
      try { const j = await error.context.json(); if (j?.error) detail = j.error } catch { /* ignorieren */ }
      setPrices(p => ({ ...p, [b.id]: { error: detail } }))
      return
    }
    setPrices(p => ({ ...p, [b.id]: { offers: data.offers || [], note: data.note, at: new Date() } }))
  }

  // Zeilen der Liste: erst freie Wünsche, dann Produkte aus dem Bestand; Filter "USA" wirkt auf beide
  const rows = useMemo(() => {
    const ws = wishlist.filter(w => !usOnly || w.is_us).map(w => {
      const label = `${w.brand || ''} ${w.name}`.trim()
      return { key: 'w' + w.id, kind: 'w', w, label, size: w.size_ml, qty: w.quantity || 1, us: !!w.is_us }
    })
    const gs = items.filter(it => !usOnly || it.us).map(it => ({
      key: it.g.key, kind: 'g', ...it, label: `${it.b.brand} ${it.b.name}`.trim(), size: it.b.size_ml, qty: it.need,
    }))
    return [...ws, ...gs]
  }, [wishlist, items, usOnly])

  async function copyList() {
    const text = rows.map(r => `${r.qty}× ${r.label}${r.size ? ` (${r.size} ml)` : ''}${r.us ? ' (USA)' : ''}`).join('\n')
    try {
      if (navigator.share) await navigator.share({ title: usOnly ? 'Einkaufsliste USA' : 'Einkaufsliste', text })
      else { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800) }
    } catch { /* abgebrochen */ }
  }

  const top = SHOPS.filter(s => s.top)
  const more = SHOPS.filter(s => !s.top)
  const total = items.length + wishlist.length

  function shopParts(q, pr) {
    return (
      <>
        <div className="shop-row full">
          {top.map(s => <a key={s.id} className="shop top" href={shopLink(s, q)} target="_blank" rel="noopener noreferrer">{s.name}</a>)}
        </div>
        <details className="full more-shops">
          <summary>Weitere Shops</summary>
          <div className="shop-row">
            {more.map(s => <a key={s.id} className="shop" href={shopLink(s, q)} target="_blank" rel="noopener noreferrer">{s.name}</a>)}
          </div>
        </details>
        {pr?.offers && (
          <div className="offers full">
            {pr.offers.length === 0 && <div className="hint">{pr.note || 'Keine Preise gefunden.'}</div>}
            {pr.offers.map((o, i) => (
              <div key={i} className="offer">
                <span>{o.url ? <a href={o.url} target="_blank" rel="noopener noreferrer">{o.shop}</a> : o.shop}{o.note ? <small> · {o.note}</small> : null}</span>
                <b>{eur(o.price_eur)}</b>
              </div>
            ))}
            {pr.offers.length > 0 && <div className="hint">Stand {pr.at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr, per KI-Websuche ermittelt. Bitte vor dem Kauf im Shop prüfen.</div>}
          </div>
        )}
        {pr?.error && <div className="msg error full">{pr.error}</div>}
      </>
    )
  }

  function renderCard(r) {
    if (r.kind === 'w') {
      const w = r.w
      const q = `${r.label}${w.size_ml ? ` ${w.size_ml} ml` : ''}`
      const pr = prices['w' + w.id]
      const thumb = thumbOfWish(w)
      return (
        <div key={r.key} className="card buy">
          <div className={'card-icon' + (thumb ? ' has-thumb' : '')}>{thumb ? <img className="thumb" src={thumb} alt="" loading="lazy" /> : <BottleIcon />}</div>
          <div className="card-info">
            <h3>{r.label}</h3>
            <p>{r.qty}× kaufen{w.notes ? ` · ${w.notes}` : ''}</p>
            <div className="tags">
              <span className="tag">Neues Produkt</span>
              {w.is_us && <span className="tag us">USA</span>}
              <button type="button" className={'tag tag-btn' + (w.is_us ? ' on' : '')} onClick={() => toggleUsWish(w)}>{w.is_us ? 'USA ✓' : '+ USA'}</button>
            </div>
          </div>
          {editId === w.id && (
            <div className="buy-edit full">
              <label>Marke<input value={ef.brand} onChange={e => setEf({ ...ef, brand: e.target.value })} placeholder="optional" /></label>
              <label>Name<input value={ef.name} onChange={e => setEf({ ...ef, name: e.target.value })} /></label>
              <div className="buy-edit-row">
                <label>Menge<input type="number" min="1" value={ef.qty} onChange={e => setEf({ ...ef, qty: e.target.value })} /></label>
                <label>Größe (ml)<input type="number" min="0" value={ef.size} onChange={e => setEf({ ...ef, size: e.target.value })} placeholder="optional" /></label>
              </div>
              <label>Notiz<input value={ef.notes} onChange={e => setEf({ ...ef, notes: e.target.value })} placeholder="optional" /></label>
              <div className="actions">
                <button onClick={() => saveEdit(w)}>Speichern</button>
                <button className="ghost" onClick={() => { setEditId(null); setMsg('') }}>Abbrechen</button>
              </div>
            </div>
          )}
          {editId !== w.id && shopParts(q, pr)}
          {editId !== w.id && (
            <div className="actions full">
              <button onClick={() => searchPrices({ id: 'w' + w.id }, q)} disabled={pr?.loading}>{pr?.loading ? 'Sucht Preise…' : 'Preise suchen (KI)'}</button>
              <button className="ghost" onClick={() => startEdit(w)}>Bearbeiten</button>
              <button className="ghost" onClick={() => removeItem(w)}>Entfernen</button>
            </div>
          )}
        </div>
      )
    }
    const { g, b, low, flagged, need, us } = r
    const q = productQuery(b)
    const pr = prices[b.id]
    const thumb = thumbOfGroup(g)
    return (
      <div key={r.key} className="card buy">
        <div className={'card-icon' + (thumb ? ' has-thumb' : '')}>{thumb ? <img className="thumb" src={thumb} alt="" loading="lazy" /> : <BottleIcon />}</div>
        <div className="card-info">
          <h3>{b.brand} {b.name}</h3>
          <p>
            {b.size_ml} ml{b.abv ? ` · ${b.abv} %` : ''} · {need}× kaufen
            {b.last_price !== null && b.last_price !== undefined ? ` · zuletzt ${eur(b.last_price)}` : ''}
          </p>
          <div className="tags">
            {flagged && <span className="tag warn">Vorgemerkt</span>}
            {low && <span className="tag warn">Mindestbestand {g.closed}/{g.min}{g.open > 0 ? ` · ${g.open} offen` : ''}</span>}
            {us && <span className="tag us">USA</span>}
            <button type="button" className={'tag tag-btn' + (us ? ' on' : '')} onClick={() => toggleUsGroup(g, !us)}>{us ? 'USA ✓' : '+ USA'}</button>
          </div>
        </div>
        {shopParts(q, pr)}
        <div className="actions full">
          <button onClick={() => searchPrices(b)} disabled={pr?.loading}>{pr?.loading ? 'Sucht Preise…' : 'Preise suchen (KI)'}</button>
          {flagged && !low && <button className="ghost" onClick={() => clearFlag(g)}>Entfernen</button>}
          {low && <button className="ghost" onClick={() => dropLow(g)}>Nicht mehr nachkaufen</button>}
        </div>
        {low && <div className="hint full">Gezählt werden die geschlossenen Flaschen aller Einträge dieses Produkts. Verschwindet, sobald der Bestand wieder reicht (Lieferung erfassen). „Nicht mehr nachkaufen“ setzt den Mindestbestand auf 0.</div>}
      </div>
    )
  }

  return (
    <div>
      <div className="list-head">
        <div className="count">{rows.length}{usOnly ? ` von ${total}` : ''} Artikel auf der Einkaufsliste</div>
        {rows.length > 0 && <button className="mini" onClick={copyList}>{copied ? 'Kopiert' : usOnly ? 'USA-Liste teilen' : 'Liste teilen'}</button>}
      </div>
      <div className="buy-tools">
        <button type="button" className={'us-filter' + (usOnly ? ' on' : '')} onClick={() => setUsOnly(v => !v)} aria-pressed={usOnly}>USA</button>
        <div className="buy-view" role="group" aria-label="Ansicht">
          <button type="button" className={!compact ? 'on' : ''} onClick={() => setCompactMode(false)}>Mit Bildern</button>
          <button type="button" className={compact ? 'on' : ''} onClick={() => setCompactMode(true)}>Kompakt</button>
        </div>
      </div>
      {msg && <div className="msg error">{msg}</div>}
      {info && <div className="msg">{info}</div>}
      <div className="inline-add add-free">
        <input placeholder="Produkt suchen oder neu eintragen, z. B. Rittenhouse Rye" value={newItem} onChange={e => { setNewItem(e.target.value); setInfo('') }} onKeyDown={e => e.key === 'Enter' && addItem()} />
        <input className="qty" type="number" min="1" value={newQty} onChange={e => setNewQty(e.target.value)} aria-label="Menge (für neue Produkte)" />
        <button onClick={addItem}>Hinzufügen</button>
      </div>
      {suggestions.length > 0 && (
        <div className="buy-sugg">
          <div className="hint">Schon im Bestand – antippen zum Nachkaufen:</div>
          {suggestions.map(g => {
            const r = g.rep
            const where = [...new Set(g.entries.filter(x => x.status !== 'empty').map(x => x.room_id))].length
            const state = [g.closed > 0 ? `${g.closed}× zu` : '', g.open > 0 ? `${g.open}× offen` : '', g.closed === 0 && g.open === 0 ? 'leer' : ''].filter(Boolean).join(', ')
            const on = g.reorder || g.low
            return (
              <button key={g.key} type="button" className="buy-sugg-row" onClick={() => pickKnown(g)}>
                <span className="s-name">{r.brand} {r.name}{r.size_ml ? ` · ${r.size_ml} ml` : ''}{g.entries.some(x => x.is_us) ? ' · USA' : ''}</span>
                <span className="s-sub">{state}{where > 1 ? ` · ${where} Räume` : ''}</span>
                <span className="s-act">{on ? 'schon auf der Liste' : 'Nachkaufen'}</span>
              </button>
            )
          })}
        </div>
      )}
      {rows.length === 0 && (
        <div className="empty">{usOnly && total > 0
          ? 'Nichts mit USA-Flag auf der Einkaufsliste.'
          : 'Nichts zum Nachkaufen. Bei einer Flasche „Nachkaufen“ antippen, einen Mindestbestand setzen oder oben ein Produkt suchen oder neu eintragen.'}</div>
      )}
      {compact
        ? rows.map(r => {
            const open = openRows.has(r.key)
            return (
              <div key={r.key} className="buy-compact">
                <button type="button" className={'buy-row' + (open ? ' open' : '')} onClick={() => toggleRow(r.key)} aria-expanded={open}>
                  <b className="b-qty">{r.qty}×</b>
                  <span className="b-name">{r.label}{r.size ? ` · ${r.size} ml` : ''}</span>
                  {r.us && <span className="tag us">USA</span>}
                  <span className="b-arrow">{open ? '▲' : '▼'}</span>
                </button>
                {open && renderCard(r)}
              </div>
            )
          })
        : rows.map(renderCard)}
    </div>
  )
}
