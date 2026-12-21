// What Orca's request bridge accepts as an answer (it parses each answer with zod's z.json()):
// null, a boolean, a finite number, a string, an array of those, or a plain object whose every value is one.
// undefined (even as an object value), NaN, Infinity, a bigint, a Date, a Map or a class instance is refused
// with "answered with a non-JSON value". Slightly stricter than zod: an object from another realm is refused here.
// Returns the path of the first refused value, or null.
export function nonJsonPath(v: unknown, path = '$'): string | null {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return null
  if (typeof v === 'number') return Number.isFinite(v) ? null : `${path} (${v})`
  if (typeof v !== 'object') return `${path} (${typeof v})`
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const bad = nonJsonPath(v[i], `${path}[${i}]`)
      if (bad) return bad
    }
    return null
  }
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) return `${path} (${(v as object).constructor?.name ?? 'object'})`
  for (const [k, x] of Object.entries(v)) {
    const bad = nonJsonPath(x, `${path}.${k}`)
    if (bad) return bad
  }
  return null
}
