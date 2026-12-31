import { nextTick, onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

/** The gestures that end the holding: the user has taken over. */
const USER_SCROLL = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
/** How long the place is held while the cards above it are still loading. */
const HOLD_MS = 3000

interface Place<T> {
  /** The `data-place` of the block the user was on. */
  anchor: string | null
  /** Where that block stood from the top of the screen. */
  top: number
  /** What was unfolded. */
  view: T
}

function anchors(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-place]')]
}

/**
 * A figure opens its transactions; Back must find the page where it was
 * left. The router restores the scroll at once, on a page still loading and
 * too short for it: the block the user was on and what was unfolded are kept
 * on the history entry, and put back once the page is drawn (the budget and
 * the recurrences do the same for their rows).
 *
 * A block is any element carrying `data-place`, a name unique on the page.
 * `view` reads what is unfolded when the page is left; `left` gives it back
 * at setup, null on any other arrival. It is spent once restored: a reload
 * opens the page folded, as it always did.
 */
export function useReturnPlace<T>(view: () => T) {
  const kept = (window.history.state as { place?: Place<T> } | null)?.place
  let stopHolding: (() => void) | null = null

  onBeforeRouteLeave((_to, from) => {
    const state = window.history.state as { current?: string } | null
    // Leaving by Back, the entry is already the other page's.
    if (state?.current !== from.fullPath) return
    // The block nearest above the middle of the screen: around the finger.
    const block = anchors()
      .filter(el => el.getBoundingClientRect().top <= window.innerHeight / 2)
      .at(-1)
    const place: Place<T> = {
      anchor: window.scrollY > 0 ? (block?.dataset.place ?? null) : null,
      top: block?.getBoundingClientRect().top ?? 0,
      view: view(),
    }
    // Plain values: the history refuses a reactive proxy.
    window.history.replaceState(
      { ...state, place: JSON.parse(JSON.stringify(place)) },
      ''
    )
  })

  onBeforeUnmount(() => stopHolding?.())

  /** Once the page has its figures. Held until the late cards are drawn. */
  async function restore(): Promise<void> {
    if (!kept) return
    const { place: _place, ...state } = window.history.state as {
      place?: Place<T>
    }
    window.history.replaceState(state, '')
    const { anchor, top } = kept
    if (anchor === null) return
    await nextTick()
    const align = () => {
      const block = anchors().find(el => el.dataset.place === anchor)
      if (block) {
        window.scrollBy({ top: block.getBoundingClientRect().top - top })
      }
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(document.body)
    const stop = () => {
      observer.disconnect()
      clearTimeout(timer)
      for (const event of USER_SCROLL) window.removeEventListener(event, stop)
      stopHolding = null
    }
    const timer = setTimeout(stop, HOLD_MS)
    for (const event of USER_SCROLL)
      window.addEventListener(event, stop, { passive: true })
    stopHolding = stop
  }

  return { left: kept?.view ?? null, restore }
}
