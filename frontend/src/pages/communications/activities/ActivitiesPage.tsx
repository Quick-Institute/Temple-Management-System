import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react'
import {useTranslation} from 'react-i18next'
import {useSearchParams} from 'react-router-dom'
import {CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, Plus, Search, SlidersHorizontal, Users, X} from 'lucide-react'
import {useActiveTemple} from '../../../hooks/useActiveTemple'
import {usePermissions} from '../../../hooks/usePermissions'
import {communicationsApi, type CommunicationEvent, type EventInput, type EventStatus} from '../../../services/communicationsApi'
import '../communications-ui.css'

const PAGE_SIZE = 8
const EMPTY: EventInput = {title: '', description: '', category: 'Religious Programme', venue: '', startAt: '', endAt: null, isRecurring: false, recurrenceRule: {}, audience: {type: 'all_families'}}
const STATUS_LABEL: Record<EventStatus, string> = {draft: 'Draft', pending_approval: 'Legacy: awaiting approval', approved: 'Legacy: approved', published: 'Published', cancelled: 'Cancelled', rejected: 'Legacy: rejected'}
const toLocalInput = (value?: string | null) => {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const fmtDate = (value: string) => new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'}).format(new Date(value))
const fmtTime = (value: string) => new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'}).format(new Date(value))
const asInputDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`

const ActivitiesPage = () => {
  const {t} = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedEventId = searchParams.get('eventId')
  const handledDeepLink = useRef<string | null>(null)
  const statusLabels: Record<EventStatus,string> = {draft:t('communications.status.draft'),pending_approval:t('communications.status.legacyPending'),approved:t('communications.status.legacyApproved'),published:t('communications.status.published'),cancelled:t('communications.status.cancelled'),rejected:t('communications.status.legacyRejected')}
  const {temple} = useActiveTemple()
  const {can, canEdit} = usePermissions()
  const canManage = canEdit('manageAnnouncements')
  const canView = can('manageAnnouncements')
  const templeId = temple?.id
  const [items, setItems] = useState<CommunicationEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [mode, setMode] = useState<'list'|'calendar'>('list')
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [formOpen, setFormOpen] = useState(false)
  const [selectedEvent, setSelectedEvent] = useState<CommunicationEvent|null>(null)
  const [editing, setEditing] = useState<CommunicationEvent|null>(null)
  const [form, setForm] = useState<EventInput>(EMPTY)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!templeId || !canView) { setItems([]); setLoading(false); return }
    setLoading(true); setLoadError('')
    try { setItems(await communicationsApi.events.list(templeId)) }
    catch (error) { setLoadError(error instanceof Error ? error.message : 'Activities could not be loaded.') }
    finally { setLoading(false) }
  }, [templeId, canView])
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timer)
  }, [load])

  useEffect(() => {
    if (!requestedEventId) { handledDeepLink.current = null; return }
    if (loading || !templeId || handledDeepLink.current === requestedEventId) return
    handledDeepLink.current = requestedEventId
    const requested = items.find(item => item.id === requestedEventId)
    const timer = requested ? window.setTimeout(() => setSelectedEvent(requested), 0) : undefined
    const next = new URLSearchParams(searchParams)
    next.delete('eventId')
    setSearchParams(next, {replace: true})
    return () => { if (timer) window.clearTimeout(timer) }
  }, [requestedEventId, loading, templeId, items, searchParams, setSearchParams])

  const categories = useMemo(() => [...new Set(items.map(item => item.category).filter((value): value is string => Boolean(value)))].sort(), [items])
  const filtered = useMemo(() => items.filter(item => {
    const matchesText = `${item.title} ${item.description ?? ''} ${item.venue ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
    return matchesText && (statusFilter === 'all' || item.status === statusFilter) && (categoryFilter === 'all' || item.category === categoryFilter)
  }).sort((a,b) => a.startAt.localeCompare(b.startAt)), [items, search, statusFilter, categoryFilter])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageItems = filtered.slice((page-1)*PAGE_SIZE, page*PAGE_SIZE)

  const openCreate = () => { setEditing(null); setForm({...EMPTY}); setFormError(''); setFormOpen(true) }
  const openEdit = (item: CommunicationEvent) => {
    setEditing(item); setForm({title:item.title, description:item.description ?? '', category:item.category ?? 'General', venue:item.venue ?? '', startAt:toLocalInput(item.startAt), endAt:item.endAt ? toLocalInput(item.endAt) : null, isRecurring:item.isRecurring, recurrenceRule:item.recurrenceRule ?? {}, audience:item.audience ?? {type:'all_families'}}); setFormError(''); setFormOpen(true)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setFormError('')
    if (!templeId) return setFormError('Choose an active temple before saving.')
    if (!form.title.trim()) return setFormError('Enter an activity title.')
    if (!form.startAt || Number.isNaN(new Date(form.startAt).getTime())) return setFormError('Choose a valid start date and time.')
    if (form.endAt && new Date(form.endAt) <= new Date(form.startAt)) return setFormError('The end must be later than the start.')
    setSaving(true)
    const payload: EventInput = {...form, title:form.title.trim(), description:form.description?.trim() || null, category:form.category?.trim() || null, venue:form.venue?.trim() || null, startAt:new Date(form.startAt).toISOString(), endAt:form.endAt ? new Date(form.endAt).toISOString() : null}
    try {
      if (editing) await communicationsApi.events.update(templeId, editing.id, payload)
      else await communicationsApi.events.create(templeId, payload)
      setFormOpen(false); setNotice(editing ? 'Activity updated.' : 'Activity saved as a draft.'); await load()
    } catch(error) { setFormError(error instanceof Error ? error.message : 'Could not save this activity.') }
    finally { setSaving(false) }
  }
  const changeStatus = async (item: CommunicationEvent, status: EventStatus) => {
    if (!templeId) return
    if (status === 'cancelled' && !window.confirm(`Cancel “${item.title}”?`)) return
    try { await communicationsApi.events.update(templeId, item.id, {status}); setNotice(`Activity ${statusLabels[status].toLowerCase()}.`); await load() }
    catch(error) { setLoadError(error instanceof Error ? error.message : 'Could not change activity status.') }
  }
  const remove = async (item: CommunicationEvent) => {
    if (!templeId || !window.confirm(`Permanently delete “${item.title}”? This cannot be undone.`)) return
    try { await communicationsApi.events.remove(templeId,item.id); setNotice('Activity deleted.'); await load() }
    catch(error) { setLoadError(error instanceof Error ? error.message : 'Could not delete this activity.') }
  }

  const monthCells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
    const count = new Date(month.getFullYear(), month.getMonth()+1, 0).getDate()
    return [...Array.from({length:first},()=>0), ...Array.from({length:count},(_,i)=>i+1)]
  }, [month])
  const activitiesOn = (day: number) => {
    if (!day) return []
    const date = asInputDate(new Date(month.getFullYear(), month.getMonth(), day))
    return items.filter(item => item.status === 'published' && item.startAt.slice(0,10) <= date && (item.endAt?.slice(0,10) ?? item.startAt.slice(0,10)) >= date)
  }

  return <main className="communications-page communications-activities mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="comm-hero relative overflow-hidden rounded-3xl p-6 text-white sm:p-8">
      <div className="relative z-10 max-w-2xl"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15"><CalendarDays size={24}/></span><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-white/80">Temple communications</p><h1 className="mt-1 text-2xl font-bold sm:text-3xl">Activities & Events</h1></div></div><p className="mt-4 max-w-xl text-sm leading-6 text-white/90">Plan religious programmes, meetings and community events, and share the right schedule with your temple community.</p>{temple && <p className="mt-4 text-xs font-semibold text-white/80">{temple.name}</p>}</div>
    </header>

    {notice && <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}<button aria-label="Dismiss message" onClick={()=>setNotice('')}><X size={16}/></button></div>}
    {loadError && <div role="alert" className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{loadError}<button aria-label="Dismiss error" onClick={()=>setLoadError('')}><X size={16}/></button></div>}
    {!templeId && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Select an active temple to load its event schedule.</div>}
    {!canView && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Your account does not have access to temple activities.</div>}

    {canView && <>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Upcoming',items.filter(i=>i.status==='published'&&new Date(i.startAt)>=new Date()).length],['Published',items.filter(i=>i.status==='published').length],['Drafts',items.filter(i=>i.status==='draft').length],['Cancelled',items.filter(i=>i.status==='cancelled').length]].map(([label,value])=><div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-800">{value}</p></div>)}
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-800">Temple schedule</h2><p className="mt-1 text-sm text-slate-500">Search and filter by status or programme type.</p></div>{canManage && <button onClick={openCreate} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800"><Plus size={17}/>Add activity</button>}</div>
          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <label className="relative min-w-0 flex-1"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input aria-label="Search activities" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Search activities…" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 text-sm"/></label>
            <div className="flex flex-wrap gap-2"><label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3"><SlidersHorizontal size={15} className="text-slate-400"/><select aria-label="Filter by status" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPage(1)}} className="min-h-10 bg-transparent text-sm"><option value="all">All statuses</option>{Object.entries(STATUS_LABEL).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><select aria-label="Filter by category" value={categoryFilter} onChange={e=>{setCategoryFilter(e.target.value);setPage(1)}} className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="all">All types</option>{categories.map(item=><option key={item} value={item}>{item}</option>)}</select><div role="group" aria-label="Schedule view" className="flex rounded-xl border border-slate-200 p-1"><button aria-pressed={mode==='list'} onClick={()=>setMode('list')} className={`rounded-lg px-3 text-xs font-semibold ${mode==='list'?'bg-sky-700 text-white':'text-slate-600'}`}>List</button><button aria-pressed={mode==='calendar'} onClick={()=>setMode('calendar')} className={`rounded-lg px-3 text-xs font-semibold ${mode==='calendar'?'bg-sky-700 text-white':'text-slate-600'}`}>Calendar</button></div></div>
          </div>
        </div>

        {loading ? <div className="space-y-3 p-5" aria-label="Loading activities"><div className="h-16 animate-pulse rounded-xl bg-slate-100"/><div className="h-16 animate-pulse rounded-xl bg-slate-100"/><div className="h-16 animate-pulse rounded-xl bg-slate-100"/></div> : mode==='calendar' ? <div className="p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between"><button aria-label="Previous month" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))} className="rounded-lg border p-2"><ChevronLeft size={18}/></button><h3 className="font-bold text-slate-800">{month.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</h3><div className="flex gap-2"><button onClick={()=>setMonth(new Date())} className="rounded-lg border px-3 text-xs font-semibold">Today</button><button aria-label="Next month" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))} className="rounded-lg border p-2"><ChevronRight size={18}/></button></div></div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><div key={day} className="p-2">{day}</div>)}</div><div className="grid grid-cols-7 gap-1">{monthCells.map((day,index)=><div key={`${day}-${index}`} className="min-h-24 rounded-lg border border-slate-100 bg-white p-1 sm:p-2">{day>0&&<><span className="text-xs font-semibold text-slate-500">{day}</span><div className="mt-1 space-y-1">{activitiesOn(day).slice(0,2).map(item=><button key={item.id} onClick={()=>setSelectedEvent(item)} className="block w-full truncate rounded bg-sky-50 px-1 py-1 text-left text-[10px] font-medium text-sky-800 sm:text-xs">{item.title}</button>)}</div></>}</div>)}</div>
        </div> : filtered.length===0 ? <div className="p-10 text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-sky-50 text-sky-700"><CalendarDays size={23}/></div><h3 className="mt-3 font-semibold text-slate-800">No activities found</h3><p className="mt-1 text-sm text-slate-500">{search||statusFilter!=='all'||categoryFilter!=='all'?'Try changing your search or filters.':'Published activities for this temple will appear here.'}</p>{canManage&&<button onClick={openCreate} className="mt-4 text-sm font-semibold text-sky-700">Create the first activity</button>}</div> : <>
          <ul className="divide-y divide-slate-100">{pageItems.map(item=><li key={item.id} className="p-4 sm:px-5"><article className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="flex min-w-0 gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700"><CalendarDays size={20}/></span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-slate-800">{item.title}</h3><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.status==='published'?'bg-emerald-50 text-emerald-700':item.status==='cancelled'?'bg-rose-50 text-rose-700':'bg-slate-100 text-slate-600'}`}>{statusLabels[item.status]}</span></div><p className="mt-1 text-sm text-slate-600">{item.description || 'No description provided.'}</p><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500"><span className="inline-flex items-center gap-1"><CalendarDays size={14}/>{fmtDate(item.startAt)}</span><span className="inline-flex items-center gap-1"><Clock3 size={14}/>{fmtTime(item.startAt)}{item.endAt&&` – ${fmtTime(item.endAt)}`}</span>{item.venue&&<span className="inline-flex items-center gap-1"><MapPin size={14}/>{item.venue}</span>}<span className="inline-flex items-center gap-1"><Users size={14}/>{String(item.audience.type ?? 'all_families').replaceAll('_',' ')}</span></div></div></div>{canManage&&<div className="flex shrink-0 flex-wrap gap-2 sm:justify-end"><button onClick={()=>openEdit(item)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Edit</button>{item.status==='draft'&&<button onClick={()=>void changeStatus(item,'published')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800">Publish</button>}{item.status==='published'&&<button onClick={()=>void changeStatus(item,'cancelled')} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50">Cancel</button>}<button onClick={()=>void remove(item)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700">Delete</button></div>}</article></li>)}</ul>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500"><span>{filtered.length} result{filtered.length===1?'':'s'}</span><div className="flex items-center gap-2"><button disabled={page===1} onClick={()=>setPage(p=>Math.max(1,p-1))} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Previous</button><span>Page {page} of {pageCount}</span><button disabled={page===pageCount} onClick={()=>setPage(p=>Math.min(pageCount,p+1))} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>
        </>}
      </section>
    </>}

    {formOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)setFormOpen(false)}}><section role="dialog" aria-modal="true" aria-labelledby="activity-form-title" className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7"><div className="mb-5 flex items-start justify-between"><div><h2 id="activity-form-title" className="text-xl font-bold text-slate-800">{editing?'Edit activity':'Create activity'}</h2><p className="mt-1 text-sm text-slate-500">Save as a draft first, or publish when the details are ready.</p></div><button aria-label="Close" onClick={()=>setFormOpen(false)} className="rounded-lg p-2 hover:bg-slate-100"><X size={19}/></button></div>{formError&&<div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{formError}</div>}<form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <label className="sm:col-span-2"><span className="mb-1.5 block text-sm font-semibold text-slate-700">Activity title *</span><input required maxLength={200} value={form.title} onChange={e=>setForm({...form,title:e.target.value})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="e.g. Monthly Pirith chanting"/></label>
      <label className="sm:col-span-2"><span className="mb-1.5 block text-sm font-semibold text-slate-700">Description</span><textarea rows={4} maxLength={10000} value={form.description ?? ''} onChange={e=>setForm({...form,description:e.target.value})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Provide useful details for participants."/></label>
      <label><span className="mb-1.5 block text-sm font-semibold text-slate-700">Programme type</span><select value={form.category ?? ''} onChange={e=>setForm({...form,category:e.target.value})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">{['Religious Programme','Dana & Almsgiving','Community','Meeting','General'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label><span className="mb-1.5 block text-sm font-semibold text-slate-700">Audience</span><select value={String(form.audience?.type ?? 'all_families')} onChange={e=>setForm({...form,audience:{...form.audience,type:e.target.value}})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="all_families">{t('communications.audience.temple')}</option><option value="committee">{t('communications.audience.committee')}</option><option value="village">{t('communications.audience.village')}</option></select></label>
      {form.audience?.type==='village'&&<label><span className="mb-1.5 block text-sm font-semibold text-slate-700">{t('communications.village')} *</span><input required maxLength={150} value={typeof form.audience.village==='string'?form.audience.village:''} onChange={e=>setForm({...form,audience:{...form.audience,village:e.target.value}})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Enter the temple community village"/></label>}
      <label><span className="mb-1.5 block text-sm font-semibold text-slate-700">Starts *</span><input required type="datetime-local" value={form.startAt} onChange={e=>setForm({...form,startAt:e.target.value})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
      <label><span className="mb-1.5 block text-sm font-semibold text-slate-700">Ends</span><input type="datetime-local" value={form.endAt ?? ''} onChange={e=>setForm({...form,endAt:e.target.value||null})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"/></label>
      <label className="sm:col-span-2"><span className="mb-1.5 block text-sm font-semibold text-slate-700">Location / venue</span><input maxLength={250} value={form.venue ?? ''} onChange={e=>setForm({...form,venue:e.target.value})} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Temple main hall"/></label>
      <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" checked={form.isRecurring} onChange={e=>setForm({...form,isRecurring:e.target.checked,recurrenceRule:e.target.checked?{frequency:'monthly'}:{}})} className="rounded border-slate-300"/>Recurring event (monthly)</label>
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 sm:col-span-2"><button type="button" onClick={()=>setFormOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold">Cancel</button><button disabled={saving} type="submit" className="rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving?'Saving…':editing?'Save changes':'Save draft'}</button></div>
    </form></section></div>}
    {selectedEvent&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedEvent(null)}}><section role="dialog" aria-modal="true" aria-labelledby="event-details-title" className="w-full max-w-xl rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"><div className="flex items-start justify-between"><div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{statusLabels[selectedEvent.status]}</span><h2 id="event-details-title" className="mt-3 text-xl font-bold text-slate-800">{selectedEvent.title}</h2></div><button aria-label="Close event details" onClick={()=>setSelectedEvent(null)} className="rounded-lg p-2 hover:bg-slate-100"><X size={18}/></button></div><p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-600">{selectedEvent.description||'No additional description.'}</p><div className="mt-4 space-y-2 text-sm text-slate-600"><p><CalendarDays className="mr-2 inline" size={16}/>{fmtDate(selectedEvent.startAt)} · {fmtTime(selectedEvent.startAt)}{selectedEvent.endAt&&` – ${fmtTime(selectedEvent.endAt)}`}</p>{selectedEvent.venue&&<p><MapPin className="mr-2 inline" size={16}/>{selectedEvent.venue}</p>}<p><Users className="mr-2 inline" size={16}/>{String(selectedEvent.audience.type??'all_families').replaceAll('_',' ')}</p></div><div className="mt-6 flex justify-end gap-2">{canManage&&<button onClick={()=>{setSelectedEvent(null);openEdit(selectedEvent)}} className="rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white">Edit</button>}<button onClick={()=>setSelectedEvent(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold">Close</button></div></section></div>}
  </main>
}

export default ActivitiesPage
