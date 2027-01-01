import { ReactNode, createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react'
import { Toggle, toast } from './ui'
import {
  Json, JsonObject, Root, isObject, kindOf, labelFor, blankLike, itemKeys, sampleFor, newItem, itemTitle,
  renameKey, removeKey, linesToList, linesToNumbers, formatConfig, newSetting, SETTING_TYPES, SettingType,
} from '../lib/appConfig'

// A form generated from a DNS app's JSON config. Nothing here knows any particular app: the
// control for each value follows from the value itself (see kindOf in lib/appConfig).

// Fields that can hold text the config cannot take (a half-typed number, broken JSON) report
// it here, so the editor can hold back Save until they are fixed.
const Validity = createContext<(id: string, ok: boolean) => void>(() => {})
function useValidity(ok: boolean) {
  const id = useId()
  const report = useContext(Validity)
  useEffect(() => { report(id, ok); return () => report(id, true) }, [id, ok, report])
}

export default function AppConfigForm({ value, onChange, onValidity }: { value: Root; onChange: (v: Root) => void; onValidity: (ok: boolean) => void }) {
  const [was] = useState<Root>(value) // the config as it was when the form opened
  const bad = useRef(new Set<string>())
  const notify = useRef(onValidity)
  notify.current = onValidity
  const report = useCallback((id: string, ok: boolean) => {
    const before = bad.current.size === 0
    if (ok) bad.current.delete(id); else bad.current.add(id)
    const after = bad.current.size === 0
    if (before !== after) notify.current(after)
  }, [])
  const set = onChange as (v: Json) => void
  return (
    <Validity.Provider value={report}>
      {isObject(value) && (Object.keys(value).length === 0 || kindOf('', value) === 'group')
        ? <Fields value={value} was={isObject(was) ? was : undefined} onChange={set} />
        : <Value k="" label="Entries" value={value} was={was} onChange={set} bare />}
    </Validity.Provider>
  )
}

// ---- layout ----

const labelCls = 'min-w-0 break-words text-[13px] text-dim'
const iconBtn = 'shrink-0 rounded-md p-1 text-mut/70 transition hover:bg-white/10 hover:text-bad'
const chipBtn = 'rounded-md border border-line2 bg-surface2 px-2 py-0.5 text-[11.5px] text-dim transition hover:bg-surface3 hover:text-white'

function Line({ label, k, children, onRemove }: { label: string; k: string; children: ReactNode; onRemove?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className={labelCls} title={k}>{label}</span>
      <div className="flex shrink-0 items-center gap-1.5">{children}{onRemove && <Remove onClick={onRemove} what={label} />}</div>
    </div>
  )
}

function Block({ label, k, hint, children, onRemove }: { label: string; k: string; hint?: string; children: ReactNode; onRemove?: () => void }) {
  return (
    <div className="py-2.5">
      {(label || hint || onRemove) && (
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <span className={labelCls} title={k}>{label}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-mut">{hint}{onRemove && <Remove onClick={onRemove} what={label} />}</span>
        </div>
      )}
      {children}
    </div>
  )
}

const Remove = ({ onClick, what }: { onClick: () => void; what: string }) =>
  <button type="button" onClick={onClick} className={iconBtn} title={`Remove ${what}`} aria-label={`Remove ${what}`}><X size={14} /></button>

// ---- one value ----

interface ValueProps {
  k: string
  label: string
  value: Json
  /** The same value when the form opened; undefined for something added since. */
  was: Json | undefined
  onChange: (v: Json) => void
  onRemove?: () => void
  /** Empty means "not set" (null) and not empty text. */
  nullable?: boolean
  /** Without its own label row: the value is the whole form, or sits under a heading already. */
  bare?: boolean
}

function Value({ k, label, value, was, onChange, onRemove, nullable, bare }: ValueProps) {
  const kind = kindOf(k, value)
  const shown = bare ? '' : label
  switch (kind) {
    case 'toggle':
      return <Line label={label} k={k} onRemove={onRemove}><Toggle on={value as boolean} set={onChange} label={label} /></Line>
    case 'number':
      return <Line label={label} k={k} onRemove={onRemove}><NumberInput value={value as number} onChange={onChange} label={label} /></Line>
    case 'text':
      return <TextValue k={k} label={label} shown={shown} value={(value as string | null) ?? ''} canBeNull={value === null || was === null || !!nullable} onChange={onChange} onRemove={onRemove} />
    case 'textList':
      return <Block label={shown} k={k} hint="one per line" onRemove={onRemove}><ListInput value={value as string[]} onChange={onChange} label={label} /></Block>
    case 'numberList':
      return <Block label={shown} k={k} hint="one number per line" onRemove={onRemove}><ListInput value={value as number[]} onChange={onChange} label={label} numeric /></Block>
    case 'group':
      return <Block label={shown} k={k} onRemove={onRemove}><Nest><Fields value={value as JsonObject} was={isObject(was) ? was : undefined} onChange={onChange} /></Nest></Block>
    case 'map':
      return <Block label={shown} k={k} onRemove={onRemove}><MapInput value={value as JsonObject} was={isObject(was) ? was : undefined} onChange={onChange} /></Block>
    case 'items':
      return <Block label={shown} k={k} onRemove={onRemove}><ItemsInput value={value as JsonObject[]} was={Array.isArray(was) ? was : undefined} onChange={onChange} /></Block>
    default:
      return <Block label={shown} k={k} hint="JSON" onRemove={onRemove}><RawInput value={value} onChange={onChange} label={label} /></Block>
  }
}

const isLong = (s: string) => s.length > 40 || s.includes('\n')

/** Short text on one line, long text in a box of its own. Decided once, so the field does not swap under the cursor while typing. */
function TextValue({ k, label, shown, value, canBeNull, onChange, onRemove }: { k: string; label: string; shown: string; value: string; canBeNull: boolean; onChange: (v: Json) => void; onRemove?: () => void }) {
  const [area] = useState(isLong(value))
  return area
    ? <Block label={shown} k={k} onRemove={onRemove}><TextInput value={value} canBeNull={canBeNull} onChange={onChange} label={label} area /></Block>
    : <Line label={label} k={k} onRemove={onRemove}><TextInput value={value} canBeNull={canBeNull} onChange={onChange} label={label} /></Line>
}
const Nest = ({ children }: { children: ReactNode }) => <div className="border-l-2 border-line pl-4">{children}</div>

interface Suggestion { key: string; make: () => Json }

/** The settings of one object, in the order the config has them. Any can be removed, and more can be added. */
function Fields({ value, was, onChange, suggest, nullHint }: {
  value: JsonObject; was: JsonObject | undefined; onChange: (v: Json) => void
  /** Settings to offer with one click: the ones other items of the same list have. */
  suggest?: Suggestion[]
  nullHint?: (key: string) => boolean
}) {
  const keys = Object.keys(value)
  return (
    <div className="divide-y divide-line/70">
      {keys.length === 0 && <div className="py-2.5 text-[12px] text-mut">No settings.</div>}
      {keys.map(key => (
        <Value key={key} k={key} label={labelFor(key)} value={value[key]} was={was?.[key]}
          nullable={nullHint?.(key)}
          onChange={v => onChange({ ...value, [key]: v })}
          onRemove={() => onChange(removeKey(value, key))} />
      ))}
      <AddSetting taken={key => key in value} suggest={suggest} onAdd={(key, v) => onChange({ ...value, [key]: v })} />
    </div>
  )
}

/** Adds a setting the config does not have yet: a suggested one, or any name with a value of a chosen type. */
function AddSetting({ taken, suggest, onAdd }: { taken: (key: string) => boolean; suggest?: Suggestion[]; onAdd: (key: string, v: Json) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<SettingType>('Text')
  const [json, setJson] = useState('')
  const add = () => {
    const key = name.trim()
    if (!key) return
    if (taken(key)) return toast(`"${key}" is already there`, 'err')
    const v = newSetting(type, json)
    if (!v.ok) return toast('The value is not valid JSON', 'err')
    onAdd(key, v.value)
    setName(''); setJson(''); setOpen(false)
  }
  return (
    <div className="py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {suggest?.map(sg => <button key={sg.key} type="button" title={sg.key} className={chipBtn} onClick={() => onAdd(sg.key, sg.make())}>+ {labelFor(sg.key)}</button>)}
        <button type="button" className={chipBtn} aria-expanded={open} onClick={() => setOpen(o => !o)}>+ Add setting</button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 rounded-xl border border-line bg-surface2/40 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input className="input min-w-0 flex-1 !py-1.5 !text-[12.5px]" value={name} placeholder="settingName" aria-label="Setting name" spellCheck={false} autoComplete="off" autoFocus
              onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && type !== 'JSON') { e.preventDefault(); add() } }} />
            <select className="input !py-1.5 !text-[12.5px]" value={type} aria-label="Type" onChange={e => setType(e.target.value as SettingType)}>
              {SETTING_TYPES.map(t => <option key={t} value={t}>{t === 'JSON' ? 'JSON value' : t}</option>)}
            </select>
            <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={!name.trim()} onClick={add}><Plus size={13} /> Add</button>
          </div>
          {type === 'JSON' && <textarea className="input w-full !text-[12px]" rows={4} value={json} aria-label="JSON value" spellCheck={false}
            placeholder={'any JSON: { "a": 1 }, [ ... ], "text", null'} onChange={e => setJson(e.target.value)} />}
        </div>
      )}
    </div>
  )
}

