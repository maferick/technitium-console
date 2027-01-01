import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes, Download, RefreshCw, Trash2, Settings2 } from 'lucide-react'
import { getApps, getStoreApps, installApp, updateApp, uninstallApp, getAppConfig, setAppConfig } from '../lib/api'
import { Card, CardHead, Chip, Spinner, Modal, toast } from '../components/ui'
import AppConfigForm from '../components/AppConfigForm'
import { Root, parseConfig, configText } from '../lib/appConfig'

export default function Apps() {
  const qc = useQueryClient()
  const installed = useQuery({ queryKey: ['apps'], queryFn: getApps })
  const store = useQuery({ queryKey: ['storeApps'], queryFn: getStoreApps })
  const [cfgApp, setCfgApp] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const refresh = () => { qc.invalidateQueries({ queryKey: ['apps'] }); qc.invalidateQueries({ queryKey: ['storeApps'] }) }

  if (installed.isLoading || store.isLoading || !store.data) return <Spinner label="Loading apps…" />
  const inst = new Map((installed.data || []).map(a => [a.name, a.version]))
  const run = async (name: string, fn: Promise<any>, msg: string) => {
    setBusy(name); try { await fn; toast(msg); refresh() } catch (e: any) { toast(e?.message || 'Failed', 'err') } finally { setBusy('') }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold tracking-tight">DNS Apps</h1>
        <span className="font-mono text-xs text-mut">{inst.size} installed · {store.data.length} in store</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {store.data.map(a => {
          const cur = inst.get(a.name)
          const upd = cur && cur !== a.version
          const isBusy = busy === a.name
          return (
            <Card key={a.name} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 font-semibold text-txt"><Boxes size={17} className="text-accent" />{a.name}</div>
                {cur ? <Chip className="text-ok bg-ok/10">installed v{cur}</Chip> : <Chip className="text-mut bg-white/5">v{a.version}</Chip>}
              </div>
              <p className="mt-2 flex-1 text-[12.5px] leading-relaxed text-mut">{a.description}</p>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                {!cur && <button disabled={!!busy} onClick={() => run(a.name, installApp(a.name, a.url), `Installed ${a.name}`)} className="btn-primary !py-1.5 text-xs">{isBusy ? 'Installing…' : <><Download size={13} /> Install</>}</button>}
                {upd && <button disabled={!!busy} onClick={() => run(a.name, updateApp(a.name, a.url), `Updated ${a.name}`)} className="btn-ghost !py-1.5 text-xs !text-accent"><RefreshCw size={13} /> Update to v{a.version}</button>}
                {cur && <button onClick={() => setCfgApp(a.name)} className="btn-ghost !py-1.5 text-xs"><Settings2 size={13} /> Config</button>}
                {cur && <button disabled={!!busy} onClick={() => confirm(`Uninstall ${a.name}?`) && run(a.name, uninstallApp(a.name), `Uninstalled ${a.name}`)} className="btn-ghost ml-auto !py-1.5 text-xs !text-bad hover:!bg-bad/10"><Trash2 size={13} /></button>}
              </div>
            </Card>
          )
        })}
      </div>
      {cfgApp && <AppConfig name={cfgApp} onClose={() => setCfgApp(null)} />}
    </div>
  )
}

type Mode = 'form' | 'raw'

