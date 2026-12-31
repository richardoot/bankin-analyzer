import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import { defineComponent, h, onMounted, ref } from 'vue'
import { useReturnPlace } from './useReturnPlace'

const seen: (string[] | null)[] = []

const Page = defineComponent({
  setup() {
    const { left, restore } = useReturnPlace((): string[] => opened.value)
    seen.push(left)
    const opened = ref<string[]>(left ?? [])
    onMounted(restore)
    return () =>
      h('div', [
        h('p', { 'data-place': 'one' }),
        h('p', { 'data-place': 'two' }),
        h('button', { onClick: () => opened.value.push('food') }),
      ])
  },
})

/** Where each block stands, from the top of the screen. */
let tops: Record<string, number> = {}
const scrollBy = vi.fn()

beforeEach(() => {
  seen.length = 0
  scrollBy.mockReset()
  vi.stubGlobal('scrollBy', scrollBy)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return { top: tops[this.dataset.place ?? ''] ?? 0 } as DOMRect
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
})

const back = async () => {
  const popped = new Promise(resolve =>
    window.addEventListener('popstate', resolve, { once: true })
  )
  window.history.back()
  await popped
  await flushPromises()
}

async function start() {
  const router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/page', component: Page },
      { path: '/rows', component: { render: () => h('p') } },
    ],
    scrollBehavior: () => false,
  })
  await router.push('/page')
  const wrapper = mount(RouterView, {
    attachTo: document.body,
    global: { plugins: [router] },
  })
  await flushPromises()
  return { router, wrapper }
}

describe('useReturnPlace', () => {
  it('finds on Back the block and what was unfolded, once', async () => {
    const { router, wrapper } = await start()
    expect(seen).toEqual([null])

    await wrapper.get('button').trigger('click')
    Object.defineProperty(window, 'scrollY', { value: 900, configurable: true })
    tops = { one: -500, two: 120 }
    await router.push('/rows')

    // Drawn again, the block stands lower than it was left.
    tops = { one: 0, two: 700 }
    await back()

    expect(seen.at(-1)).toEqual(['food'])
    expect(scrollBy).toHaveBeenCalledWith({ top: 580 })
    // Spent: a reload opens the page folded.
    expect(window.history.state).not.toHaveProperty('place')
    wrapper.unmount()
  })

  it('leaves the scroll alone when the page was left from its top', async () => {
    const { router, wrapper } = await start()
    await wrapper.get('button').trigger('click')
    await router.push('/rows')
    await back()

    expect(seen.at(-1)).toEqual(['food'])
    expect(scrollBy).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
