import type { Node } from 'comark'

const maxDepth = 128

function isContainer(value: unknown): value is unknown[] | Record<string, unknown> {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return Array.isArray(value) || prototype === Object.prototype || prototype === null
}

export function expandFrontmatter(data: Record<string, any>, nodes: Node[] = []) {
  // JSON writes null for each hole. The page and all components share one limit.
  const budget = { holes: 1024 }
  const frontmatter = expandFields(data, budget)
  // Comark's visit() prunes deep nodes, which would change the document body.
  const stack = nodes.slice().reverse()
  while (stack.length) {
    const node = stack.pop()
    if (!Array.isArray(node) || !node[0]) continue
    const [, attrs, ...children] = node
    for (const [key, value] of Object.entries(attrs)) {
      if (!key.startsWith(':') || !isContainer(value)) continue
      // Only arrays need a wrapper. It isn't part of the authored path.
      if (Array.isArray(value)) attrs[key] = expandFields({ value }, budget, -1).value
      else attrs[key] = expandFields(value, budget)
    }
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!)
  }
  return frontmatter
}

function expandFields(data: Record<string, any>, budget: { holes: number }, rootDepth = 0) {
  // Like MDC, replace duplicate paths without moving them past their children.
  const leaves = new Map<string, any>()
  const containers = new Map<string, 'object' | number>()
  const lists = new Map<string, boolean>()

  const ancestors = new Set<object>([data])
  const stack = [{ fields: data, entries: Object.entries(data).values(), prefix: '', depth: rootDepth }]
  while (stack.length) {
    const { fields, entries, prefix, depth } = stack[stack.length - 1]!
    const entry = entries.next()
    if (entry.done) {
      ancestors.delete(fields)
      stack.pop()
      continue
    }
    const [key, value] = entry.value
    // Keep literal fields, but never follow constructor or prototype in dotted keys.
    const parts = key.split('.', maxDepth + 1)
    if (parts.length > 1 && depth + parts.length > maxDepth) continue
    if (parts.includes('__proto__')) continue
    if (parts.length > 1 && (parts.includes('constructor') || parts.includes('prototype'))) continue
    // Without an explicit declaration, the first child determines the parent's shape.
    let parentPath = prefix + parts[0]
    for (const part of parts.slice(1)) {
      if (!lists.has(parentPath)) lists.set(parentPath, Number.isInteger(Number(part)))
      parentPath += `.${part}`
    }
    const path = prefix + key
    if (!isContainer(value)) {
      leaves.set(path, value)
    }
    else if (!Object.keys(value).length) {
      // Each output path must own its gaps, even if the input shares containers.
      leaves.set(path, Array.isArray(value) ? [] : {})
    }
    else if (!ancestors.has(value)) {
      let denseLength = 0
      if (Array.isArray(value)) {
        while (Object.hasOwn(value, denseLength)) denseLength++
      }
      containers.set(path, Array.isArray(value) ? denseLength : 'object')
      lists.set(path, Array.isArray(value))
      ancestors.add(value)
      stack.push({ fields: value, entries: Object.entries(value).values(), prefix: `${path}.`, depth: depth + parts.length })
    }
  }

  // Parents precede children, so only the last segment needs normalization.
  const canonicalPaths = new Map<string, string>()
  const aliases = new Map<string, string>()
  for (const path of lists.keys()) {
    const dot = path.lastIndexOf('.')
    if (dot < 0) continue
    const parent = path.slice(0, dot)
    const prefix = canonicalPaths.get(parent) ?? parent
    const part = path.slice(dot + 1)
    const list = lists.get(aliases.get(prefix) ?? prefix) ?? lists.get(parent)
    const canonical = `${prefix}.${list ? Number(part) : part}`
    if (canonical === path) continue
    canonicalPaths.set(path, canonical)
    if (containers.has(path) && !containers.has(canonical)) aliases.set(canonical, path)
  }

  const result: Record<string, any> = {}
  // Different numeric spellings can reach the same list.
  const authoredLengths = new WeakMap<unknown[], number>()
  let remainingHoles = budget.holes

  function refund(value: unknown) {
    const pending = [value]
    while (pending.length) {
      const current = pending.pop()
      if (!isContainer(current)) continue
      const children = Object.values(current)
      if (Array.isArray(current)) remainingHoles += current.length - children.length
      for (const child of children) pending.push(child)
    }
  }

  for (const [key, value] of leaves) {
    const parts = key.split('.')
    let parent = result
    let prefix = ''
    let literal = ''
    for (const [i, part] of parts.entries()) {
      const next = parts[i + 1]
      const list = Array.isArray(parent) ? parent : undefined
      let name: string | number = part
      if (list) {
        const index = part === 'length' ? value : Number(part)
        if (!Number.isSafeInteger(index) || index < 0 || index > list.length + remainingHoles) break
        if (part === 'length') {
          if (next !== undefined || value < (authoredLengths.get(list) ?? 0)) break
          if (value < list.length) refund(list.slice(value))
          else remainingHoles -= value - list.length
          list.length = value
          break
        }
        name = index
        if (index >= list.length) remainingHoles -= index - list.length
        else if (!Object.hasOwn(list, index)) remainingHoles++
      }
      if (next === undefined) {
        if (Object.hasOwn(parent, name)) refund(parent[name])
        parent[name] = value
        break
      }
      // YAML lists use canonical indices, but a dotted key can declare its own container.
      prefix += name
      literal += part
      const declaration = containers.has(literal) ? literal : aliases.get(prefix) ?? prefix
      const container = containers.get(declaration)
      if (!Object.hasOwn(parent, name) || parent[name] === undefined) {
        // Duplicate paths can visit a later entry first. Authored slots aren't gaps.
        if (typeof container === 'number') {
          parent[name] = Array.from({ length: container })
          // A replacement inherits the list type, not the discarded entries.
          containers.set(declaration, 0)
        }
        else parent[name] = container === undefined && Number.isInteger(Number(next)) ? [] : {}
      }
      prefix += '.'
      literal += '.'
      if (!isContainer(parent[name])) break
      parent = parent[name]
      if (typeof container === 'number' && Array.isArray(parent)) {
        authoredLengths.set(parent, Math.max(container, authoredLengths.get(parent) ?? 0))
      }
    }
  }
  budget.holes = remainingHoles
  return result
}
