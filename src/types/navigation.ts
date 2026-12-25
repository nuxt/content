export interface ContentNavigationItem {
  title: string
  path: string
  stem?: string
  children?: ContentNavigationItem[]
  page?: false

  [key: string]: unknown
}

export interface NavigationOptions {
  /**
   * Include directory index pages as children of their directory item.
   *
   * @default true
   */
  indexAsChild?: boolean
}
