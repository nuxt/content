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
      if (key.startsWith(':') && isContainer(value)) {
        attrs[key] = expandFields({ value }, budget).value
      }
    }
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!)
  }
  return frontmatter
}

function expandFields(data: Record<string, any>, budget: { holes: number }) {
  // Like MDC, replace duplicate paths without moving them past their children.
  const leaves = new Map<string, any>()
  const containers = new Map<string, 'object' | number>()

  function flatten(fields: Record<string, any>, prefix: string, depth = 0) {
    for (const [key, value] of Object.entries(fields)) {
      // Keep literal fields, but never follow constructor or prototype in dotted keys.
      const parts = key.split('.', maxDepth + 1)
      if (depth + parts.length > maxDepth) continue
      if (parts.includes('__proto__')) continue
      if (parts.length > 1 && (parts.includes('constructor') || parts.includes('prototype'))) continue
      const path = prefix + key
      if (!isContainer(value)) {
        leaves.set(path, value)
      }
      else if (!Object.keys(value).length) {
        // Each output path must own its gaps, even if the input shares containers.
        leaves.set(path, Array.isArray(value) ? [] : {})
      }
      else {
        let denseLength = 0
        if (Array.isArray(value)) {
          while (Object.hasOwn(value, denseLength)) denseLength++
        }
        containers.set(path, Array.isArray(value) ? denseLength : 'object')
        flatten(value, `${path}.`, depth + parts.length)
      }
    }
  }
  flatten(data, '')

  const result: Record<string, any> = {}
  // Different numeric spellings can reach the same list.
  const authoredLengths = new WeakMap<unknown[], number>()
  let remainingHoles = budget.holes

  function refund(value: unknown) {
    if (!isContainer(value)) return
    const children = Object.values(value)
    if (Array.isArray(value)) remainingHoles += value.length - children.length
    for (const child of children) refund(child)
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
      const declaration = containers.has(literal) ? literal : prefix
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
