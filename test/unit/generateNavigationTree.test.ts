import { describe, it, expect, vi } from 'vitest'
import { generateNavigationTree } from '../../src/runtime/internal/navigation'
import type { CollectionQueryBuilder, PageCollectionItemBase } from '@nuxt/content'

describe('generateNavigationTree', () => {
  const mockQueryBuilder = (items: PageCollectionItemBase[]) => ({
    order: (field: keyof PageCollectionItemBase, direction: 'ASC' | 'DESC') => {
      return mockQueryBuilder(items.sort((a, b) => {
        if (direction === 'ASC') {
          return (a[field] as string) < (b[field] as string) ? -1 : 1
        }
        return (a[field] as string) > (b[field] as string) ? -1 : 1
      }))
    },
    orWhere: () => mockQueryBuilder(items),
    select: () => mockQueryBuilder(items),
    all: async () => items,
  } as unknown as CollectionQueryBuilder<PageCollectionItemBase>)

  const queryInOrder = (items: Partial<PageCollectionItemBase>[]) => ({
    __params: { orderBy: ['caller order'] },
    orWhere() { return this },
    select() { return this },
    all: async () => items,
  } as unknown as CollectionQueryBuilder<PageCollectionItemBase>)

  // Counts the placeholder scan (`item.page === false`) only. The parent
  // lookup also uses `find`, and this change does not touch it.
  async function withPlaceholderScans(run: () => Promise<void>) {
    let scans = 0
    const originalFind = Array.prototype.find
    const find = vi.spyOn(Array.prototype, 'find').mockImplementation(function (this: unknown[], predicate, thisArg) {
      if (Function.prototype.toString.call(predicate).includes('page === false')) {
        scans++
      }
      return originalFind.call(this, predicate, thisArg)
    })
    try {
      await run()
      return scans
    }
    finally {
      find.mockRestore()
    }
  }

  it.each([false, true])('skips leaf sibling searches with an explicit index: %s', async (withIndex) => {
    const pages = Array.from({ length: 100 }, (_, i) => ({
      title: `Page ${i}`,
      path: `/guide/page-${100 - i}`,
      stem: `guide/page-${100 - i}`,
    }))
    const items = withIndex ? [{ title: 'Guide', path: '/guide', stem: 'guide/index' }, ...pages] : pages
    let tree: Awaited<ReturnType<typeof generateNavigationTree>>
    const scans = await withPlaceholderScans(async () => {
      tree = await generateNavigationTree(queryInOrder(items))
    })
    // The index page still looks for a placeholder at the root. The leaves do not scan.
    expect(scans).toBe(withIndex ? 1 : 0)
    expect(tree![0]?.children?.map(item => item.path)).toEqual(items.map(item => item.path))
  })

  it.each([false, true])('merges a placeholder appended after a leaf, from metadata: %s', async (fromMetadata) => {
    const tree = await generateNavigationTree(queryInOrder([
      { title: 'First', path: '/guide/first', stem: 'guide/first' },
      fromMetadata
        ? { title: 'Placeholder', path: '/guide/topic', stem: 'guide/topic', navigation: { page: false } }
        : { title: 'Child', path: '/guide/topic/child', stem: 'guide/topic/child' },
      { title: 'Topic', path: '/guide/topic', stem: 'guide/topic' },
    ]))

    expect(tree[0]?.children?.map(item => item.path)).toEqual(['/guide/first', '/guide/topic'])
    expect(tree[0]?.children?.[1]).toMatchObject({ title: 'Topic', page: undefined })
    expect(tree[0]?.children?.[1]?.children?.map(item => item.path)).toEqual(fromMetadata ? undefined : ['/guide/topic/child'])
  })

  it.each([false, true])('merges supplied duplicate placeholders in order, from directory config: %s', async (fromConfig) => {
    const children = ['First', 'Second'].map(title => ({
      title,
      path: '/guide/topic',
      page: false,
      children: [{ title, path: `/guide/topic/${title.toLowerCase()}` }],
    }))
    const roots = fromConfig
      ? [
          { title: 'Config', path: '/guide/.navigation', stem: 'guide/.navigation', meta: { children } },
          { title: 'Guide', path: '/guide', stem: 'guide/index' },
        ]
      : [{ title: 'Guide', path: '/guide', stem: 'guide', navigation: { children } }]
    const tree = await generateNavigationTree(queryInOrder([
      ...roots,
      { title: 'Replacement 1', path: '/guide/topic', stem: 'guide/topic' },
      { title: 'Replacement 2', path: '/guide/topic', stem: 'guide/topic' },
    ]))

    expect(tree[0]?.children?.map(item => item.title)).toEqual(['Replacement 1', 'Replacement 2'])
    expect(tree[0]?.children?.map(item => item.page)).toEqual([undefined, undefined])
    expect(tree[0]?.children?.map(item => item.children?.[0]?.path)).toEqual(['/guide/topic/first', '/guide/topic/second'])
  })

  it.each([false, true])('preserves index merging and later siblings, child first: %s', async (childFirst) => {
    const index = { title: 'Topic', path: '/guide/topic', stem: 'guide/topic/index' }
    const child = { title: 'First', path: '/guide/topic/first', stem: 'guide/topic/first' }
    const tree = await generateNavigationTree(queryInOrder([
      ...(childFirst ? [child, index] : [index, child]),
      { title: 'Second', path: '/guide/topic/second', stem: 'guide/topic/second' },
    ]))

    expect(tree[0]?.children?.[0]?.children?.map(item => item.path)).toEqual([
      '/guide/topic', '/guide/topic/first', '/guide/topic/second',
    ])
  })

  it.each(['indexer', 'indexer.draft'])('keeps %s as a root-level leaf', async (stem) => {
    const page = { title: 'Indexer', path: '/indexer', stem }
    const tree = await generateNavigationTree(queryInOrder([page]))

    expect(tree).toEqual([page])
  })

  it.each([
    ['docs/z-index', '/docs/z-index'],
    ['docs/1.z-index', '/docs/z-index'],
    ['docs/reindexing', '/docs/reindexing'],
    ['docs/index-guide', '/docs/index-guide'],
    ['docs/_index', '/docs/_index'],
    ['docs/1.2.index', '/docs/2.index'],
  ])('keeps %s as a leaf under its directory', async (stem, path) => {
    const page = { title: 'Page', path, stem }
    const tree = await generateNavigationTree(queryInOrder([page]))

    expect(tree[0]?.children).toEqual([page])
  })

  it('keeps a z-index page when the directory of the same name is hidden', async () => {
    const page = { title: 'Z Index', path: '/z-index', stem: 'z-index' }
    const tree = await generateNavigationTree(queryInOrder([
      { path: '/z-index/.navigation', stem: 'z-index/.navigation', navigation: false },
      page,
    ]))

    expect(tree).toEqual([page])
  })

  it.each(['index', '0.index', '01.index', '1.index'])('applies root navigation to %s', async (stem) => {
    const tree = await generateNavigationTree(queryInOrder([
      { title: 'Start', path: '/.navigation', stem: '.navigation' },
      { title: 'Home', path: '/', stem },
    ]))

    expect(tree).toEqual([{ title: 'Start', path: '/', stem }])
  })

  it.each(['guide/0.index', 'guide/01.index', 'guide/index.draft', 'guide/3.index.draft'])('treats %s as a directory index', async (stem) => {
    const page = { title: 'Guide', path: '/guide', stem }
    const tree = await generateNavigationTree(queryInOrder([page]))

    expect(tree).toEqual([{ ...page, children: [page] }])
  })

  it('should generate a basic navigation tree', async () => {
    const items = [
      {
        title: 'Home',
        path: '/',
        stem: 'index',
      },
      {
        title: 'About',
        path: '/about',
        stem: 'about',
      },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree).toEqual([
      {
        title: 'About',
        path: '/about',
        stem: 'about',
      },
      {
        title: 'Home',
        path: '/',
        stem: 'index',
      },
    ])
  })

  it.each([false, true])('does not search siblings when appending ordinary root pages, with index: %s', async (withIndex) => {
    const pages = Array.from({ length: 100 }, (_, i) => ({
      title: `Page ${i}`,
      path: `/page-${i}`,
      stem: `page-${i}`,
    })) as PageCollectionItemBase[]
    const items = withIndex
      ? [{ title: 'Home', path: '/', stem: 'index' } as PageCollectionItemBase, ...pages]
      : pages

    let tree: Awaited<ReturnType<typeof generateNavigationTree>>
    const scans = await withPlaceholderScans(async () => {
      tree = await generateNavigationTree(mockQueryBuilder(items))
    })

    // Ordinary pages skip the lookup. The index page still searches the root.
    expect(scans).toBe(withIndex ? 1 : 0)
    expect(tree!.map(item => item.path).sort()).toEqual(items.map(item => item.path).sort())
  })

  it('merges a placeholder declared ahead of its page', async () => {
    const tree = await generateNavigationTree(queryInOrder([
      { title: 'Guide', path: '/guide', stem: 'guide', navigation: { children: [
        { title: 'Topic', path: '/guide/topic', page: false },
      ] } },
      { title: 'First', path: '/guide/first', stem: 'guide/first' },
      { title: 'Topic', path: '/guide/topic', stem: 'guide/topic' },
    ] as Partial<PageCollectionItemBase>[]))

    expect(tree[0]?.children?.map(item => item.title)).toEqual(['Topic', 'First'])
    expect(tree[0]?.children?.[0]?.page).toBeUndefined()
  })

  it('keeps a placeholder nested inside a merged children array', async () => {
    const tree = await generateNavigationTree(queryInOrder([
      { title: 'Child', path: '/guide/topic/child', stem: 'guide/topic/child' },
      {
        title: 'Topic', path: '/guide/topic', stem: 'guide/topic', navigation: { children: [
          { title: 'Declared', path: '/guide/topic/declared', page: false },
        ] },
      },
      { title: 'Declared', path: '/guide/topic/declared', stem: 'guide/topic/declared' },
    ] as Partial<PageCollectionItemBase>[]))

    const topic = tree[0]?.children?.find(item => item.path === '/guide/topic')
    expect(topic?.children?.map(item => item.title)).toEqual(['Declared', 'Child'])
    expect(topic?.children?.find(item => item.title === 'Declared')?.page).toBeUndefined()
  })

  it('should generate a basic navigation tree with order', async () => {
    const items = [
      {
        title: 'Home',
        path: '/',
        stem: '1.index',
      },
      {
        title: 'About',
        path: '/about',
        stem: '2.about',
      },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree).toEqual([
      {
        title: 'Home',
        path: '/',
        stem: '1.index',
      },
      {
        title: 'About',
        path: '/about',
        stem: '2.about',
      },
    ])
  })

  it('should handle nested navigation structure', async () => {
    const items = [
      {
        title: 'Home',
        path: '/',
        stem: 'index',
      },
      {
        title: 'Guide',
        path: '/guide',
        stem: 'guide/index',
      },
      {
        title: 'Getting Started',
        path: '/guide/getting-started',
        stem: 'guide/getting-started',
      },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree).toEqual([
      {
        title: 'Guide',
        path: '/guide',
        stem: 'guide',
        children: [
          {
            title: 'Guide',
            path: '/guide',
            stem: 'guide/index',
          },
          {
            title: 'Getting Started',
            path: '/guide/getting-started',
            stem: 'guide/getting-started',
          },
        ],
      },
      {
        title: 'Home',
        path: '/',
        stem: 'index',
      },
    ])
  })

  it('should respect navigation configuration', async () => {
    const items = [
      {
        title: 'Navigation',
        path: '/guide/.navigation',
        stem: 'guide/.navigation',
        navigation: {
          title: 'Custom Guide Title',
        },
      },
      {
        title: 'Guide',
        path: '/guide',
        stem: 'guide/index',
      },
      {
        title: 'Page',
        path: '/guide/page',
        stem: 'guide/page',
      },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree).toEqual([
      {
        title: 'Custom Guide Title',
        path: '/guide',
        stem: 'guide/index',
        children: [
          {
            title: 'Guide',
            path: '/guide',
            stem: 'guide/index',
          },
          {
            title: 'Page',
            path: '/guide/page',
            stem: 'guide/page',
          },
        ],
      },
    ])
  })

  it('should exclude items with navigation: false', async () => {
    const items = [
      {
        title: 'Navigation',
        path: '/hidden/.navigation',
        stem: 'hidden/.navigation',
        navigation: false,
      },
      {
        title: 'Hidden',
        path: '/hidden',
        stem: 'hidden/index',
      },
      {
        title: 'Visible',
        path: '/visible',
        stem: 'visible',
      },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree).toEqual([
      {
        title: 'Visible',
        path: '/visible',
        stem: 'visible',
      },
    ])
  })

  it('should sort items numerically and alphabetically', async () => {
    const items = [
      {
        title: 'Z Page',
        path: '/z-page',
        stem: 'z-page',
      },
      {
        title: 'Page 2',
        path: '/page-2',
        stem: '2.page-2',
      },
      {
        title: 'Page 1',
        path: '/page-1',
        stem: '1.page-1',
      },
      {
        title: 'A Page',
        path: '/a-page',
        stem: 'a-page',
      },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree.map(item => item.path)).toEqual([
      '/page-1',
      '/page-2',
      '/a-page',
      '/z-page',
    ])
  })

  it('should handle extra fields', async () => {
    const items = [
      {
        title: 'Home',
        path: '/',
        stem: 'index',
        description: 'Home page',
        customField: 'custom value',
      },
    ] as Array<PageCollectionItemBase & { customField: string }>

    const tree = await generateNavigationTree(mockQueryBuilder(items), ['description', 'customField'] as Array<keyof PageCollectionItemBase>)

    expect(tree[0]).toHaveProperty('description', 'Home page')
    expect(tree[0]).toHaveProperty('customField', 'custom value')
  })

  it('index file in directory', async () => {
    const items = [
      {
        title: 'bourg-en-bresse',
        path: '/devenir-benevole/bourg-en-bresse',
        stem: 'devenir-benevole/bourg-en-bresse',
      },
      {
        title: 'index',
        path: '/devenir-benevole',
        stem: 'devenir-benevole/index',
      },
    ] as Array<PageCollectionItemBase & { customField: string }>

    const tree = await generateNavigationTree(mockQueryBuilder(items))
    expect(tree).toMatchObject([
      {
        title: 'Devenir Benevole',
        path: '/devenir-benevole',
        stem: 'devenir-benevole',
        children: [
          {
            title: 'index',
            path: '/devenir-benevole',
            stem: 'devenir-benevole/index',
          },
          {
            title: 'bourg-en-bresse',
            path: '/devenir-benevole/bourg-en-bresse',
            stem: 'devenir-benevole/bourg-en-bresse',
          },
        ],
      },
    ])
  })

  it('index file in directory 2', async () => {
    const items = [
      {
        title: 'bourg-en-bresse',
        path: '/devenir-benevole/france/ain/bourg-en-bresse',
        stem: 'devenir-benevole/france/ain/bourg-en-bresse',
      },
      {
        title: 'index',
        path: '/devenir-benevole/france/ain',
        stem: 'devenir-benevole/france/ain/index',
      },
    ] as Array<PageCollectionItemBase & { customField: string }>

    const tree = await generateNavigationTree(mockQueryBuilder(items))

    expect(tree).toMatchObject([
      {
        title: 'Devenir Benevole',
        path: '/devenir-benevole',
        stem: 'devenir-benevole',
        children: [
          {
            title: 'France',
            path: '/devenir-benevole/france',
            stem: 'devenir-benevole/france',
            children: [
              {
                title: 'index',
                path: '/devenir-benevole/france/ain',
                stem: 'devenir-benevole/france/ain/index',
                children: [
                  {
                    title: 'index',
                    path: '/devenir-benevole/france/ain',
                    stem: 'devenir-benevole/france/ain/index',
                  },
                  {
                    title: 'bourg-en-bresse',
                    path: '/devenir-benevole/france/ain/bourg-en-bresse',
                    stem: 'devenir-benevole/france/ain/bourg-en-bresse',
                  },
                ],
              },
            ],
            page: false,
          },
        ],
        page: false,
      },
    ])
  })

  it('index file in directory 3', async () => {
    const items = [
      {
        title: 'Title from `.navigation.yml` file',
        path: '/devenir-benevole/navigation',
        stem: 'devenir-benevole/.navigation',
      },
      {
        title: 'bourg-en-bresse',
        path: '/devenir-benevole/bourg-en-bresse',
        stem: 'devenir-benevole/bourg-en-bresse',
      },
      {
        title: 'index',
        path: '/devenir-benevole',
        stem: 'devenir-benevole/index',
      },
    ] as Array<PageCollectionItemBase & { customField: string }>

    const tree = await generateNavigationTree(mockQueryBuilder(items))
    expect(tree).toMatchObject([
      {
        title: 'Title from `.navigation.yml` file',
        path: '/devenir-benevole',
        stem: 'devenir-benevole',
        children: [
          {
            title: 'index',
            path: '/devenir-benevole',
            stem: 'devenir-benevole/index',
          },
          {
            title: 'bourg-en-bresse',
            path: '/devenir-benevole/bourg-en-bresse',
            stem: 'devenir-benevole/bourg-en-bresse',
          },
        ],
      },
    ])
  })

  it('keeps a `.navigation` title of "Navigation"', async () => {
    const items = [
      { title: 'Navigation', path: '/guide/.navigation', stem: 'guide/.navigation' },
      { title: 'Guide', path: '/guide', stem: 'guide/index' },
      { title: 'Page', path: '/guide/page', stem: 'guide/page' },
      { title: 'navigation', path: '/other/.navigation', stem: 'other/.navigation' },
      { title: 'Page', path: '/other/page', stem: 'other/page' },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(queryInOrder(items))
    expect(tree.map(item => item.title)).toEqual(['Navigation', 'navigation'])
  })

  it('falls back to the index page or directory name when `.navigation` has no title', async () => {
    const items = [
      { title: '', path: '/guide/.navigation', stem: 'guide/.navigation', navigation: { icon: 'i-guide' } },
      { title: 'Guide index', path: '/guide', stem: 'guide/index' },
      { title: 'Page', path: '/guide/page', stem: 'guide/page' },
      { title: '', path: '/other/.navigation', stem: 'other/.navigation', navigation: { icon: 'i-other' } },
      { title: 'Page', path: '/other/page', stem: 'other/page' },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(queryInOrder(items))
    expect(tree).toMatchObject([
      { title: 'Guide index', path: '/guide', icon: 'i-guide' },
      { title: 'Other', path: '/other', icon: 'i-other' },
    ])
  })

  it.each([false, true])('omits duplicate index children when indexAsChild is false, child first: %s', async (childFirst) => {
    const items = [
      ...(childFirst
        ? [
            { title: 'Alpha', path: '/guide/alpha', stem: 'guide/alpha' },
            { title: 'Guide', path: '/guide', stem: 'guide/index' },
            { title: 'First', path: '/guide/topic/first', stem: 'guide/topic/first' },
            { title: 'Topic', path: '/guide/topic', stem: 'guide/topic/index' },
          ]
        : [
            { title: 'Guide', path: '/guide', stem: 'guide/index' },
            { title: 'Alpha', path: '/guide/alpha', stem: 'guide/alpha' },
            { title: 'Topic', path: '/guide/topic', stem: 'guide/topic/index' },
            { title: 'First', path: '/guide/topic/first', stem: 'guide/topic/first' },
          ]),
      { title: 'Solo', path: '/solo', stem: 'solo/index' },
    ] as PageCollectionItemBase[]

    const tree = await generateNavigationTree(queryInOrder(items), [], { indexAsChild: false })
    expect(tree).toEqual([
      {
        title: 'Guide',
        path: '/guide',
        stem: 'guide/index',
        children: [
          { title: 'Alpha', path: '/guide/alpha', stem: 'guide/alpha' },
          {
            title: 'Topic',
            path: '/guide/topic',
            stem: 'guide/topic/index',
            children: [
              { title: 'First', path: '/guide/topic/first', stem: 'guide/topic/first' },
            ],
          },
        ],
      },
      {
        title: 'Solo',
        path: '/solo',
        stem: 'solo/index',
      },
    ])
  })

  it('preserves directory config and extra fields when indexAsChild is false', async () => {
    const items = [
      { title: 'Guide Nav', path: '/guide/.navigation', stem: 'guide/.navigation', navigation: { icon: 'i-guide' } },
      { title: 'Page', path: '/guide/page', stem: 'guide/page' },
      { title: 'Guide Index', path: '/guide', stem: 'guide/index', description: 'Overview' },
    ] as Array<PageCollectionItemBase & { description?: string }>

    const tree = await generateNavigationTree(queryInOrder(items), ['description'], { indexAsChild: false })
    expect(tree).toEqual([
      {
        title: 'Guide Nav',
        path: '/guide',
        stem: 'guide/index',
        icon: 'i-guide',
        description: 'Overview',
        children: [
          { title: 'Page', path: '/guide/page', stem: 'guide/page' },
        ],
      },
    ])
  })
})