// ---- inputs ----

function TextInput({ value, canBeNull, onChange, label, area }: { value: string; canBeNull: boolean; onChange: (v: Json) => void; label: string; area?: boolean }) {
  const set = (t: string) => onChange(t === '' && canBeNull ? null : t)
  const placeholder = canBeNull ? 'not set' : ''
  return area
    ? <textarea className="input w-full !text-[12.5px]" rows={Math.min(6, Math.max(2, Math.ceil(value.length / 70)))} value={value} placeholder={placeholder}
      aria-label={label} spellCheck={false} onChange={e => set(e.target.value)} />
    : <input className="input w-64 max-w-full !py-1.5 !text-[12.5px]" value={value} placeholder={placeholder} aria-label={label}
      spellCheck={false} autoComplete="off" onChange={e => set(e.target.value)} />
}

function NumberInput({ value, onChange, label }: { value: number; onChange: (v: Json) => void; label: string }) {
  const [text, setText] = useState(String(value))
  const ok = text.trim() !== '' && Number.isFinite(Number(text))
  useValidity(ok)
  return (
    <input className={`input w-28 !py-1.5 text-right !text-[12.5px] ${ok ? '' : '!border-bad focus:!ring-bad/20'}`} inputMode="decimal" value={text}
      aria-label={label} aria-invalid={!ok} title={ok ? undefined : 'Not a number'} autoComplete="off"
      onChange={e => {
        const t = e.target.value
        setText(t)
        if (t.trim() !== '' && Number.isFinite(Number(t))) onChange(Number(t))
      }} />
  )
}

