import {
  type LayoutDefinition,
  type LayoutProps,
  type Page,
  type PageProps,
  type PageResolver,
  isPropsObject,
  normalizeLayouts,
  router,
} from '@inertiajs/core'
import { MetaProvider } from '@solidjs/meta'
import { cloneDeep } from 'es-toolkit'
import { type Component, type ParentProps, Show, batch, createComponent, createMemo, mergeProps } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import { createDynamic, isServer } from 'solid-js/web'
import PageContext from './PageContext'
import { createLayoutProps, resetLayoutProps } from './layoutProps'

// Layouts have their own prop contracts, not necessarily the page's prop contract.
// biome-ignore lint/suspicious/noExplicitAny: Component props are erased at the dynamic rendering boundary.
export type InertiaLayoutComponent = Component<any>

type ComponentOrDescriptor =
  | InertiaLayoutComponent
  | { component: InertiaLayoutComponent; props?: Record<string, unknown> }

type NestedLayout = ComponentOrDescriptor | [InertiaLayoutComponent, Record<string, unknown>?]
type LayoutSelection =
  | ComponentOrDescriptor
  | [InertiaLayoutComponent, Record<string, unknown>]
  | NestedLayout[]
  | Record<string, NestedLayout>
  | null
  | false

export type InertiaLayout = LayoutSelection | Partial<LayoutProps>

export type InertiaComponent = Component<Page['props']> & {
  layout?: InertiaLayout
}

type LayoutNode = LayoutDefinition<InertiaLayoutComponent> & {
  child?: LayoutNode
}

export type InertiaAppProps<SharedProps extends PageProps = PageProps> = {
  initialPage: Page<SharedProps>
  initialComponent?: InertiaComponent
  resolveComponent?: PageResolver
  defaultLayout?: (name: string, page: Page<SharedProps>) => LayoutSelection | undefined
}

const isLayoutComponent = (value: unknown): value is InertiaLayoutComponent => typeof value === 'function'

export default function App<SharedProps extends PageProps = PageProps>(
  props: ParentProps<InertiaAppProps<SharedProps>>,
) {
  // Reconcile our own page tree without mutating core's page or pending deferred metadata.
  const [current, setCurrent] = createStore({
    component: props.initialComponent || null,
    page: cloneDeep(props.initialPage),
    key: 1,
  })

  if (!isServer) {
    router.init({
      initialPage: props.initialPage,
      resolveComponent: props.resolveComponent!,
      onFlash(flash) {
        setCurrent('page', 'flash', reconcile(flash))
      },
      async swapComponent({ component, page, preserveState }) {
        batch(() => {
          if (!preserveState) resetLayoutProps()
          setCurrent(
            reconcile({
              component: component as InertiaComponent,
              page: cloneDeep(page) as Page<SharedProps>,
              key: preserveState ? current.key : current.key + 1,
            }),
          )
        })
      },
    })
  }

  // Reset only the page's owner on a non-preserving visit, not its layouts.
  const renderPage = () =>
    createComponent(Show, {
      keyed: true,
      get when() {
        return current.key
      },
      get children() {
        return createDynamic(
          () => current.component || undefined,
          mergeProps(() => current.page.props),
        )
      },
    })

  // Fold descriptions, not elements: creating components here would remount the tree.
  const layoutTree = createMemo(() => {
    const layout = current.component?.layout
    const overrides = isPropsObject(layout, isLayoutComponent) ? (layout as Record<string, unknown>) : undefined
    const effectiveLayout =
      overrides || layout == null ? props.defaultLayout?.(current.page.component, current.page) : layout
    const layouts = normalizeLayouts(effectiveLayout, isLayoutComponent)
    if (overrides) {
      for (const entry of layouts) entry.props = mergeProps(entry.props, overrides)
    }
    return layouts.reduceRight<LayoutNode>((child, entry) => ({ ...entry, child }), {
      component: renderPage,
      props: {},
    })
  })

  const RenderLayout: Component<{ node?: LayoutNode }> = (props) =>
    createDynamic(
      // A new description updates inputs; only a new component replaces this owner.
      () => props.node?.component,
      createLayoutProps(
        () => current.page.props,
        () => props.node,
        () => {
          // Resolve descendants inside the layout's owner/context, not ahead of it.
          return createComponent(RenderLayout, {
            get node() {
              return props.node?.child
            },
          })
        },
      ),
    )

  return createComponent(MetaProvider, {
    get children() {
      return createComponent(PageContext.Provider, {
        get value() {
          return current.page
        },
        get children() {
          return createComponent(RenderLayout, {
            get node() {
              return layoutTree()
            },
          })
        },
      })
    },
  })
}
