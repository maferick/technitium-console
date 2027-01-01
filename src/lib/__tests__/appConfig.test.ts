import { describe, it, expect } from 'vitest'
import {
  parseConfig, stripComments, formatConfig, configText, kindOf, isMap, labelFor, renameKey, removeKey,
  blankLike, itemKeys, sampleFor, newItem, itemTitle, linesToList, linesToNumbers, newSetting, Root, JsonObject,
} from '../appConfig'

// Shapes taken from the default configs of the apps in the Technitium store.
const FILTER_AAAA = '{"enableFilterAaaa":true,"defaultTtl":30,"bypassLocalZones":false,"bypassNetworks":[],"bypassDomains":[],"filterDomains":[]}'
const DNS64 = `{
  "appPreference": 30,
  "enableDns64": true,
  "networkGroupMap": { "::/0": "everyone" },
  "groups": [
    { "name": "everyone", "enableDns64": true, "dns64PrefixMap": { "0.0.0.0/0": "64:ff9b::/96", "10.0.0.0/8": null }, "excludedIpv6": ["::ffff:0:0/96"] }
  ]
}`
const DROP_REQUESTS = `{
  "enableBlocking": true,
  "allowedLocalEndPoints": [
    //when configured, will allow only requests coming via listed end points
  ],
  "blockedQuestions": [ { "name": "example.com", "blockZone": true }, { "type": "ANY" } ]
}`

describe('parseConfig', () => {
  it('gives a JSON object or list a form', () => {
    const p = parseConfig(FILTER_AAAA)
    expect(p.form).toBe(true)
    expect(p.form && p.value).toMatchObject({ enableFilterAaaa: true, defaultTtl: 30 })
    expect(parseConfig('[{"name":"default"}]').form).toBe(true)
  })
  it('reads a config that starts with a byte order mark', () => {
    expect(parseConfig('\uFEFF{"a":1}')).toEqual({ form: true, value: { a: 1 } })
  })
  it('gives plain text, an empty config and a single value no form', () => {
    expect(parseConfig('#This app requires no config.')).toEqual({ form: false, why: 'text' })
    expect(parseConfig('  \n')).toEqual({ form: false, why: 'empty' })
    expect(parseConfig('42')).toEqual({ form: false, why: 'scalar' })
    expect(parseConfig('{"a":')).toEqual({ form: false, why: 'text' })
  })
  it('recognises JSON with comments, and gives the value without them', () => {
    const p = parseConfig(DROP_REQUESTS)
    expect(p.form).toBe(false)
    expect(!p.form && p.why).toBe('comments')
    expect(!p.form && p.stripped).toEqual({
      enableBlocking: true, allowedLocalEndPoints: [],
      blockedQuestions: [{ name: 'example.com', blockZone: true }, { type: 'ANY' }],
    })
  })
})

describe('stripComments', () => {
  it('removes line and block comments', () => {
    expect(JSON.parse(stripComments('{ /* a */ "a": 1, // b\n "b": 2 }'))).toEqual({ a: 1, b: 2 })
  })
  it('leaves slashes inside strings alone', () => {
    expect(JSON.parse(stripComments('{"url":"https://example.com/a//b","re":"a\\"//b"} // end'))).toEqual({ url: 'https://example.com/a//b', re: 'a"//b' })
  })
})

describe('configText', () => {
  it('gives back the original text when nothing changed, comments and all', () => {
    const p = parseConfig(DROP_REQUESTS)
    const value = (!p.form && p.stripped) as Root
    expect(configText({ text: DROP_REQUESTS, value }, JSON.parse(JSON.stringify(value)))).toBe(DROP_REQUESTS)
    expect(configText({ text: FILTER_AAAA, value: JSON.parse(FILTER_AAAA) }, JSON.parse(FILTER_AAAA))).toBe(FILTER_AAAA)
  })
  it('writes indented JSON once something changed, keeping the order of the settings', () => {
    const value = JSON.parse(FILTER_AAAA)
    const out = configText({ text: FILTER_AAAA, value }, { ...value, defaultTtl: 60 })
    expect(out).toBe(formatConfig({ ...value, defaultTtl: 60 }))
    expect(Object.keys(JSON.parse(out))).toEqual(['enableFilterAaaa', 'defaultTtl', 'bypassLocalZones', 'bypassNetworks', 'bypassDomains', 'filterDomains'])
    expect(out).toContain('\n  "defaultTtl": 60,')
  })
})

describe('kindOf', () => {
  it('picks a control from the value', () => {
    expect(kindOf('enableFilterAaaa', true)).toBe('toggle')
    expect(kindOf('defaultTtl', 30)).toBe('number')
    expect(kindOf('name', 'everyone')).toBe('text')
    expect(kindOf('url', null)).toBe('text')
    expect(kindOf('bypassNetworks', [])).toBe('textList')
    expect(kindOf('excludedIpv6', ['::ffff:0:0/96'])).toBe('textList')
    expect(kindOf('ports', [53, 853])).toBe('numberList')
    expect(kindOf('groups', [{ name: 'a' }])).toBe('items')
    expect(kindOf('http', { endpoint: 'x', headers: {} })).toBe('group')
    expect(kindOf('networkGroupMap', { '::/0': 'everyone' })).toBe('map')
  })
  it('falls back to JSON for what a one-per-line box cannot hold', () => {
    expect(kindOf('blockListUrls', ['https://a', { url: 'https://b', blockAsNxDomain: true }])).toBe('raw')
    expect(kindOf('matrix', [[1, 2], [3]])).toBe('raw')
    expect(kindOf('notes', ['two\nlines'])).toBe('raw')
    expect(kindOf('padded', [' a '])).toBe('raw')
    expect(kindOf('blank', ['a', ''])).toBe('raw')
  })
})