function ListInput({ value, onChange, label, numeric }: { value: (string | number)[]; onChange: (v: Json) => void; label: string; numeric?: boolean }) {
  const [text, setText] = useState(value.join('\n'))
  const parsed = numeric ? linesToNumbers(text) : null
  const ok = !parsed || parsed.ok
  useValidity(ok)
  const lines = text.split('\n').length
  return (
    <>
      <textarea className={`input w-full !text-[12.5px] ${ok ? '' : '!border-bad'}`} rows={Math.min(8, Math.max(2, lines))} value={text}
        aria-label={label} aria-invalid={!ok} spellCheck={false} placeholder="empty"
        onChange={e => {
          const t = e.target.value
          setText(t)
          if (!numeric) return onChange(linesToList(t))
          const n = linesToNumbers(t)
          if (n.ok) onChange(n.value)
        }} />
      {parsed && !parsed.ok && <div className="mt-1 text-[11px] text-bad">Not a number: {parsed.bad}</div>}
    </>
  )
}

/** A value with no better control (a list that mixes types, a list of lists): edited as JSON. */
function RawInput({ value, onChange, label }: { value: Json; onChange: (v: Json) => void; label: string }) {
  const [text, setText] = useState(formatConfig(value))
  const [err, setErr] = useState('')
  useValidity(!err)
  return (
    <>
      <textarea className={`input w-full !text-[12px] ${err ? '!border-bad' : ''}`} rows={Math.min(10, Math.max(3, text.split('\n').length))} value={text}
        aria-label={label} aria-invalid={!!err} spellCheck={false}
        onChange={e => {
          const t = e.target.value
          setText(t)
          try { onChange(JSON.parse(t)); setErr('') } catch { setErr('Not valid JSON') }
        }} />
      {err && <div className="mt-1 text-[11px] text-bad">{err}</div>}
    </>
  )
}

// ---- a name -> value map (networks, domains, group names) ----

const inline = (key: string, v: Json) => ['toggle', 'number', 'text'].includes(kindOf(key, v))

