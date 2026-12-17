import {useCallback, useEffect, useMemo, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {Bell, BellCheck, Check, CheckCheck, CircleAlert, Mail, MessageCircle, Smartphone, X} from 'lucide-react'
import {useActiveTemple} from '../../../hooks/useActiveTemple'
import {usePermissions} from '../../../hooks/usePermissions'
import {communicationsApi, type CommunicationNotification, type NotificationChannel, type NotificationManagementSummary} from '../../../services/communicationsApi'
import '../communications-ui.css'

const CHANNEL_ICON: Record<NotificationChannel,typeof Bell>={in_app:Bell,email:Mail,sms:MessageCircle,whatsapp:MessageCircle,push:Smartphone}
const fmt=(value:string)=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))

const NotificationsPage = () => {
  const {t}=useTranslation()
  const channelLabels: Record<NotificationChannel,string>={in_app:t('communications.notifications.inApp'),email:t('communications.notifications.email'),sms:t('communications.notifications.sms'),whatsapp:t('communications.notifications.whatsapp'),push:t('communications.notifications.push')}
  const {temple}=useActiveTemple()
  const {canEdit}=usePermissions()
  const manager=canEdit('manageAnnouncements')
  const templeId=temple?.id
  const [items,setItems]=useState<CommunicationNotification[]>([])
  const [summary,setSummary]=useState<NotificationManagementSummary|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [filter,setFilter]=useState<'all'|'unread'|'read'>('all')
  const [channel,setChannel]=useState('all')
  const [query,setQuery]=useState('')
  const [busy,setBusy]=useState(false)
  const load=useCallback(async()=>{
    if(!templeId){setLoading(false);return}
    setLoading(true);setError('')
    try{
      if(manager){const answer=await communicationsApi.notifications.management(templeId);setSummary(answer);setItems(answer.recent as CommunicationNotification[])}
      else{setSummary(null);setItems(await communicationsApi.notifications.mine(templeId))}
    }catch(e){setError(e instanceof Error?e.message:'Notifications could not be loaded.')}
    finally{setLoading(false)}
  },[templeId,manager])
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer)},[load])
  const filtered=useMemo(()=>items.filter(item=>{
    const matchesRead=filter==='all'||(filter==='unread'&&!item.readAt&&item.status!=='read')||(filter==='read'&&(Boolean(item.readAt)||item.status==='read'))
    return matchesRead&&(channel==='all'||item.channel===channel)&&`${item.title} ${item.message}`.toLowerCase().includes(query.trim().toLowerCase())
  }),[items,filter,channel,query])
  const markRead=async(item:CommunicationNotification)=>{
    if(!templeId)return
    setBusy(true)
    try{const updated=await communicationsApi.notifications.markRead(templeId,item.id);setItems(current=>current.map(row=>row.id===item.id?updated:row));setNotice('Notification marked as read.')}
    catch(e){setError(e instanceof Error?e.message:'Could not update notification.')}
    finally{setBusy(false)}
  }
  const markAllRead=async()=>{
    if(!templeId)return
    const unread=items.filter(item=>item.channel==='in_app'&&!item.readAt&&item.status!=='read')
    if(!unread.length)return
    setBusy(true)
    try{const results=await Promise.allSettled(unread.map(item=>communicationsApi.notifications.markRead(templeId,item.id)));const updated=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);const byId=new Map(updated.map(item=>[item.id,item]));setItems(current=>current.map(item=>byId.get(item.id)??item));setNotice(updated.length===unread.length?`${updated.length} notification${updated.length===1?'':'s'} marked as read.`:`${updated.length} of ${unread.length} notifications marked as read. Some could not be updated.`)}
    catch(e){setError(e instanceof Error?e.message:'Some notifications could not be marked as read.')}
    finally{setBusy(false)}
  }

  const unreadCount=items.filter(item=>!item.readAt&&item.status!=='read').length
  return <main className="communications-page mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="comm-hero relative overflow-hidden rounded-3xl p-6 text-white sm:p-8"><div className="relative z-10 max-w-2xl"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15"><Bell size={24}/></span><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-white/80">Temple communications</p><h1 className="mt-1 text-2xl font-bold sm:text-3xl">{manager?t('communications.notifications.delivery'):t('communications.notifications.title')}</h1></div></div><p className="mt-4 text-sm leading-6 text-white/90">{manager?'Review recent announcement delivery activity and channel outcomes.':t('communications.notifications.lead')}</p>{temple&&<p className="mt-4 text-xs font-semibold text-white/80">{temple.name}</p>}</div></header>
    {notice&&<div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss"><X size={16}/></button></div>}
    {error&&<div role="alert" className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}<button onClick={()=>setError('')} aria-label="Dismiss error"><X size={16}/></button></div>}
    {!templeId&&<div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Select an active temple to load notifications.</div>}
    {manager&&summary&&<section className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[['All delivery records',summary.totals.all],['Delivered / sent',summary.totals.delivered],['Unread in-app',summary.totals.unread],['Failed',summary.totals.failed]].map(([label,value])=><div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-800">{value}</p></div>)}</section>}
    {manager&&summary&&<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><h2 className="font-bold text-slate-800">{t('communications.notifications.channelActivity')}</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{summary.channels.map(row=>{const Icon=CHANNEL_ICON[row.channel];return <div key={row.channel} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-sky-50 text-sky-700"><Icon size={18}/></span><div><p className="text-sm font-semibold text-slate-800">{channelLabels[row.channel]}</p><p className="text-xs text-slate-500">{row.count} logged · {row.failed} failed</p></div></div>})}</div><p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900"><CircleAlert size={15} className="mt-0.5 shrink-0"/><span><strong>{t('communications.notifications.providers')}:</strong> {t('communications.notifications.inApp')} - {summary.providers.in_app?t('communications.notifications.configured'):t('communications.notifications.unavailable')}; {t('communications.notifications.email')} - {summary.providers.email?t('communications.notifications.configured'):t('communications.notifications.unavailable')}; SMS, WhatsApp, {t('communications.notifications.push')} - {t('communications.notifications.unavailable')}. {summary.providers.email?'SMS, mobile push and WhatsApp need approved providers and consent; WhatsApp remains excluded by the system Privacy and Terms.':t('communications.notifications.emailUnconfigured')}</span></p></section>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-800">{manager?'Recent delivery records':'Your notifications'}</h2><p className="mt-1 text-sm text-slate-500">{manager?'Recipient addresses are hidden in this view.':'Unread messages are marked with a blue dot.'}</p></div>{!manager&&unreadCount>0&&<button disabled={busy} onClick={()=>void markAllRead()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"><CheckCheck size={16}/>{t('communications.notifications.markAllRead')}</button>}</div><div className="flex flex-col gap-2 sm:flex-row"><input value={query} onChange={e=>setQuery(e.target.value)} aria-label="Search notifications" placeholder="Search notifications…" className="min-h-10 flex-1 rounded-xl border border-slate-200 px-3 text-sm"/><select aria-label="Filter notification status" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="all">{t('communications.notifications.all')}</option><option value="unread">{t('communications.notifications.unread')}</option><option value="read">{t('communications.notifications.read')}</option></select><select aria-label="Filter notification channel" value={channel} onChange={e=>setChannel(e.target.value)} className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm"><option value="all">{t('communications.notifications.allChannels')}</option>{Object.entries(channelLabels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></div></div>
      {loading?<div className="space-y-3 p-5"><div className="h-20 animate-pulse rounded-xl bg-slate-100"/><div className="h-20 animate-pulse rounded-xl bg-slate-100"/></div>:filtered.length===0?<div className="p-10 text-center"><BellCheck size={28} className="mx-auto text-sky-700"/><h3 className="mt-3 font-semibold text-slate-800">Nothing to show</h3><p className="mt-1 text-sm text-slate-500">{items.length?'Try adjusting your filters.':'New notices will appear here after activities or announcements are published.'}</p></div>:<ul className="divide-y divide-slate-100">{filtered.map(item=>{const Icon=CHANNEL_ICON[item.channel];const isRead=Boolean(item.readAt)||item.status==='read';return <li key={item.id} className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:px-5 ${!isRead?'bg-sky-50/50':''}`}><div className="flex min-w-0 gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-sky-700 shadow-sm"><Icon size={18}/></span><div className="min-w-0"><div className="flex items-center gap-2"><h3 className="font-semibold text-slate-800">{item.title}</h3>{!isRead&&<span className="h-2 w-2 rounded-full bg-sky-600" aria-label="Unread"/>}</div><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">{item.message}</p><div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500"><span>{fmt(item.createdAt)}</span><span>{channelLabels[item.channel]}</span><span className="capitalize">{item.status}</span>{item.deliveryStatus&&<span>{item.deliveryProvider??'Provider'}: {item.deliveryStatus} ({item.deliveryAttempts??0} attempts)</span>}</div>{manager&&item.deliveryError&&<p className="mt-2 text-xs text-rose-700">{item.deliveryError}</p>}</div></div>{!manager&&item.channel==='in_app'&&!isRead&&<button disabled={busy} onClick={()=>void markRead(item)} className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"><Check size={14}/>{t('communications.notifications.markRead')}</button>}</li>})}</ul>}
    </section>
  </main>
}
export default NotificationsPage