function AppConfig({ name, onClose }: { name: string; onClose: () => void }) {
  const [loaded, setLoaded] = useState<string | null>(null) // the config as the server has it
  const [mode, setMode] = useState<Mode>('raw')
  const [text, setText] = useState('')                       // what the Raw tab shows
  const [base, setBase] = useState<{ text: string; value: Root } | null>(null) // what the form was built from
  const [value, setValue] = useState<Root | null>(null)      // what the form shows
  const [formOk, setFormOk] = useState(true)
  const [busy, setBusy] = useState(false)
  const [loadErr, setLoadErr] = useState('')

  // Builds the form from a text. False when the text is not JSON.
  const openForm = (from: string) => {
    const p = parseConfig(from)
    const v = p.form ? p.value : p.stripped
    if (!v) return false
    setBase({ text: from, value: v }); setValue(v); setFormOk(true); setMode('form')
    return true
  }
  // Fetched on every open, outside the query cache: a cached answer never ran this, which
  // left the editor waiting forever when reopened within a few seconds.
  useEffect(() => {
    let live = true
    getAppConfig(name).then(c => {
      if (!live) return
      const t = c || ''
      setLoaded(t); setText(t)
      openForm(t)
    }).catch((e: any) => { if (live) setLoadErr(e?.message || 'Could not load the config.') })
    return () => { live = false }
  }, [name])

  // An untouched form gives back the text it was built from, so nothing is reformatted.
  const formText = () => base && value ? configText(base, value) : text
  const show = (m: Mode) => {
    if (m === mode) return
    if (m === 'raw') { setText(formText()); setMode('raw') }
    else if (!openForm(text)) toast('This is not valid JSON, so it cannot be shown as a form.', 'err')
  }
  const isJson = (t: string) => { const p = parseConfig(t); return p.form || p.why === 'comments' }
  const wasJson = loaded !== null && isJson(loaded)
  const hasForm = mode === 'form' || isJson(text)
  const comments = mode === 'form' && !!base && !parseConfig(base.text).form

  // A click beside the editor, Escape and the X all close it: ask first when that would drop edits.
  const current = () => mode === 'form' ? formText() : text
  const close = () => { if (loaded === null || current() === loaded || confirm('Discard the changes to this config?')) onClose() }

  const save = async () => {
    const out = current()
    if (mode === 'raw' && wasJson && !hasForm && !confirm('This is no longer valid JSON, so the app may reject it or stop working. Save anyway?')) return
    setBusy(true)
    try { await setAppConfig(name, out); toast('Config saved'); onClose() }
    catch (e: any) { toast(e?.message || 'Failed', 'err') } finally { setBusy(false) }
  }
  const tab = (m: Mode, label: string) =>
    <button type="button" onClick={() => show(m)} aria-pressed={mode === m}
      className={`rounded-lg px-3.5 py-1 text-[12.5px] font-semibold transition ${mode === m ? 'bg-surface3 text-accent shadow-[0_1px_0_rgba(255,255,255,.05)_inset]' : 'text-dim hover:text-white'}`}>{label}</button>

  return (
    <Modal open onClose={close} xwide title={`Configure · ${name}`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || loaded === null || (mode === 'form' && !formOk)} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      {loadErr ? <div className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-xs text-bad">{loadErr}</div> : loaded === null ? <Spinner /> : <>
        {(hasForm || wasJson) && <div className="mb-3 inline-flex gap-1 rounded-xl border border-line bg-surface2/60 p-1">{tab('form', 'Form')}{tab('raw', 'Raw')}</div>}
        {comments && <Note warn>This config has comments. A form cannot keep them: saving a change made here removes them. Use Raw to keep them.</Note>}
        {mode === 'form' && value
          ? <AppConfigForm value={value} onChange={setValue} onValidity={setFormOk} />
          : <>
            {!hasForm && <Note>{text.trim() === '' ? 'This app has no config.' : wasJson ? 'This is not valid JSON at the moment, so it has no form.' : 'This app keeps its config as plain text, not JSON, so it has no form.'}</Note>}
            <textarea className="input min-h-[300px] w-full font-mono !text-[12px]" value={text} onChange={e => setText(e.target.value)} spellCheck={false} aria-label="Config" />
          </>}
      </>}
    </Modal>
  )
}

const Note = ({ children, warn }: { children: string; warn?: boolean }) =>
  <div className={`mb-3 rounded-lg border px-3 py-2 text-xs ${warn ? 'border-warn/30 bg-warn/10 text-warn' : 'border-line bg-surface2/40 text-mut'}`}>{children}</div>
