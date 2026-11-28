import { supabase } from './supabase'
import { productKey } from './utils'

// Teilt einen geschlossenen Stapel: n Flaschen wandern an einen anderen Ort, der Rest bleibt.
// Gibt es am Zielort schon einen geschlossenen Eintrag desselben Produkts, wird dort addiert,
// sonst entsteht ein neuer Eintrag (Angaben und Fotopfade werden kopiert).
export async function splitEntry(b, n, roomId, locId, bottles, names) {
  if (b.status !== 'closed') throw new Error('Nur geschlossene Flaschen lassen sich teilen.')
  if (!Number.isInteger(n) || n < 1 || n >= b.quantity) throw new Error(`Bitte eine Anzahl von 1 bis ${b.quantity - 1} wählen.`)
  if (!roomId) throw new Error('Bitte einen Zielraum wählen.')
  if (roomId === b.room_id && (locId || '') === (b.location_id || '')) throw new Error('Das ist schon der Ort dieses Eintrags.')

  const key = productKey(b)
  const target = bottles.find(x => x.id !== b.id && x.status === 'closed' && productKey(x) === key && x.room_id === roomId && (x.location_id || '') === (locId || ''))
  let targetId
  let created = false
  if (target) {
    const { error } = await supabase.from('bottles').update({ quantity: target.quantity + n }).eq('id', target.id)
    if (error) throw error
    targetId = target.id
  } else {
    const { id, created_at, updated_at, user_id, captured_at, ...copy } = b
    const { data, error } = await supabase.from('bottles').insert({ ...copy, room_id: roomId, location_id: locId || null, quantity: n, reorder: false }).select('id').single()
    if (error) throw error
    targetId = data.id
    created = true
  }

  const { error: e2 } = await supabase.from('bottles').update({ quantity: b.quantity - n }).eq('id', b.id)
  if (e2) {
    // Zielseite zurückdrehen, damit keine Flaschen doppelt zählen
    if (created) await supabase.from('bottles').delete().eq('id', targetId)
    else await supabase.from('bottles').update({ quantity: target.quantity }).eq('id', targetId)
    throw e2
  }

  await supabase.from('movements').insert({ bottle_id: b.id, type: 'adjustment', quantity: -n, notes: `Verschoben nach ${names.to}` })
  await supabase.from('movements').insert({ bottle_id: targetId, type: 'adjustment', quantity: n, notes: `Verschoben von ${names.from}` })
  return { targetId, created }
}