describe('isMap', () => {
  it('treats user-chosen keys as entries and setting names as fields', () => {
    expect(isMap('groups', { 'custom-group': {} })).toBe(true)
    expect(isMap('zoneAliases', { 'example.com': ['a.example'] })).toBe(true)
    expect(isMap('networkGroupMap', { everyone: 'x' })).toBe(true)
    expect(isMap('headers', {})).toBe(true)
    expect(isMap('http', { endpoint: 'x', maxRetries: 3 })).toBe(false)
  })
})

describe('labelFor', () => {
  it('turns a setting name into words', () => {
    expect(labelFor('enableFilterAaaa')).toBe('Enable filter AAAA')
    expect(labelFor('defaultTtl')).toBe('Default TTL')
    expect(labelFor('bypassLocalZones')).toBe('Bypass local zones')
    expect(labelFor('enableDns64')).toBe('Enable DNS64')
    expect(labelFor('excludedIpv6')).toBe('Excluded IPv6')
    expect(labelFor('blockListUrls')).toBe('Block list URLs')
    expect(labelFor('webServerTlsCertificateFilePath')).toBe('Web server TLS certificate file path')
    expect(labelFor('dnssecValidation')).toBe('Dnssec validation')
  })
  it('leaves names that are data as written', () => {
    expect(labelFor('10.0.0.0/8')).toBe('10.0.0.0/8')
    expect(labelFor('example.com')).toBe('example.com')
    expect(labelFor('*')).toBe('*')
    expect(labelFor('')).toBe('')
  })
})

describe('renameKey and removeKey', () => {
  it('keep the other entries in place', () => {
    const m = { a: 1, b: 2, c: 3 }
    expect(Object.entries(renameKey(m, 'b', 'x'))).toEqual([['a', 1], ['x', 2], ['c', 3]])
    expect(Object.entries(removeKey(m, 'b'))).toEqual([['a', 1], ['c', 3]])
    expect(m).toEqual({ a: 1, b: 2, c: 3 })
  })
})

describe('new entries', () => {
  const checks: JsonObject[] = [
    { name: 'ping', type: 'ping', interval: 60, emailAlert: 'default' },
    { name: 'tcp80', type: 'tcp', interval: 60, port: 80, emailAlert: 'default' },
    { name: 'http', type: 'http', interval: 60, url: null, emailAlert: 'default' },
  ]
  it('blankLike empties a value and keeps its shape', () => {
    expect(blankLike('x')).toBe('')
    expect(blankLike(5)).toBe(0)
    expect(blankLike(true)).toBe(false)
    expect(blankLike(null)).toBe(null)
    expect(blankLike(['a'])).toEqual([])
    expect(blankLike({ name: 'a', on: true, nets: ['x'], prefixMap: { '10.0.0.0/8': null } })).toEqual({ name: '', on: false, nets: [], prefixMap: {} })
    expect(blankLike({ '10.0.0.0/8': 'x' })).toEqual({})
  })
  it('itemKeys separates the settings every item has from the ones only some have', () => {
    expect(itemKeys(checks)).toEqual({ required: ['name', 'type', 'interval', 'emailAlert'], optional: ['port', 'url'] })
  })
  it('newItem starts with the settings every item has', () => {
    expect(newItem(checks)).toEqual({ name: '', type: '', interval: 0, emailAlert: '' })
  })
  it('sampleFor follows the first item that has the setting', () => {
    expect(sampleFor(checks, 'port')).toBe(0)
    expect(sampleFor(checks, 'url')).toBe(null)
    expect(sampleFor(checks, 'nope')).toBe('')
  })
  it('itemTitle prefers a name', () => {
    expect(itemTitle({ enable: true, name: 'everyone' }, 0)).toBe('everyone')
    expect(itemTitle({ type: 'ANY' }, 1)).toBe('ANY')
    expect(itemTitle({ enable: true }, 2)).toBe('Item 3')
  })
  it('newSetting gives a starting value per type, and parses a JSON value', () => {
    expect(newSetting('Text')).toEqual({ ok: true, value: '' })
    expect(newSetting('Number')).toEqual({ ok: true, value: 0 })
    expect(newSetting('On/off')).toEqual({ ok: true, value: false })
    expect(newSetting('List')).toEqual({ ok: true, value: [] })
    expect(newSetting('JSON', '{"a":[1,null]}')).toEqual({ ok: true, value: { a: [1, null] } })
    expect(newSetting('JSON', '{oops')).toEqual({ ok: false })
  })
})

describe('one-per-line lists', () => {
  it('linesToList trims and drops blank lines', () => {
    expect(linesToList(' 10.0.0.0/8 \r\n\n192.168.0.0/16\n')).toEqual(['10.0.0.0/8', '192.168.0.0/16'])
    expect(linesToList('')).toEqual([])
  })
  it('linesToNumbers names the line that is not a number', () => {
    expect(linesToNumbers('53\n853\n')).toEqual({ ok: true, value: [53, 853] })
    expect(linesToNumbers('53\nabc')).toEqual({ ok: false, bad: 'abc' })
  })
})

describe('a real config, end to end', () => {
  it('survives being parsed and written back', () => {
    const p = parseConfig(DNS64)
    expect(p.form).toBe(true)
    const value = (p.form && p.value) as Root
    expect(JSON.parse(formatConfig(value))).toEqual(JSON.parse(DNS64))
    expect(formatConfig(value)).toBe(JSON.stringify(JSON.parse(DNS64), null, 2))
  })
})
