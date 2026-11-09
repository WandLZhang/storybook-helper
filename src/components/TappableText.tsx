import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { TONE_COLORS, isCjk, lookupAt } from '../services/dict'
import type { Lookup } from '../services/dict'

/** Hold this long on a character to look it up. A plain tap belongs to page turning. */
const LONG_PRESS_MS = 400
/** A finger that drifts further than this is swiping or scrolling, not holding. */
const MOVE_TOLERANCE_PX = 10

/**
 * Renders the page text with every character long-pressable, and pops the word's reading and gloss.
 *
 * Long-press rather than tap: a tap on the left or right half of the page turns it, and the text is
 * sized to fill the page, so almost every tap lands on a character. `onConsume` tells the reader that
 * this touch was spent on the dictionary, so lifting the finger doesn't also turn the page. While a
 * definition is showing, the next touch anywhere just closes it.
 *
 * One <span> per character rather than caret hit-testing: at this font size a character is a big
 * target, and per-character spans mean no dead zones between them. That was the fix in
 * lockscreen-translate after taps kept missing.
 */
export function TappableText({
  text,
  className,
  onConsume,
}: {
  text: string
  className?: string
  onConsume?: () => void
}) {
  const [hit, setHit] = useState<{ lk: Lookup; x: number; y: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const press = useRef<{ timer: number; x: number; y: number } | null>(null)

  async function lookUp(el: HTMLElement, flatIndex: number) {
    const rect = el.getBoundingClientRect()
    setBusy(true)
    try {
      const lk = await lookupAt(text, flatIndex)
      if (lk) setHit({ lk, x: rect.left + rect.width / 2, y: rect.top })
    } finally {
      setBusy(false)
    }
  }

  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }

  function onPointerDown(e: React.PointerEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-idx]')
    if (!el) return
    cancelPress()
    const idx = Number(el.dataset.idx)
    press.current = {
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        press.current = null
        onConsume?.()
        if (navigator.vibrate) navigator.vibrate(12)
        lookUp(el, idx)
      }, LONG_PRESS_MS),
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const p = press.current
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE_PX) cancelPress()
  }

  // Any touch while a definition is showing closes it and does nothing else. Capture phase, so it
  // runs before the reader sees the touch.
  useEffect(() => {
    if (!hit) return
    const close = () => {
      setHit(null)
      onConsume?.()
    }
    window.addEventListener('pointerdown', close, { capture: true })
    return () => window.removeEventListener('pointerdown', close, { capture: true })
  }, [hit, onConsume])

  useEffect(() => cancelPress, [])

  // Absolute offsets into the whole page string, so forward-maximum-match can read across a line
  // break. Computed up front rather than with a counter during render: split('\n') discards a
  // character that still occupies an index, and a running counter silently drifts by one line.
  const lines: { text: string; start: number }[] = []
  let at = 0
  for (const line of text.split('\n')) {
    lines.push({ text: line, start: at })
    at += line.length + 1 // + the newline split() removed
  }

  return (
    <>
      <div
        className={className}
        style={{ WebkitTouchCallout: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        // Android fires contextmenu on a long press; the press is ours.
        onContextMenu={(e) => e.preventDefault()}
      >
        {lines.map((line, li) => (
          <p key={li} className={line.text.trim() ? 'mb-[0.45em]' : 'h-[0.3em]'}>
            {[...line.text].map((ch, ci) => {
              const idx = line.start + ci
              if (!isCjk(ch)) return <span key={idx}>{ch}</span>
              return (
                <span key={idx} data-idx={idx}>
                  {ch}
                </span>
              )
            })}
          </p>
        ))}
      </div>

      <AnimatePresence>
        {hit && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full rounded-2xl border border-white/10 bg-neutral-900/95 px-4 py-3 shadow-2xl backdrop-blur"
            style={{ left: hit.x, top: hit.y - 10, maxWidth: 'min(88vw, 30rem)' }}
          >
            <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              {hit.lk.reading.syllables.map((s, i) => (
                <span key={i} className="text-lg font-medium" style={{ color: TONE_COLORS[s.tone] }}>
                  {s.text}
                </span>
              ))}
            </div>
            <div className="text-2xl text-white">{hit.lk.word}</div>
            {hit.lk.def && <div className="mt-1 text-sm leading-snug text-neutral-400">{hit.lk.def}</div>}
            {hit.lk.reading.isMandarinFallback && (
              <div className="mt-1.5 text-[11px] uppercase tracking-wide text-amber-400/90">
                Mandarin pinyin — no jyutping in the dictionary
              </div>
            )}
            {hit.lk.reading.composed && (
              <div className="mt-1.5 text-[11px] uppercase tracking-wide text-sky-400/80">
                composed per character
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {busy && <div className="fixed bottom-24 left-1/2 -translate-x-1/2 text-xs text-neutral-500">loading dictionary…</div>}
    </>
  )
}
