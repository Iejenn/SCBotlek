import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

const OPEN = -104 // zo ver schuift de kaart open (ruimte voor de knop)

type Props = {
  children: ReactNode
  onDelete: () => void
  label?: string
}

// Veeg een kaart naar links om een rode "Verwijderen"-knop te tonen.
// Werkt met vinger én muis (pointer events). Verticaal scrollen blijft gewoon werken:
// pas als je duidelijk horizontaal beweegt, nemen we het over.
export default function SwipeToDelete({ children, onDelete, label = 'Verwijderen' }: Props) {
  const [x, setX] = useState(0)
  const [animate, setAnimate] = useState(false)
  const start = useRef<{ x: number; y: number; base: number } | null>(null)
  const dragging = useRef(false)
  const moved = useRef(false)

  function down(e: PointerEvent<HTMLDivElement>) {
    start.current = { x: e.clientX, y: e.clientY, base: x }
    dragging.current = false
    moved.current = false
    setAnimate(false)
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const s = start.current
    if (!s) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    // Pas beginnen als het duidelijk een horizontale veeg is
    if (!dragging.current) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return
      dragging.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    moved.current = true
    setX(Math.max(OPEN - 30, Math.min(0, s.base + dx)))
  }

  function up() {
    if (dragging.current) {
      setAnimate(true)
      setX((cur) => (cur < OPEN / 2 ? OPEN : 0)) // voorbij de helft: open laten staan
    }
    dragging.current = false
    start.current = null
  }

  return (
    <div className="swipe-row">
      <button
        type="button"
        className="swipe-action"
        tabIndex={x === OPEN ? 0 : -1}
        // alleen zichtbaar als de kaart (deels) opzij staat, anders schijnt de rand door de ronde hoek
        style={{ visibility: x < 0 ? 'visible' : 'hidden' }}
        onClick={() => {
          setAnimate(true)
          setX(0)
          onDelete()
        }}
      >
        🗑️ {label}
      </button>
      <div
        className={`swipe-content ${animate ? 'swipe-animate' : ''}`}
        style={{ transform: `translateX(${x}px)` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        // Links en plaatjes niet laten "verslepen" door de browser, dat breekt het vegen
        onDragStart={(e) => e.preventDefault()}
        // Na een veeg geen klik doorlaten (anders opent de kaart)
        onClickCapture={(e) => {
          if (moved.current) {
            e.preventDefault()
            e.stopPropagation()
            moved.current = false
          } else if (x !== 0) {
            // Tikken op een opengeschoven kaart sluit hem weer
            e.preventDefault()
            e.stopPropagation()
            setAnimate(true)
            setX(0)
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}
