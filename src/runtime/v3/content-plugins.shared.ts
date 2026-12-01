export function v3Enabled(enabled?: boolean) {
  // No `?.`: Nitro, Vite and the module's loader replace this exact expression.
  return enabled ?? import.meta.content.compatibilityVersion === 3
}
