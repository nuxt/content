export function expandFrontmatter(data: Record<string, any>) {
  // Like MDC, replace duplicate paths without moving them past their children.
  const leaves = new Map<string, any>()
  const containers = new Map<string, 'array' | 'object'>()

  function flatten(fields: Record<string, any>, prefix: string) {
    for (const [key, value] of Object.entries(fields)) {
      const path = prefix + key
      if (value && typeof value === 'object' && Object.keys(value).length) {
        containers.set(path, Array.isArray(value) ? 'array' : 'object')
        flatten(value, `${path}.`)
      }
      else {
        leaves.set(path, value)
      }
    }
  }
  flatten(data, '')

  const result: Record<string, any> = {}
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
    if (parts.some(part => part === '__proto__' || part === 'constructor' || part === 'prototype')) continue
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
          if (next !== undefined) break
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
      if (!Object.hasOwn(parent, name)) {
        const container = containers.get(prefix)
        const isArray = container ? container === 'array' : Number.isInteger(Number(next))
        parent[name] = isArray ? [] : {}
      }
      prefix += '.'
      if (!parent[name] || typeof parent[name] !== 'object') break
      parent = parent[name]
    }
  }
  return result
}