function MapInput({ value, was, onChange }: { value: JsonObject; was: JsonObject | undefined; onChange: (v: Json) => void }) {
  const [name, setName] = useState('')
  const entries = Object.entries(value)
  const add = () => {
    const key = name.trim()
    if (!key) return
    if (key in value) return toast(`"${key}" is already in the list`, 'err')
    const sample = entries.length ? entries[0][1] : ''
    onChange({ ...value, [key]: blankLike(sample) })
    setName('')
  }
  const rename = (from: string, to: string) => {
    if (to in value) { toast(`"${to}" is already in the list`, 'err'); return false }
    onChange(renameKey(value, from, to))
    return true
  }
  // An entry of an emptied map can hold null too when the others did.
  const anyNull = entries.some(([, v]) => v === null) || (!!was && Object.values(was).some(v => v === null))
  return (
    <div className="space-y-2">
      {entries.length === 0 && <div className="text-[12px] text-mut">No entries.</div>}
      {entries.map(([key, v]) => inline(key, v) ? (
        <div key={key} className="flex items-center gap-2">
          <KeyInput name={key} onRename={to => rename(key, to)} />
          <span className="text-mut">→</span>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
            <MapValue k={key} value={v} was={was?.[key]} nullable={anyNull} onChange={x => onChange({ ...value, [key]: x })} />
            <Remove onClick={() => onChange(removeKey(value, key))} what={key} />
          </div>
        </div>
      ) : (
        <div key={key} className="rounded-xl border border-line bg-surface2/40">
          <div className="flex items-center gap-2 px-3 py-2">
            <KeyInput name={key} onRename={to => rename(key, to)} />
            <span className="flex-1" />
            <Remove onClick={() => onChange(removeKey(value, key))} what={key} />
          </div>
          <div className="border-t border-line px-3">
            <Value k={key} label={key} value={v} was={was?.[key]} onChange={x => onChange({ ...value, [key]: x })} bare />
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <input className="input w-56 max-w-full !py-1.5 !text-[12.5px]" value={name} placeholder="new entry" aria-label="New entry name" spellCheck={false} autoComplete="off"
          onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={!name.trim()} onClick={add}><Plus size={13} /> Add</button>
      </div>
    </div>
  )
}

function MapValue({ k, value, was, nullable, onChange }: { k: string; value: Json; was: Json | undefined; nullable: boolean; onChange: (v: Json) => void }) {
  if (typeof value === 'boolean') return <Toggle on={value} set={onChange} label={k} />
  if (typeof value === 'number') return <NumberInput value={value} onChange={onChange} label={k} />
  return <TextInput value={(value as string | null) ?? ''} canBeNull={value === null || was === null || nullable} onChange={onChange} label={k} />
}

/** An entry's name. Applied on leaving the field, so a half-typed name never collides with another entry. */
function KeyInput({ name, onRename }: { name: string; onRename: (to: string) => boolean }) {
  const [text, setText] = useState(name)
  const commit = () => {
    const to = text.trim()
    if (to === name) return setText(name)
    if (!to || !onRename(to)) setText(name)
  }
  return <input className="input w-56 max-w-full !py-1.5 !text-[12.5px]" value={text} aria-label="Entry name" spellCheck={false} autoComplete="off"
    onChange={e => setText(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }} />
}

// ---- a list of objects (groups, health checks, forwarders) ----

let nextRow = 1
interface Row { id: number; was: JsonObject | undefined; open: boolean }

function ItemsInput({ value, was, onChange }: { value: JsonObject[]; was: Json[] | undefined; onChange: (v: Json) => void }) {
  // One row per item, in step with the list. The id keeps each item's fields (and what they
  // were when the form opened) attached to it when an item above it is removed.
  const [rows, setRows] = useState<Row[]>(() => value.map((_, i) => ({ id: nextRow++, was: isObject(was?.[i]) ? was![i] as JsonObject : undefined, open: value.length === 1 })))
  const list = rows.length === value.length ? rows : value.map((_, i) => rows[i] ?? { id: nextRow++, was: undefined, open: false })
  const { optional } = itemKeys(value)
  const nullHint = (key: string) => value.some(it => it[key] === null)
  const setItem = (i: number, item: Json) => onChange(value.map((it, j) => j === i ? item : it))
  const remove = (i: number) => { setRows(list.filter((_, j) => j !== i)); onChange(value.filter((_, j) => j !== i)) }
  const add = () => { setRows([...list, { id: nextRow++, was: undefined, open: true }]); onChange([...value, newItem(value)]) }
  const toggle = (i: number) => setRows(list.map((r, j) => j === i ? { ...r, open: !r.open } : r))
  return (
    <div className="space-y-2">
      {value.map((item, i) => {
        const row = list[i]
        const missing = optional.filter(key => !(key in item))
        return (
          <div key={row.id} className="rounded-xl border border-line bg-surface2/40">
            <div className="flex items-center gap-2 px-3 py-2">
              <button type="button" onClick={() => toggle(i)} aria-expanded={row.open} className="flex min-w-0 flex-1 items-center gap-2 text-left text-dim transition hover:text-white">
                {row.open ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" />}
                <span className="truncate font-mono text-[12.5px] text-txt">{itemTitle(item, i)}</span>
                {!row.open && <span className="shrink-0 text-[11px] text-mut">{Object.keys(item).length} settings</span>}
              </button>
              <button type="button" onClick={() => remove(i)} className={iconBtn} title="Remove" aria-label={`Remove ${itemTitle(item, i)}`}><Trash2 size={14} /></button>
            </div>
            {row.open && (
              <div className="border-t border-line px-3">
                <Fields value={item} was={row.was} onChange={v => setItem(i, v)} nullHint={nullHint}
                  suggest={missing.map(key => ({ key, make: () => sampleFor(value, key) }))} />
              </div>
            )}
          </div>
        )
      })}
      <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={add}><Plus size={13} /> Add</button>
    </div>
  )
}
