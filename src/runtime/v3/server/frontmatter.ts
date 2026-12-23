export function expandFrontmatter(data: Record<string, any>) {
  // Like MDC, replace duplicate paths without moving them past their children.
  const leaves = new Map<string, any>()
  const containers = new Map<string, 'object' | number>()

  function flatten(fields: Record<string, any>, prefix: string) {
    for (const [key, value] of Object.entries(fields)) {
      // A literal `prototype` field is safe, but dotted paths must not traverse it.
      const parts = key.split('.')
      if (parts.includes('__proto__') || parts.includes('constructor') || (parts.length > 1 && parts.includes('prototype'))) continue
      const path = prefix + key
      if (!value || typeof value !== 'object') {
        leaves.set(path, value)
      }
      else if (Object.keys(value).length) {
        containers.set(path, Array.isArray(value) ? value.length : 'object')
        flatten(value, `${path}.`)
      }
      else {
        // Each output path must own its gaps, even if the input shares containers.
        leaves.set(path, Array.isArray(value) ? [] : {})
      }
    }
  }
  flatten(data, '')

  const result: Record<string, any> = {}
  // Different numeric spellings can reach the same list.
  const authoredLengths = new WeakMap<unknown[], number>()
  // JSON writes null for each hole, so limit extra slots across the whole document.
  let remainingHoles = 1024

  function refund(value: unknown) {
    if (!value || typeof value !== 'object') return
    const children = Object.values(value)
    if (Array.isArray(value)) remainingHoles += value.length - children.length
    for (const child of children) refund(child)
  }

  for (const [key, value] of leaves) {
    const parts = key.split('.')
    let parent = result
    let prefix = ''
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
      prefix += part
      const container = containers.get(prefix)
      if (!Object.hasOwn(parent, name)) {
        const isArray = container === undefined ? Number.isInteger(Number(next)) : container !== 'object'
        parent[name] = isArray ? [] : {}
      }
      prefix += '.'
      if (!parent[name] || typeof parent[name] !== 'object') break
      parent = parent[name]
      if (typeof container === 'number' && Array.isArray(parent)) {
        authoredLengths.set(parent, Math.max(container, authoredLengths.get(parent) ?? 0))
      }
    }
  }
  return result
}
