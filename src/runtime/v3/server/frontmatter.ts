// MDC's flat.unflatten merges nested YAML and dotted paths, treating numeric segments as array indices.
export function expandFrontmatter(data: Record<string, any>) {
  const result: Record<string, any> = {}

  function visit(fields: Record<string, any>, prefix: (string | number)[]) {
    for (const [key, value] of Object.entries(fields)) {
      const parts = key.split('.')
      if (parts.some(part => part === '__proto__' || part === 'constructor' || part === 'prototype')) continue
      const path = [...prefix, ...parts.map(part => Number.isNaN(Number(part)) ? part : Number(part))]
      if (value && typeof value === 'object' && Object.keys(value).length) {
        visit(value, path)
        continue
      }

      let parent = result
      for (const [i, name] of path.entries()) {
        if (name === 'length' && Array.isArray(parent)) break
        const next = path[i + 1]
        if (next === undefined) {
          parent[name] = value
          break
        }
        if (!Object.hasOwn(parent, name)) parent[name] = typeof next === 'number' ? [] : {}
        if (!parent[name] || typeof parent[name] !== 'object') break
        parent = parent[name]
      }
    }
  }

  visit(data, [])
  return result
}
