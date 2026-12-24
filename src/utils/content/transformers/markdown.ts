import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import type { State } from 'mdast-util-to-hast'
import { normalizeUri } from 'micromark-util-sanitize-uri'
import type { Properties, Element } from 'hast'
import type { Link } from 'mdast'
import { decodePath, isRelative } from 'ufo'
import { fromHast } from 'minimark/hast'
import type { MarkdownOptions, MarkdownPlugin } from '../../../types/content'
import type { PathMetaOptions } from '../../../types/path-meta'
import { defineTransformer } from './utils'
import { generatePath, resolvePathMetaOptions } from './path-meta'

export default defineTransformer({
  name: 'markdown',
  extensions: ['.md'],
  parse: async (file, options: Partial<MarkdownOptions> & { pathMeta?: PathMetaOptions } = {}) => {
    const { pathMeta, ...markdownOptions } = options
    const config = { ...markdownOptions } as MarkdownOptions
    config.rehypePlugins = await importPlugins(config.rehypePlugins)
    config.remarkPlugins = await importPlugins(config.remarkPlugins)

    const highlight = options.highlight
      ? {
          ...options.highlight,
          // Pass only when it's an function. String values are handled by `@nuxtjs/mdc`
          highlighter: typeof options.highlight?.highlighter === 'function'
            ? options.highlight.highlighter
            : undefined,
        }
      : undefined

    const parsed = await parseMarkdown(file.body as string, {
      ...config,
      highlight,
      toc: config.toc,
      remark: { plugins: config.remarkPlugins },
      rehype: {
        plugins: config.rehypePlugins,
        options: { handlers: { link: createLinkHandler(pathMeta) } },
      },
    }, {
      fileOptions: file,
    })

    if ((options as { compress: boolean }).compress) {
      return {
        ...parsed.data,
        excerpt: parsed.excerpt ? fromHast(parsed.excerpt) : undefined,
        body: {
          ...fromHast(parsed.body),
          toc: parsed.toc,
        },
        id: file.id,
        title: parsed.data?.title || undefined,
      }
    }

    return {
      ...parsed.data,
      excerpt: parsed.excerpt,
      body: {
        ...parsed.body,
        toc: parsed.toc,
      },
      id: file.id,
      title: parsed.data?.title || undefined,
    }
  },
})

async function importPlugins(plugins: Record<string, false | MarkdownPlugin> = {}) {
  const resolvedPlugins: Record<string, false | MarkdownPlugin> = {}
  for (const [name, plugin] of Object.entries(plugins)) {
    if (plugin) {
      resolvedPlugins[name] = {
        instance: plugin.instance || await import(/* @vite-ignore */ name).then(m => m.default || m),
        options: plugin.options || {},
      }
    }
    else {
      resolvedPlugins[name] = false
    }
  }
  return resolvedPlugins
}

function createLinkHandler(pathMeta?: PathMetaOptions) {
  // Links to markdown files should have the same slug as the path of the linked page
  const { slugifyOptions } = resolvePathMetaOptions(pathMeta)

  return function link(state: State, node: Link & { attributes?: Properties }) {
    const properties: Properties = {
      ...((node.attributes || {})),
      href: normalizeUri(normaliseLink(node.url, slugifyOptions)),
    }

    if (node.title !== null && node.title !== undefined) {
      properties.title = node.title
    }

    const result: Element = {
      type: 'element',
      tagName: 'a',
      properties,
      children: state.all(node),
    }
    state.patch(node, result)
    return state.applyData(node, result)
  }
}

function normaliseLink(link: string, slugifyOptions: PathMetaOptions['slugifyOptions']) {
  const match = link.match(/#.+$/)
  const hash = match ? match[0] : ''
  if (link.replace(/#.+$/, '').endsWith('.md') && (isRelative(link) || (!/^https?/.test(link) && !link.startsWith('/')))) {
    return (generatePath(decodePath(link.replace('.md' + hash, '')), { forceLeadingSlash: false, slugifyOptions }) + hash)
  }
  else {
    return link
  }
}
