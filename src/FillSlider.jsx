// Füllstand-Regler (U39): 5-%-Schritte von 5 bis 100 % plus Schnellwahlen.
// Gelb markiert (guess), wenn der Wert ein KI-Vorschlag ist.
const QUICK = [100, 90, 75, 50, 25, 10]

export const FILL_STEPS = Array.from({ length: 20 }, (_, i) => 100 - i * 5)   // 100, 95, … 5

// Auf die nächste 5-%-Stufe (5–100) runden; ungültig → null
export function snapFill(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return Math.min(100, Math.max(5, Math.round(n / 5) * 5))
}

export default function FillSlider({ value, onChange, guess = false, disabled = false }) {
  const v = Number.isFinite(Number(value)) ? Number(value) : 100
  const shown = Math.min(100, Math.max(5, v))
  return (
    <div className={'fill-slider' + (guess ? ' guess' : '')}>
      <div className="fs-top">
        <b className="fs-val">{v} %</b>
        {guess && <small className="fs-guess">KI-Vorschlag</small>}
      </div>
      <input type="range" className="fs-range" min={5} max={100} step={5} value={shown} disabled={disabled}
        aria-label="Füllstand in Prozent" onChange={e => onChange(Number(e.target.value))} />
      <div className="fs-quick">
        {QUICK.map(q => (
          <button key={q} type="button" className={v === q ? 'on' : ''} disabled={disabled} onClick={() => onChange(q)}>{q}</button>
        ))}
      </div>
    </div>
  )
}
