import {
  type LayoutDefinition,
  type LayoutProps,
  type NamedLayoutProps,
  type Page,
  createLayoutPropsStore,
} from '@inertiajs/core'
import { isEqual, memoize, once } from 'es-toolkit'
import {
  $PROXY,
  type Accessor,
  type JSX,
  createMemo,
  createSelector,
  createSignal,
  getOwner,
  mergeProps,
  runWithOwner,
} from 'solid-js'
import { isServer } from 'solid-js/web'

const store = createLayoutPropsStore()
const [layoutProps, publishLayoutProps] = createSignal(store.get())
const publish = () => publishLayoutProps(store.get())
store.subscribe(publish)

export function createLayoutProps(
  pageProps: Accessor<Page['props']>,
  layout: Accessor<LayoutDefinition<unknown> | undefined>,
  children: Accessor<JSX.Element>,
) {
  const merged = mergeProps(
    pageProps,
    () => layout()?.props,
    () => layoutProps().shared,
    () => {
      const name = layout()?.name
      return name ? layoutProps().named[name] : undefined
    },
  )
  // Core publishes whole snapshots. Notify a layout reader only when its value or keys change.
  const owner = getOwner()
  const owned = <T>(create: () => T) => runWithOwner(owner, create)!
  const value = memoize((key: string | symbol) => owned(() => createMemo(() => Reflect.get(merged, key))))
  const shape = once(() =>
    owned(() => {
      const keys = createMemo(() => [...new Set([...Reflect.ownKeys(merged), 'children'])], [], { equals: isEqual })
      return { keys, has: createSelector(keys, (key: string | symbol, keys) => keys.includes(key)) }
    }),
  )
  const read = (key: string | symbol) => (key === 'children' ? children() : value(key)())
  const has = (key: string | symbol) => key === 'children' || shape().has(key)
  return new Proxy(
    {},
    {
      get: (_, key, receiver) => (key === $PROXY ? receiver : read(key)),
      has: (_, key) => key === $PROXY || has(key),
      ownKeys: () => shape().keys(),
      getOwnPropertyDescriptor(_, key) {
        if (has(key)) return { configurable: true, enumerable: true, get: () => read(key) }
      },
    },
  )
}

export function setLayoutProps<T = LayoutProps>(props: Partial<NoInfer<T>>): void
export function setLayoutProps<K extends keyof NamedLayoutProps>(name: K, props: Partial<NamedLayoutProps[K]>): void
export function setLayoutProps<T = never>(name: string, props: Partial<NoInfer<T>>): void
export function setLayoutProps(nameOrProps: string | Record<string, unknown>, props?: Record<string, unknown>): void {
  // Dynamic overrides are client state, never process-wide SSR request state.
  if (isServer) return

  if (typeof nameOrProps === 'string') {
    store.setFor(nameOrProps, props!)
  } else {
    store.set(nameOrProps)
  }
}

export function resetLayoutProps(): void {
  if (isServer) return

  store.reset()
  // Replacement pages must not read the previous page's overrides.
  publish()
}
