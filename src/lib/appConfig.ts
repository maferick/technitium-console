// A DNS app's config is free text that the app parses itself. Of the apps in the store,
// most use a JSON object, one a JSON list, one JSON with // comments, and a few only a
// plain-text note. This module decides whether a config can be edited as a form, and holds
// the pure helpers the form uses to read and change the value.

export type Json = null | boolean | number | string | Json[] | JsonObject
export interface JsonObject { [key: string]: Json }
export type Root = JsonObject | Json[]

export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v)
const isRoot = (v: unknown): v is Root => isObject(v) || Array.isArray(v)

export type Parsed =
  | { form: true; value: Root }
  | {
    form: false
    /** empty: nothing to edit. text: not JSON. scalar: JSON, but a single value. comments: JSON once its comments are removed. */
    why: 'empty' | 'text' | 'scalar' | 'comments'
    /** The value without its comments, when `why` is 'comments'. */
    stripped?: Root
  }

/** Removes // and block comments that are outside strings. */
export function stripComments(text: string): string {
  let out = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1]
    if (inString) {
      out += c
      if (c === '\\') { out += next ?? ''; i++ } else if (c === '"') inString = false
    } else if (c === '"') { inString = true; out += c }
    else if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n' }
    else if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 1 }
    else out += c
  }
  return out
}

/** Whether a config can be shown as a form, and the value to show. */
export function parseConfig(text: string): Parsed {
  const t = text.replace(/^\uFEFF/, '')
  if (t.trim() === '') return { form: false, why: 'empty' }
  try {
    const v = JSON.parse(t)
    return isRoot(v) ? { form: true, value: v } : { form: false, why: 'scalar' }
  } catch { /* not plain JSON: see whether it is JSON with comments */ }
  try {
    const v = JSON.parse(stripComments(t))
    if (isRoot(v)) return { form: false, why: 'comments', stripped: v }
  } catch { /* plain text */ }
  return { form: false, why: 'text' }
}

export const formatConfig = (value: Json): string => JSON.stringify(value, null, 2)
export const sameJson = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * The text to save for a value edited as a form. An unchanged value gives back the text it
 * was read from, so opening and saving never reformats a config or drops its comments.
 */
export const configText = (base: { text: string; value: Root }, value: Root): string =>
  sameJson(base.value, value) ? base.text : formatConfig(value)

// ---- what kind of control a value gets ----

export type Kind = 'toggle' | 'number' | 'text' | 'textList' | 'numberList' | 'group' | 'map' | 'items' | 'raw'

// A key the app defines (enableDns64) as opposed to one the user made up (10.0.0.0/8).
const SETTING_KEY = /^[a-z][a-zA-Z0-9]*$/

/**
 * An object whose keys are data (networks, domains, group names) and not setting names:
 * entries can be added and removed, and keys are shown as written.
 */
export function isMap(key: string, v: JsonObject): boolean {
  const keys = Object.keys(v)
  return keys.length === 0 || /Maps?$/.test(key) || keys.some(k => !SETTING_KEY.test(k))
}

export function kindOf(key: string, v: Json): Kind {
  if (v === null || typeof v === 'string') return 'text'
  if (typeof v === 'boolean') return 'toggle'
  if (typeof v === 'number') return 'number'
  if (Array.isArray(v)) {
    if (v.every(x => typeof x === 'string')) return v.some(x => /[\r\n]/.test(x as string) || x !== (x as string).trim() || x === '') ? 'raw' : 'textList' // also an empty list
    if (v.every(x => typeof x === 'number')) return 'numberList'
    if (v.every(isObject)) return 'items'
    return 'raw'
  }
  return isMap(key, v) ? 'map' : 'group'
}

// ---- labels ----

const UPPER = new Set(['aaaa', 'acl', 'api', 'asn', 'ca', 'cidr', 'cname', 'csv', 'db', 'dns', 'dns64', 'ecs', 'ede', 'edns', 'fqdn',
  'http', 'https', 'id', 'ip', 'json', 'mac', 'mx', 'ns', 'nx', 'ptr', 'smtp', 'soa', 'sql', 'srv', 'ssl', 'tcp', 'tls', 'ttl', 'txt', 'udp', 'uri', 'url'])
