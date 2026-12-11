import { describe, expect, it as test } from 'vitest'

import { defaultLocaleFor, en, intlLocale, it, parseLocale, resolveLocale, strings } from './index'

/** Every leaf path in a strings table, with what kind of value it is. */
function leaves(table: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  if (table && typeof table === 'object') {
    for (const [key, value] of Object.entries(table)) {
      const path = prefix ? `${prefix}.${key}` : key
      if (value && typeof value === 'object') leaves(value, path).forEach((kind, p) => out.set(p, kind))
      else out.set(path, typeof value)
    }
  }
  return out
}

describe('Italian strings', () => {
  test('cover every English key, with the same kind of value', () => {
    const english = leaves(en)
    const italian = leaves(it)
    const missing = [...english.keys()].filter((path) => !italian.has(path))
    const extra = [...italian.keys()].filter((path) => !english.has(path))
    const wrongKind = [...english].filter(([path, kind]) => italian.has(path) && italian.get(path) !== kind).map(([p]) => p)
    expect({ missing, extra, wrongKind }).toEqual({ missing: [], extra: [], wrongKind: [] })
  })

  test('functions take the same number of arguments', () => {
    const fn = (table: unknown, path: string) =>
      path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], table) as (...a: unknown[]) => string
    const mismatched = [...leaves(en)]
      .filter(([, kind]) => kind === 'function')
      .map(([path]) => path)
      .filter((path) => fn(en, path).length !== fn(it, path).length)
    expect(mismatched).toEqual([])
  })
})

describe('locale choice', () => {
  test('the cookie wins when it holds a locale we have', () => {
    expect(resolveLocale('it', 'trip_builder')).toBe('it')
    expect(resolveLocale('en', 'booker')).toBe('en')
  })

  test('with no usable cookie, bookers start in Italian and everyone else in English', () => {
    expect(resolveLocale(undefined, 'booker')).toBe('it')
    expect(resolveLocale('fr', 'booker')).toBe('it')
    expect(resolveLocale(null, 'trip_builder')).toBe('en')
    expect(resolveLocale(null, null)).toBe('en')
    expect(defaultLocaleFor('owner')).toBe('en')
  })

  test('parses only en and it', () => {
    expect(parseLocale('it')).toBe('it')
    expect(parseLocale('IT')).toBeNull()
    expect(parseLocale('')).toBeNull()
  })

  test('lookup and Intl tags', () => {
    expect(strings('it').nav.signOut).toBe('Esci')
    expect(strings('en').nav.signOut).toBe('Sign out')
    expect(intlLocale('it')).toBe('it-IT')
  })
})