const SPECIAL: Record<string, string> = { ipv4: 'IPv4', ipv6: 'IPv6', ips: 'IPs', ids: 'IDs', urls: 'URLs', ttls: 'TTLs', doh: 'DoH', dot: 'DoT', doq: 'DoQ' }

/** "enableFilterAaaa" -> "Enable filter AAAA". Keys that are not setting names are returned as written. */
export function labelFor(key: string): string {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key) && !/^[A-Za-z0-9]+([_-][A-Za-z0-9]+)+$/.test(key)) return key
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_-]+/).filter(Boolean)
    .map(w => w.toLowerCase())
    .map(w => SPECIAL[w] ?? (UPPER.has(w) ? w.toUpperCase() : w))
  if (words.length === 0) return key
  const first = words[0]
  if (first === first.toLowerCase()) words[0] = first[0].toUpperCase() + first.slice(1)
  return words.join(' ')
}

// ---- changing an object's keys, keeping their order ----

export function renameKey(obj: JsonObject, from: string, to: string): JsonObject {
  const out: JsonObject = {}
  for (const [k, v] of Object.entries(obj)) out[k === from ? to : k] = v
  return out
}

export function removeKey(obj: JsonObject, key: string): JsonObject {
  const { [key]: _gone, ...kept } = obj
  return kept
}

// ---- new entries ----

/** An empty value of the same shape: what a new list item or map entry starts as. */
export function blankLike(v: Json, key = ''): Json {
  if (v === null) return null
  if (typeof v === 'boolean') return false
  if (typeof v === 'number') return 0
  if (typeof v === 'string') return ''
  if (Array.isArray(v)) return []
  if (isMap(key, v)) return {}
  const out: JsonObject = {}
  for (const [k, x] of Object.entries(v)) out[k] = blankLike(x, k)
  return out
}

export const SETTING_TYPES = ['Text', 'Number', 'On/off', 'List', 'JSON'] as const
export type SettingType = typeof SETTING_TYPES[number]

/** The starting value of a setting added by hand. 'JSON' takes any JSON value as typed. */
export function newSetting(type: SettingType, json = ''): { ok: true; value: Json } | { ok: false } {
  if (type !== 'JSON') return { ok: true, value: type === 'Text' ? '' : type === 'Number' ? 0 : type === 'On/off' ? false : [] }
  try { return { ok: true, value: JSON.parse(json) } } catch { return { ok: false } }
}

/** Keys every item of a list has, and keys only some have, each in first-seen order. */
export function itemKeys(items: JsonObject[]): { required: string[]; optional: string[] } {
  const all: string[] = []
  for (const it of items) for (const k of Object.keys(it)) if (!all.includes(k)) all.push(k)
  const required = all.filter(k => items.every(it => k in it))
  return { required, optional: all.filter(k => !required.includes(k)) }
}

/** A blank value for `key`, shaped like the first item that has it. */
export function sampleFor(items: JsonObject[], key: string): Json {
  const from = items.find(it => key in it)
  return from ? blankLike(from[key], key) : ''
}

/** A new item for a list: the keys every existing item has, blank. Optional keys are added by the user. */
export function newItem(items: JsonObject[]): JsonObject {
  const out: JsonObject = {}
  for (const k of itemKeys(items).required) out[k] = sampleFor(items, k)
  return out
}

const TITLE_KEYS = ['name', 'title', 'domain', 'zone', 'group', 'description', 'id']
/** A short name for a list item: its name-like field, else its first text field, else its position. */
export function itemTitle(item: JsonObject, index: number): string {
  for (const k of TITLE_KEYS) { const v = item[k]; if (typeof v === 'string' && v.trim()) return v }
  for (const v of Object.values(item)) if (typeof v === 'string' && v.trim()) return v
  return `Item ${index + 1}`
}

// ---- one-per-line lists ----

export const linesToList = (text: string): string[] => text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)

export function linesToNumbers(text: string): { ok: true; value: number[] } | { ok: false; bad: string } {
  const value: number[] = []
  for (const line of linesToList(text)) {
    const n = Number(line)
    if (!Number.isFinite(n)) return { ok: false, bad: line }
    value.push(n)
  }
  return { ok: true, value }
}
