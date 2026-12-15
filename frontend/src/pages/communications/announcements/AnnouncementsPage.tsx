import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type RefObject, type MouseEvent} from 'react'
import {createPortal} from 'react-dom'
import {useTranslation} from 'react-i18next'
import {useSearchParams} from 'react-router-dom'
import {AlertCircle, Archive, Bell, CalendarClock, CheckCircle2, Download, Eye, FileText, ImagePlus, Megaphone, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Send, Trash2, X} from 'lucide-react'
import {useActiveTemple} from '../../../hooks/useActiveTemple'
import {usePermissions} from '../../../hooks/usePermissions'
import {communicationsApi, type AnnouncementAttachment, type AnnouncementInput, type AnnouncementPriority, type AnnouncementStatus, type AnnouncementRecipient, type AnnouncementReadReceipt, type CommunicationAnnouncement} from '../../../services/communicationsApi'
import {persistAnnouncementRecord, uploadPendingAnnouncementFiles} from './announcementUploadWorkflow'
import {handleAnnouncementDialogKey} from './announcementDialogAccessibility'
import '../communications-ui.css'
import './announcements-ui.css'

const PAGE_SIZE = 7
const EMPTY: AnnouncementInput = {title:'', content:'', priority:'normal', audienceType:'all_families', audienceDetails:{}, status:'draft', scheduledAt:null, expiresAt:null}        
const STATUS_OPTIONS: AnnouncementStatus[] = ['draft','scheduled','published','cancelled','archived']
type UploadItem = {key:string;file:File;status:'queued'|'uploading'|'uploaded'|'failed';error?:string;attachment?:AnnouncementAttachment}
const localDateTime = (value?:string|null) => value ? new Date(new Date(value).getTime()-new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,16) : ''
const locale = () => typeof document !== 'undefined' && document.documentElement.lang === 'si' ? 'si-LK' : 'en-GB'
const prettyDate = (value?:string|null) => value ? new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '-'

const useDialogAccessibility = (open:boolean, onClose:()=>void, dialogRef:RefObject<HTMLElement|null>) => {
  const closeRef=useRef(onClose)
  useEffect(()=>{closeRef.current=onClose},[onClose])
  useEffect(()=>{
    if(!open)return
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
    const dialog=dialogRef.current
    const focusable=()=>Array.from(dialog?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')??[]).filter(item=>item.getAttribute('aria-hidden')!=='true'&&item.getClientRects().length>0&&getComputedStyle(item).visibility!=='hidden')
    const initial=focusable()[0]??dialog
    initial?.focus()
    const onKeyDown=(event:KeyboardEvent)=>{
      if(!dialog)return
      handleAnnouncementDialogKey(event,dialog,focusable(),document.activeElement,closeRef.current)
    }
    document.addEventListener('keydown',onKeyDown)
    return()=>{document.removeEventListener('keydown',onKeyDown);previous?.focus()}
  },[open,dialogRef])
}

const AnnouncementsPage = () => {
  const {t,i18n} = useTranslation()
  const {temple} = useActiveTemple()
  const {can,canEdit} = usePermissions()
  const [searchParams,setSearchParams]=useSearchParams()
  const requestedAnnouncementId=searchParams.get('announcementId')
  const canManage = canEdit('manageAnnouncements')
  const canView = can('manageAnnouncements')
  const templeId = temple?.id
  const [rows,setRows] = useState<CommunicationAnnouncement[]>([])
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const [search,setSearch] = useState('')
  const [status,setStatusFilter] = useState('all')
  const [userTab,setUserTab] = useState<'all'|'unread'|'history'>('all')
  const [priorityFilter,setPriorityFilter] = useState('all')
  const [audienceFilter,setAudienceFilter] = useState('all')
  const [sortOrder,setSortOrder] = useState<'newest'|'oldest'|'title'>('newest')
  const [page,setPage] = useState(1)
  const [dialog,setDialog] = useState(false)
  const [editing,setEditing] = useState<CommunicationAnnouncement|null>(null)
  const [form,setForm] = useState<AnnouncementInput>(EMPTY)
  const [uploadItems,setUploadItems] = useState<UploadItem[]>([])
  const [persistedRecord,setPersistedRecord] = useState<CommunicationAnnouncement|null>(null)
  const [uploadNotice,setUploadNotice] = useState('')
  const [formError,setFormError] = useState('')
  const [previewOpen,setPreviewOpen] = useState(false)
  const [dragActive,setDragActive] = useState(false)
  const [saving,setSaving] = useState(false)
  const [selected,setSelected] = useState<CommunicationAnnouncement|null>(null)
  const [cancelTarget,setCancelTarget] = useState<CommunicationAnnouncement|null>(null)
  const [cancelReason,setCancelReason] = useState('')
  const [cancelSaving,setCancelSaving] = useState(false)
  const [cancelError,setCancelError] = useState('')
  const [readSummary,setReadSummary] = useState({eligible:0,read:0,unread:0})
  const [attachments,setAttachments] = useState<AnnouncementAttachment[]>([])
  const [attachmentLoading,setAttachmentLoading] = useState(false)
  const [readReceipts,setReadReceipts] = useState<AnnouncementReadReceipt[]>([])
  const [readLoading,setReadLoading] = useState(false)
  const [audienceIds,setAudienceIds] = useState<string[]>([])
  const [recipientOptions,setRecipientOptions] = useState<AnnouncementRecipient[]>([])
  const [villageOptions,setVillageOptions] = useState<string[]>([])
  const [recipientSearch,setRecipientSearch] = useState('')
  const [recipientLoading,setRecipientLoading] = useState(false)
  const [recipientError,setRecipientError] = useState('')
  const [openMenuId,setOpenMenuId] = useState<string|null>(null)
  const [menuPosition,setMenuPosition] = useState({top:0,left:0})
  const menuRef = useRef<HTMLDivElement|null>(null)
  const menuTriggerRef = useRef<HTMLButtonElement|null>(null)
  const openActionMenu = (event:MouseEvent<HTMLButtonElement>,itemId:string) => {
    const trigger = event.currentTarget
    if(openMenuId===itemId){setOpenMenuId(null);return}
    const rect = trigger.getBoundingClientRect()
    const menuWidth = 224
    const estimatedMenuHeight = 190
    const gap = 8
    const padding = 8
    const left = Math.max(padding,Math.min(rect.right-menuWidth,window.innerWidth-menuWidth-padding))
    const top = rect.bottom+estimatedMenuHeight+gap<=window.innerHeight-padding
      ? rect.bottom+gap
      : Math.max(padding,rect.top-estimatedMenuHeight-gap)
    menuTriggerRef.current = trigger
    setMenuPosition({top,left})
    setOpenMenuId(itemId)
  }
  const handledDeepLink=useRef<string|null>(null)
  const dialogRef=useRef<HTMLElement|null>(null)
  const detailsDialogRef=useRef<HTMLElement|null>(null)
  const cancelDialogRef=useRef<HTMLElement|null>(null)
  const closeEditor=useCallback(()=>{if(!saving)setDialog(false)},[saving])
  const closeDetails=useCallback(()=>setSelected(null),[])
  const closeCancel=useCallback(()=>{if(!cancelSaving){setCancelTarget(null);setCancelReason('');setCancelError('')}},[cancelSaving])
  useDialogAccessibility(dialog,closeEditor,dialogRef)
  useDialogAccessibility(Boolean(selected),closeDetails,detailsDialogRef)
  useDialogAccessibility(Boolean(cancelTarget),closeCancel,cancelDialogRef)
  const files=uploadItems.map(item=>item.file)
  const filePreviews=useMemo(()=>uploadItems.map(item=>({file:item.file,url:item.file.type.startsWith('image/')?URL.createObjectURL(item.file):null})),[uploadItems])
  useEffect(()=>()=>filePreviews.forEach(preview=>{if(preview.url)URL.revokeObjectURL(preview.url)}),[filePreviews])

  const addAnnouncementFiles = (incoming: File[]) => {
    const allowed = new Set(['image/jpeg','image/png','image/webp','application/pdf'])
    const invalid = incoming.filter(file => !allowed.has(file.type))
    const oversized = incoming.filter(file => file.size > 5 * 1024 * 1024)
    if (invalid.length) setFormError(t('announcements.validation.fileType'))
    else if (oversized.length) setFormError(t('announcements.validation.fileSize'))
    const accepted = incoming.filter(file => allowed.has(file.type) && file.size <= 5 * 1024 * 1024)
    const known = new Set(uploadItems.map(item => `${item.file.name}:${item.file.size}:${item.file.lastModified}:${item.file.type}`))
    const additions = accepted.filter(file => !known.has(`${file.name}:${file.size}:${file.lastModified}:${file.type}`))
    if (uploadItems.length + additions.length > 5) {
      setFormError(t('announcements.validation.fileCount'))
      return
    }
    if (!additions.length) return
    setUploadItems(current => [...current, ...additions.map(file => ({key:crypto.randomUUID(),file,status:'queued' as const}))])
  }

  const load = useCallback(async () => {
    if (!templeId || !canView) {setRows([]);setLoading(false);return}
    setLoading(true);setError('')
    try {setRows(await communicationsApi.announcements.list(templeId))}
    catch(e){setError(e instanceof Error?e.message:t('announcements.error.load'))}
    finally{setLoading(false)}
  },[templeId,canView,t])
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer)},[load])
  useEffect(()=>{
    if(!openMenuId)return
    const handlePointerDown=(event:PointerEvent)=>{
      const target=event.target as Node
      if(menuRef.current?.contains(target)||menuTriggerRef.current?.contains(target))return
      setOpenMenuId(null)
    }
    const handleKeyDown=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){setOpenMenuId(null);menuTriggerRef.current?.focus()}
    }
    const closeForViewportChange=()=>setOpenMenuId(null)
    document.addEventListener('pointerdown',handlePointerDown)
    document.addEventListener('keydown',handleKeyDown)
    window.addEventListener('resize',closeForViewportChange)
    window.addEventListener('scroll',closeForViewportChange,true)
    return()=>{
      document.removeEventListener('pointerdown',handlePointerDown)
      document.removeEventListener('keydown',handleKeyDown)
      window.removeEventListener('resize',closeForViewportChange)
      window.removeEventListener('scroll',closeForViewportChange,true)
    }
  },[openMenuId])
  useEffect(()=>{if(!dialog||!templeId||!['specific_families','village'].includes(form.audienceType))return;let active=true;const timer=window.setTimeout(()=>{setRecipientLoading(true);setRecipientError('');void (async()=>{try{if(form.audienceType==='village'){const items=await communicationsApi.announcements.villages(templeId);if(active)setVillageOptions(items)}else{const items=await communicationsApi.announcements.recipients(templeId);if(active)setRecipientOptions(items)}}catch(e){if(active)setRecipientError(e instanceof Error?e.message:t('announcements.error.audienceOptions'))}finally{if(active)setRecipientLoading(false)}})()},0);return()=>{active=false;window.clearTimeout(timer)}},[dialog,form.audienceType,templeId,t])
  const filtered = useMemo(()=>rows.filter(item=>{
    // Regular users must never see drafts or scheduled announcements.
    // Previously published announcements remain visible as history after cancellation/archive.
    const userCanSee = canManage || ['published','cancelled','archived'].includes(item.status)
    const matchesUserTab = canManage || (userTab==='unread' ? item.status==='published'&&!item.isRead : userTab==='history' ? ['cancelled','archived'].includes(item.status) : true)
    const text=`${item.title} ${item.content}`.toLowerCase().includes(search.trim().toLowerCase())
    return userCanSee&&matchesUserTab&&text&&(canManage?(status==='all'||item.status===status)&&(priorityFilter==='all'||item.priority===priorityFilter)&&(audienceFilter==='all'||item.audienceType===audienceFilter):true)
  }).sort((a,b)=>sortOrder==='title'?a.title.localeCompare(b.title):sortOrder==='oldest'?new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime():new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()),[rows,search,status,priorityFilter,audienceFilter,sortOrder,canManage,userTab])
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE))
  const currentPage=Math.min(page,pages)
  const displayed=filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE)
  const dashboard=useMemo(()=>({total:rows.length,published:rows.filter(row=>row.status==='published').length,draft:rows.filter(row=>row.status==='draft').length,scheduled:rows.filter(row=>row.status==='scheduled').length,archived:rows.filter(row=>row.status==='archived').length}),[rows])
  const recent=useMemo(()=>[...rows].sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()).slice(0,5),[rows])
  const hasFilters=Boolean(search||status!=='all'||priorityFilter!=='all'||audienceFilter!=='all')
  const clearFilters=()=>{setSearch('');setStatusFilter('all');setPriorityFilter('all');setAudienceFilter('all');setPage(1)}

  const openCreate=()=>{setEditing(null);setPersistedRecord(null);setForm({...EMPTY});setUploadItems([]);setUploadNotice('');setAudienceIds([]);setRecipientSearch('');setRecipientError('');setFormError('');setPreviewOpen(false);setDialog(true)}
  const openEdit=(item:CommunicationAnnouncement)=>{setEditing(item);setPersistedRecord(item);setForm({title:item.title,content:item.content,priority:item.priority,audienceType:item.audienceType,audienceDetails:item.audienceDetails??{},status:item.status,scheduledAt:localDateTime(item.scheduledAt)||null,expiresAt:localDateTime(item.expiresAt)||null});setUploadItems([]);setUploadNotice('');setAudienceIds(Array.isArray(item.audienceDetails?.userIds)?(item.audienceDetails.userIds as string[]):[]);setRecipientSearch('');setRecipientError('');setFormError('');setPreviewOpen(false);setDialog(true)}
  const save=async(event:FormEvent)=>{
    event.preventDefault();setFormError('')
    if(!templeId)return setFormError(t('announcements.validation.chooseTemple'))
    if(!form.title.trim())return setFormError(t('announcements.validation.titleRequired'))
    if(!form.content.trim())return setFormError(t('announcements.validation.contentRequired'))
    if(form.title.trim().length>200)return setFormError(t('announcements.validation.titleLength'))
    if(form.status==='scheduled'&&(!form.scheduledAt||new Date(form.scheduledAt)<=new Date()))return setFormError(t('announcements.validation.scheduleFuture'))
    if(form.status==='scheduled'&&form.scheduledAt&&form.expiresAt&&new Date(form.expiresAt)<=new Date(form.scheduledAt))return setFormError(t('announcements.validation.expiryOrder'))
    if(form.status==='published'&&form.expiresAt&&new Date(form.expiresAt)<=new Date())return setFormError(t('announcements.validation.expiryPast'))
    if(files.length>5)return setFormError(t('announcements.validation.maxFiles'))
    if(files.some(file=>file.size>5*1024*1024))return setFormError(t('announcements.validation.fileSize'))
    const payload:AnnouncementInput={...form,title:form.title.trim(),content:form.content.trim(),audienceDetails:form.audienceType==='specific_families'?{...form.audienceDetails,userIds:audienceIds}:form.audienceDetails,scheduledAt:form.status==='scheduled'&&form.scheduledAt?new Date(form.scheduledAt).toISOString():null,expiresAt:form.expiresAt?new Date(form.expiresAt).toISOString():null}
    if(form.audienceType==='specific_families'&&!audienceIds.length)return setFormError(t('announcements.validation.recipientsRequired'))
    setSaving(true);setUploadNotice('')
    try{
      const wasNew=!persistedRecord&&!editing
      const existing=persistedRecord??editing
      const record=await persistAnnouncementRecord(existing,payload,
        input=>communicationsApi.announcements.create(templeId,input),
        (current,input)=>communicationsApi.announcements.update(templeId,current.id,input))
      setPersistedRecord(record);setEditing(record)
      const pending=uploadItems.filter(item=>item.status!=='uploaded')
      const failed=await uploadPendingAnnouncementFiles(pending, item=>communicationsApi.announcements.upload(templeId,record.id,[item.file],item.key), (key,status,error,result)=>setUploadItems(current=>current.map(candidate=>candidate.key===key?{...candidate,status,error,attachment:Array.isArray(result)?result[0] as AnnouncementAttachment:undefined}:candidate)))
      if(failed){setUploadNotice(t('announcements.upload.failed',{count:failed}));await load();return}
      setDialog(false);setNotice(wasNew?(form.status==='published'?t('announcements.notice.published'):t('announcements.notice.saved')):t('announcements.notice.updated'));await load()
    }catch(e){setFormError(e instanceof Error?e.message:t('announcements.error.save'))}
    finally{setSaving(false)}
  }
  const setStatus=async(item:CommunicationAnnouncement,next:AnnouncementStatus)=>{
    if(next==='cancelled'){
      if(!['scheduled','published'].includes(item.status))return
      setCancelTarget(item);setCancelReason('');setCancelError('');return
    }
    if(next==='archived'&&item.status==='draft')return
    if(!templeId)return
    if(next==='archived'&&!window.confirm(t('announcements.confirm.archive',{title:item.title})))return
    try{await communicationsApi.announcements.update(templeId,item.id,{status:next});setNotice(t('announcements.notice.statusChanged',{status:t(`announcements.status.${next}`)}));await load()}
    catch(e){setError(e instanceof Error?e.message:t('announcements.error.status'))}
  }
  const submitCancellation=async(event:FormEvent)=>{
    event.preventDefault()
    const reason=cancelReason.trim()
    if(reason.length<10||reason.length>500){setCancelError(t('announcements.validation.cancelReason'));return}
    if(!templeId||!cancelTarget||!['scheduled','published'].includes(cancelTarget.status))return
    setCancelSaving(true);setError('');setCancelError('')
    try{
      const cancelled=await communicationsApi.announcements.cancel(templeId,cancelTarget.id,reason)
      setRows(current=>current.map(row=>row.id===cancelled.id?{...row,...cancelled}:row))
      setSelected(current=>current?.id===cancelled.id?{...current,...cancelled}:current)
      setNotice(t('announcements.notice.cancelled'))
      setCancelTarget(null);setCancelReason('')
      await load()
    }catch(e){setError(e instanceof Error?e.message:t('announcements.error.cancel'))}
    finally{setCancelSaving(false)}
  }
  const remove=async(item:CommunicationAnnouncement)=>{
    if(!templeId||!window.confirm(t('announcements.confirm.delete',{title:item.title})))return
    try{await communicationsApi.announcements.remove(templeId,item.id);setNotice(t('announcements.notice.deleted'));await load()}
    catch(e){setError(e instanceof Error?e.message:t('announcements.error.delete'))}
  }
  const markRead=useCallback(async(item:CommunicationAnnouncement)=>{
    if(!templeId)return
    try{await communicationsApi.announcements.markRead(templeId,item.id);setRows(current=>current.map(row=>row.id===item.id?{...row,isRead:true}:row));setSelected(current=>current?.id===item.id?{...current,isRead:true}:current)}
    catch(e){setError(e instanceof Error?e.message:t('announcements.error.read'))}
  },[templeId,t])
  const viewDetails=useCallback(async(item:CommunicationAnnouncement)=>{
    setSelected(item);setAttachments([]);setReadReceipts([]);setReadSummary({eligible:0,read:0,unread:0});setAttachmentLoading(true);setReadLoading(canManage)
    if(!canManage&&item.status==='published'&&!item.isRead)void markRead(item)
    if(!templeId){setAttachmentLoading(false);setReadLoading(false);return}
    const [filesResult,readsResult]=await Promise.allSettled([
      communicationsApi.announcements.attachments(templeId,item.id),
      canManage?communicationsApi.announcements.reads(templeId,item.id):Promise.resolve({data:[] as AnnouncementReadReceipt[],counts:{eligible:0,read:0,unread:0}}),
    ])
    if(filesResult.status==='fulfilled')setAttachments(filesResult.value)
    else setError(filesResult.reason instanceof Error?filesResult.reason.message:t('announcements.error.attachments'))
    if(canManage){
      if(readsResult.status==='fulfilled'){setReadReceipts(readsResult.value.data);setReadSummary(readsResult.value.counts)}
      else setError(readsResult.reason instanceof Error?readsResult.reason.message:t('announcements.error.readDetails'))
    }
    setAttachmentLoading(false);setReadLoading(false)
  },[canManage,templeId,t,markRead])
  useEffect(()=>{
    if(!requestedAnnouncementId){handledDeepLink.current=null;return}
    if(loading||!templeId||handledDeepLink.current===requestedAnnouncementId)return
    handledDeepLink.current=requestedAnnouncementId
    const announcement=rows.find(item=>item.id===requestedAnnouncementId)
    if(announcement)window.setTimeout(()=>void viewDetails(announcement),0)
    else window.setTimeout(()=>setError(t('announcements.error.unavailable')),0)
    const next=new URLSearchParams(searchParams)
    next.delete('announcementId')
    setSearchParams(next,{replace:true})
  },[requestedAnnouncementId,loading,templeId,rows,viewDetails,searchParams,setSearchParams,t])
  const removeAttachment=async(item:AnnouncementAttachment)=>{
    if(!templeId||!selected||!window.confirm(t('announcements.confirm.removeAttachment',{fileName:item.fileName})))return
    try{await communicationsApi.announcements.deleteAttachment(templeId,selected.id,item.id);setAttachments(current=>current.filter(a=>a.id!==item.id));setNotice(t('announcements.notice.attachmentRemoved'))}
    catch(e){setError(e instanceof Error?e.message:t('announcements.error.removeAttachment'))}
  }

  return <main lang={i18n.language==='si'?'si':'en'} className="temple-portal communications-page communications-announcements w-full space-y-6">
    <header className="announcement-hero relative overflow-hidden rounded-2xl border border-[#BAE6FD] px-5 py-6 shadow-[0_4px_20px_rgba(2,132,199,0.08)] sm:px-7 sm:py-7"><div className="relative z-10 flex flex-col justify-between gap-5 sm:flex-row sm:items-center"><div className="min-w-0"><div className="flex items-center gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white text-[#0284C7] shadow-sm"><Megaphone size={23}/></span><div className="min-w-0"><p className="truncate text-xs font-semibold uppercase tracking-[0.12em] text-sky-800">{temple?.name ?? t('nav.announcements')}</p><h1 className="font-temple text-[1.65rem] font-semibold leading-tight text-[#0C4A6E] sm:text-[1.9rem]">{t('announcements.title')}</h1></div></div><p className="mt-3 max-w-2xl text-sm leading-6 text-sky-950/80">{canManage?t('announcements.subtitle'):t('announcements.userSubtitle')}</p></div><div className="flex flex-wrap gap-2">{canView&&<button type="button" onClick={()=>void load()} disabled={loading} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white/90 px-4 text-sm font-semibold text-[#0C4A6E] shadow-sm transition hover:bg-white disabled:opacity-60"><RefreshCw size={16} className={loading?'animate-spin':''}/>{t('announcements.refresh')}</button>}{canManage&&<button onClick={openCreate} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#087EBD] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-700"><Plus size={18}/>{t('announcements.create')}</button>}</div></div></header>
    {notice&&<div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}<button onClick={()=>setNotice('')} aria-label={t('common.close')}><X size={16}/></button></div>}
    {error&&<div role="alert" className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}<button onClick={()=>setError('')} aria-label={t('common.close')}><X size={16}/></button></div>}
    {!templeId&&<div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">{t('announcements.selectTemple')}</div>}
    {!canView&&<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{t('announcements.accessDenied')}</div>}
    {canManage&&<section aria-label={t('announcements.title')} className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">{([[t('announcements.total'),dashboard.total,'text-[#075985]','bg-[#DFF1FF]','border-[#B9E1FA]',Megaphone],[t('announcements.published'),dashboard.published,'text-emerald-700','bg-[#DDF8EB]','border-[#B8EBCF]',CheckCircle2],[t('announcements.draft'),dashboard.draft,'text-[#34516D]','bg-[#E8F0F8]','border-[#D2E0ED]',FileText],[t('announcements.scheduled'),dashboard.scheduled,'text-[#B45309]','bg-[#FFF1CC]','border-[#F6D98E]',CalendarClock],[t('announcements.archived'),dashboard.archived,'text-[#64748B]','bg-[#E9EEF4]','border-[#D7E0E9]',Archive]] as const).map(([label,value,color,tone,border,Icon])=><article key={label} className={`announcement-stat section-card flex min-h-28 items-center gap-3 rounded-2xl border ${border} bg-white p-4 shadow-[0_4px_14px_rgba(11,49,87,0.045)] transition-shadow hover:shadow-md sm:p-5`}><span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${tone} ${color}`}><Icon size={20}/></span><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-[#58738C]">{label}</p><p className={`mt-1 text-2xl font-semibold ${color}`} aria-live="polite">{loading?'...':value}</p></div></article>)}</section>}
    {canManage&&<section className="section-card rounded-2xl border border-[#D8E9F8] bg-white p-4 shadow-[0_5px_20px_rgba(11,49,87,0.045)] sm:p-5"><div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h2 className="font-temple text-lg font-semibold text-ink">{t('announcements.recent')}</h2><p className="mt-1 text-xs text-muted">{t('announcements.recentlyUpdated')}</p></div>{recent.length>0&&<span className="text-xs font-medium text-muted">{t('announcements.recentCount',{count:recent.length})}</span>}</div>{recent.length===0?<p className="rounded-xl bg-[#F4FAFF] p-4 text-sm text-muted">{loading?t('announcements.loading'):t('announcements.noneYet')}</p>:<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">{recent.map(item=><li key={item.id} className="min-w-0"><button type="button" onClick={()=>void viewDetails(item)} className="h-full w-full rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-3 text-left transition hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-3 focus-visible:outline-sky-500"><span className="flex items-start justify-between gap-2"><span className="truncate text-sm font-semibold text-ink">{item.title}</span><span className="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-ink-soft">{t(`announcements.status.${item.status}`)}</span></span><span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft"><span className="capitalize">{t('announcements.prioritySuffix',{priority:t(`communications.priority.${item.priority}`,item.priority)})}</span><span>{t(`announcements.audience.${item.audienceType==='all_families'?'temple':item.audienceType==='specific_families'?'specific':item.audienceType}`)}</span><span>{prettyDate(item.publishedAt??item.createdAt)}</span></span></button></li>)}</ul>}</section>}
    {canView&&<section className="section-card overflow-hidden rounded-2xl border border-[#D8E9F8] bg-white shadow-[0_5px_20px_rgba(11,49,87,0.045)]">
      {!canManage ? <div className="border-b border-slate-100 bg-white px-5 py-5 sm:px-7">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{t('announcements.userHeading')}</h2>
            <p className="mt-1 text-sm text-slate-500">{t('announcements.userIntro')}</p>
            <div className="mt-4 inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label={t('announcements.userTabs')}>
              {([{id:'all',label:t('announcements.tab.active')},{id:'unread',label:t('announcements.tab.unread')},{id:'history',label:t('announcements.tab.history')}] as const).map(tab=><button key={tab.id} type="button" role="tab" aria-selected={userTab===tab.id} onClick={()=>{setUserTab(tab.id);setPage(1)}} className={`min-h-9 rounded-lg px-4 text-sm font-medium transition ${userTab===tab.id?'bg-white text-slate-900 shadow-sm':'text-slate-600 hover:text-slate-900'}`}>{tab.label}{tab.id==='unread'&&<span className={`ml-2 rounded-full px-1.5 py-0.5 text-[11px] ${userTab===tab.id?'bg-sky-100 text-sky-800':'bg-slate-200 text-slate-600'}`}>{rows.filter(row=>row.status==='published'&&!row.isRead).length}</span>}</button>)}
            </div>
          </div>
          <div className="grid w-full gap-2 sm:grid-cols-[minmax(0,1fr)_190px] lg:max-w-xl">
            <label className="relative block min-w-0"><Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder={t('announcements.search')} aria-label={t('announcements.search')} className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:ring-3 focus:ring-sky-100"/></label>
            <select aria-label={t('announcements.sortAnnouncements')} value={sortOrder} onChange={e=>{setSortOrder(e.target.value as typeof sortOrder);setPage(1)}} className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700 outline-none transition focus:border-sky-400 focus:bg-white focus:ring-3 focus:ring-sky-100"><option value="newest">{t('announcements.sortNewest')}</option><option value="oldest">{t('announcements.sortOldest')}</option><option value="title">{t('announcements.sortTitle')}</option></select>
          </div>
        </div>
      </div> : <div className="announcement-library-toolbar flex flex-col gap-4 border-b border-line-soft bg-[#FBFDFF] p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-temple text-lg font-semibold text-ink">{t('announcements.library')}</h2><p className="mt-1 text-sm text-ink-soft">{canManage?t('announcements.subtitle'):t('announcements.title')}</p></div>{canManage&&<button onClick={openCreate} className="hidden min-h-10 items-center gap-2 rounded-lg bg-[#0284C7] px-4 text-sm font-semibold text-white hover:bg-sky-800 sm:inline-flex"><Plus size={17}/>{t('announcements.create')}</button>}</div><div className="announcement-filter-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"><label className="announcement-search-field relative min-w-0 sm:col-span-2 xl:col-span-2"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder={t('announcements.search')} aria-label={t('announcements.search')} className="announcement-filter-control form-input w-full py-2.5 pl-9 pr-3 text-sm"/></label><select aria-label={t('announcements.allStatuses')} value={status} onChange={e=>{setStatusFilter(e.target.value);setPage(1)}} className="announcement-filter-control form-input min-h-10 text-sm"><option value="all">{t('announcements.allStatuses')}</option>{STATUS_OPTIONS.map(key=><option key={key} value={key}>{t(`announcements.status.${key}`)}</option>)}</select><select aria-label={t('announcements.allPriorities')} value={priorityFilter} onChange={e=>{setPriorityFilter(e.target.value);setPage(1)}} className="announcement-filter-control form-input min-h-10 text-sm"><option value="all">{t('announcements.allPriorities')}</option>{['low','normal','high','urgent'].map(value=><option key={value} value={value}>{t(`communications.priority.${value}`,value)}</option>)}</select><select aria-label={t('announcements.allAudiences')} value={audienceFilter} onChange={e=>{setAudienceFilter(e.target.value);setPage(1)}} className="announcement-filter-control form-input min-h-10 text-sm"><option value="all">{t('announcements.allAudiences')}</option><option value="all_families">{t('announcements.audience.temple')}</option><option value="committee">{t('announcements.audience.committee')}</option><option value="village">{t('announcements.audience.village')}</option><option value="specific_families">{t('announcements.audience.specific')}</option></select><select aria-label={t('announcements.sortNewest')} value={sortOrder} onChange={e=>{setSortOrder(e.target.value as typeof sortOrder);setPage(1)}} className="announcement-filter-control announcement-sort-control form-input min-h-10 self-end text-sm"><option value="newest">{t('announcements.sortNewest')}</option><option value="oldest">{t('announcements.sortOldest')}</option><option value="title">{t('announcements.sortTitle')}</option></select></div>{hasFilters&&<div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted">{t('announcements.filtersActive')}</p><button type="button" onClick={clearFilters} className="min-h-9 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink-soft hover:bg-cream">{t('announcements.clearFilters')}</button></div>}</div>}
      {loading?<div role="status" className="space-y-3 p-5"><p className="text-sm text-muted">{t('announcements.loading')}</p><div className="h-16 animate-pulse rounded-xl bg-cream"/><div className="h-16 animate-pulse rounded-xl bg-cream"/></div>:displayed.length===0?<div className="px-6 py-16 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sky-50 text-sky-700"><Megaphone size={22}/></span><h3 className="mt-4 text-base font-semibold text-slate-900">{!canManage&&userTab==='unread'?t('announcements.empty.caughtUp'):!canManage&&userTab==='history'?t('announcements.empty.noHistory'):t('announcements.noResults')}</h3><p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">{filtered.length===0&&rows.length===0?t('announcements.noneYet'):!canManage&&userTab==='unread'?t('announcements.empty.noUnread'):!canManage&&userTab==='history'?t('announcements.empty.historyHelp'):t('announcements.noResults')}</p>{canManage&&<button onClick={openCreate} className="mt-4 text-sm font-semibold text-[#0284C7]">{t('announcements.create')}</button>}</div>:<>        
      <p className="sr-only" aria-live="polite">{t('announcements.resultCount',{count:filtered.length})}</p>{!canManage&&<div className="grid gap-4 p-5 sm:p-6" style={{gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 330px), 1fr))'}}>{displayed.map(item=><article key={item.id} className="group flex min-h-[188px] min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-[0_10px_28px_rgba(15,23,42,0.07)]"><button type="button" onClick={()=>void viewDetails(item)} className="flex h-full w-full flex-1 flex-col text-left focus-visible:rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-600"><span className="flex items-start justify-between gap-3"><span className="line-clamp-2 min-w-0 text-base font-semibold leading-6 tracking-tight text-slate-900">{item.title}</span><span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.status==='cancelled'?'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-100':item.status==='archived'?'bg-slate-100 text-slate-600':'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-100'}`}>{t(`announcements.status.${item.status}`)}</span></span><span className="mt-3 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{item.content}</span>{item.status==='cancelled'&&<span className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium leading-5 text-rose-800">{t('announcements.userCancelledNotice')}</span>}{item.status==='archived'&&<span className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium leading-5 text-slate-600">{t('announcements.history.archivedCard')}</span>}<span className="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500"><span className="rounded-md bg-slate-50 px-2 py-1 font-medium capitalize text-slate-600">{t('announcements.prioritySuffix',{priority:t(`communications.priority.${item.priority}`,item.priority)})}</span><span>{prettyDate(item.publishedAt??item.createdAt)}</span>{!item.isRead&&item.status==='published'&&<span className="ml-auto inline-flex items-center gap-1.5 font-semibold text-sky-700"><span className="h-1.5 w-1.5 rounded-full bg-sky-600"/>{t('communications.notifications.unread')}</span>}<span className={`${item.isRead||item.status!=='published'?'ml-auto':''} font-semibold text-sky-700 group-hover:text-sky-800`}>{t('announcements.details')} <span aria-hidden="true">→</span></span></span></button></article>)}</div>}{canManage&&<div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:hidden">{displayed.map(item=><article key={item.id} className="min-w-0 rounded-xl border border-[#DEEDF9] bg-white p-4 shadow-xs"><div className="flex items-start justify-between gap-3"><button onClick={()=>void viewDetails(item)} className="min-w-0 text-left"><h3 className="truncate font-semibold text-ink">{item.title}</h3><p className="mt-1 line-clamp-2 text-xs leading-5 text-ink-soft">{item.content}</p></button><span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.status==='published'?'bg-emerald-50 text-emerald-700':item.status==='cancelled'?'bg-rose-50 text-rose-700':'bg-slate-100 text-slate-600'}`}>{t(`announcements.status.${item.status}`)}</span></div><div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted"><span className="capitalize">{t('announcements.prioritySuffix',{priority:t(`communications.priority.${item.priority}`,item.priority)})}</span><span>{t(`announcements.audience.${item.audienceType==='all_families'?'temple':item.audienceType==='specific_families'?'specific':item.audienceType}`)}</span><span className="block">{new Intl.DateTimeFormat(locale(),{day:'2-digit',month:'short',year:'numeric'}).format(new Date(item.createdAt))}<span className="mt-0.5 block text-[11px] text-[#71869A]">{new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit',hour12:true}).format(new Date(item.createdAt))}</span></span></div><div className="mt-3 flex flex-wrap gap-2 border-t border-line-soft pt-3"><button onClick={()=>void viewDetails(item)} className="min-h-9 rounded-lg border border-line px-3 text-xs font-semibold text-ink-soft">{t('announcements.action.details')}</button>{item.status!=='archived'&&item.status!=='cancelled'&&<button onClick={()=>openEdit(item)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold text-ink-soft"><Pencil size={13}/>{t('announcements.action.edit')}</button>}{(item.status==='draft'||item.status==='scheduled')&&<button onClick={()=>void setStatus(item,'published')} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white"><Send size={13}/>{t('announcements.action.publish')}</button>}{['scheduled','published'].includes(item.status)&&<><button onClick={()=>void setStatus(item,'archived')} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold text-ink-soft"><Archive size={13}/>{t('announcements.action.archive')}</button><button onClick={()=>void setStatus(item,'cancelled')} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700"><X size={13}/>{t('announcements.action.cancel')}</button></>}{item.status==='draft'&&<button onClick={()=>void remove(item)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700"><Trash2 size={13}/>{t('announcements.action.delete')}</button>}</div></article>)}</div>}{canManage&&<div className="announcements-table-wrap hidden overflow-x-auto xl:block">
        <table className="announcements-table w-full text-left text-sm">
          <thead className="bg-cream/70 text-xs uppercase tracking-wide text-muted"><tr>
            <th className="px-4 py-3 font-semibold">{t('announcements.titleColumn')}</th>
            <th className="px-4 py-3 font-semibold">{t('announcements.priority')}</th>
            <th className="px-4 py-3 font-semibold">{t('announcements.audience')}</th>
            <th className="px-4 py-3 font-semibold">{t('common.status')}</th>
            <th className="px-4 py-3 font-semibold">{t('announcements.created')}</th>
                        <th className="px-4 py-3 font-semibold">{t('announcements.createdBy')}</th>
            <th className="px-4 py-3 font-semibold">{t('announcements.actions')}</th>
          </tr></thead>
          <tbody className="divide-y divide-line-soft">
            {displayed.map((item) => (
              <tr key={item.id} className="align-top hover:bg-cream/40">
                <td className="max-w-[300px] px-4 py-3">
                  <button onClick={() => void viewDetails(item)} className="text-left font-semibold text-ink hover:text-[#0284C7]">{item.title}</button>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-soft">{item.content}</p>
                </td>
                <td className="px-4 py-3 capitalize text-ink-soft">{t(`communications.priority.${item.priority}`, item.priority)}</td>
                <td className="px-4 py-3 text-ink-soft">{t(`announcements.audience.${item.audienceType === 'all_families' ? 'temple' : item.audienceType === 'specific_families' ? 'specific' : item.audienceType}`)}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.status === 'published' ? 'bg-emerald-50 text-emerald-700' : item.status === 'cancelled' ? 'bg-rose-50 text-rose-700' : 'bg-cream text-ink-soft'}`}>{t(`announcements.status.${item.status}`)}</span>
                  {!canManage && !item.isRead && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-sky-600" aria-label={t('communications.notifications.unread')} />}       
                </td>
                <td className="announcement-created-cell px-4 py-3 text-xs text-ink-soft">
                  <time dateTime={item.createdAt} className="block font-semibold text-[#244B68]">{new Intl.DateTimeFormat(locale(),{day:'2-digit',month:'short',year:'numeric'}).format(new Date(item.createdAt))}</time>
                  <span className="mt-1 block text-[11px] text-[#71869A]">{new Intl.DateTimeFormat(locale(),{hour:'2-digit',minute:'2-digit',hour12:true}).format(new Date(item.createdAt))}</span>
                </td>
                <td className="max-w-36 truncate px-4 py-3 text-xs text-ink-soft" title={item.createdByName ?? item.createdByUserId}>{item.createdByName ?? item.createdByUserId}</td>
                <td className="announcement-actions-cell px-4 py-3">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void viewDetails(item)} className="announcement-view-action inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#CFE2F1] bg-white px-3 py-2 text-xs font-semibold text-[#15577F] transition hover:border-[#8CBFDF] hover:bg-[#F1F8FD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">
                      <Eye size={14}/> View details
                    </button>
                    {canManage && !['archived','cancelled'].includes(item.status) && <button
                      ref={openMenuId===item.id?menuTriggerRef:null}
                      type="button"
                      onClick={(event)=>openActionMenu(event,item.id)}
                      aria-label={`${t('announcements.action.more')} ${item.title}`}
                      aria-haspopup="menu"
                      aria-expanded={openMenuId===item.id}
                      title={t('announcements.action.more')}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#D6E5F0] bg-white text-[#45657D] transition hover:border-[#8CBFDF] hover:bg-[#F1F8FD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                    ><MoreHorizontal size={18}/></button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-4 py-3 text-sm text-ink-soft"><span>{t('announcements.resultCount',{count:filtered.length})}</span><div className="flex items-center gap-2"><button disabled={currentPage===1} onClick={()=>setPage(p=>Math.max(1,p-1))} className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">{t('common.back')}</button><span>{t('announcements.page',{current:currentPage,total:pages})}</span><button disabled={currentPage===pages} onClick={()=>setPage(p=>Math.min(pages,p+1))} className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">{t('common.next','Next')}</button></div></div></>}
    </section>}

    {dialog&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)closeEditor()}}><section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="announcement-form-title" aria-describedby="announcement-form-description" className="max-h-[min(95dvh,900px)] w-full max-w-4xl overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-paper p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-7"><div className="mb-5 flex items-start justify-between"><div><h2 id="announcement-form-title" className="font-temple text-xl font-semibold text-ink">{editing?t('announcements.edit'):t('announcements.new')}</h2><p id="announcement-form-description" className="mt-1 text-sm text-ink-soft">{t('announcements.subtitle')}</p></div><button aria-label={t('common.close')} onClick={closeEditor} className="rounded-lg p-2 text-ink-soft hover:bg-cream"><X size={19}/></button></div>{formError&&<div role="alert" className="mb-4 flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle size={17} className="shrink-0"/>{formError}</div>}<form onSubmit={save} className="grid gap-4 sm:grid-cols-2"><div className="sm:col-span-2 rounded-xl border border-[#DEEDF9] bg-[#F4FAFF] px-4 py-3"><h3 className="text-sm font-semibold text-ink">{t('announcements.form.infoHeading')}</h3><p className="mt-1 text-xs text-ink-soft">{t('announcements.form.infoHelp')}</p></div>{uploadNotice&&<div role="status" className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{uploadNotice}</div>}{uploadItems.length>0&&<p role="status" className="sm:col-span-2 text-xs text-ink-soft">{t('announcements.upload.progress',{uploaded:uploadItems.filter(item=>item.status==='uploaded').length,total:uploadItems.length})}</p>}
      <label className="sm:col-span-2"><span className="form-label">{t('announcements.titleColumn')} *</span><input required maxLength={200} value={form.title} onChange={e=>setForm({...form,title:e.target.value})} className="form-input w-full" placeholder={t('announcements.titleColumn')}/><span className="mt-1 block text-right text-xs text-muted">{form.title.length}/200 {t('announcements.form.characters')}</span></label>
      <label className="sm:col-span-2"><span className="form-label">{t('announcements.content')} *</span><textarea required rows={6} maxLength={10000} value={form.content} onChange={e=>setForm({...form,content:e.target.value})} className="form-input w-full"/><span className="mt-1 block text-right text-xs text-muted">{form.content.length}/10,000</span></label> 
      <div className="sm:col-span-2 rounded-xl border border-[#DEEDF9] bg-[#F4FAFF] px-4 py-3"><h3 className="text-sm font-semibold text-ink">{t('announcements.form.audienceHeading')}</h3><p className="mt-1 text-xs text-ink-soft">{t('announcements.form.audienceHelp')}</p></div>
      <label><span className="form-label">{t('announcements.priority')}</span><select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value as AnnouncementPriority})} className="form-input w-full">{['low','normal','high','urgent'].map(v=><option key={v} value={v}>{t(`communications.priority.${v}`,v[0].toUpperCase()+v.slice(1))}</option>)}</select></label>
      <label><span className="form-label">{t('announcements.audience')}</span><select value={form.audienceType} onChange={e=>{const audienceType=e.target.value as AnnouncementInput['audienceType'];setForm(current=>({...current,audienceType,audienceDetails:{}}));setAudienceIds([]);setRecipientSearch('');setRecipientError('')}} className="form-input w-full"><option value="all_families">{t('announcements.audience.temple')}</option><option value="committee">{t('announcements.audience.committee')}</option><option value="village">{t('announcements.audience.village')}</option><option value="specific_families">{t('announcements.audience.specific')}</option></select></label><div className="sm:col-span-2 rounded-xl border border-sky-100 bg-sky-50/70 px-4 py-3"><p className="text-sm font-semibold text-[#0B3157]">{form.audienceType==='all_families'?t('announcements.audienceTitle.temple'):form.audienceType==='committee'?t('announcements.audienceTitle.committee'):form.audienceType==='village'?t('announcements.audienceTitle.village'):t('announcements.audienceTitle.specific')}</p><p className="mt-1 text-xs leading-5 text-slate-600">{form.audienceType==='all_families'?t('announcements.form.audienceSummary.temple'):form.audienceType==='committee'?t('announcements.form.audienceSummary.committee'):form.audienceType==='village'?t('announcements.form.audienceSummary.village'):t('announcements.form.audienceSummary.specific')}</p></div> 
      {form.audienceType==='village'&&<label className="sm:col-span-2"><span className="form-label">{t('announcements.selectVillage')} *</span><select required value={typeof form.audienceDetails?.village==='string'?form.audienceDetails.village:''} onChange={e=>setForm({...form,audienceDetails:{...form.audienceDetails,village:e.target.value}})} className="form-input w-full"><option value="">{t('announcements.selectVillage')}</option>{villageOptions.map(village=><option key={village} value={village}>{village}</option>)}</select>{recipientLoading&&<p className="mt-1 text-xs text-muted">{t('announcements.loading')}</p>}{!recipientLoading&&!recipientError&&!villageOptions.length&&<p className="mt-1 text-xs text-muted">{t('announcements.noVillages')}</p>}{recipientError&&<p role="alert" className="mt-1 text-xs text-status-rose">{recipientError}</p>}</label>}
      {form.audienceType==='specific_families'&&<div className="sm:col-span-2"><span className="form-label">{t('announcements.recipients')} * ({audienceIds.length})</span><input value={recipientSearch} onChange={e=>setRecipientSearch(e.target.value)} className="form-input w-full" placeholder={t('announcements.search')}/>{recipientLoading?<p className="py-3 text-xs text-muted">{t('announcements.loading')}</p>:recipientError?<p role="alert" className="py-2 text-xs text-status-rose">{recipientError}</p>:<div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-line">{recipientOptions.filter(user=>`${user.name} ${user.village??''}`.toLowerCase().includes(recipientSearch.toLowerCase())).map(user=><label key={user.id} className="flex cursor-pointer items-center gap-2 border-b border-line-soft px-3 py-2 text-sm last:border-0"><input type="checkbox" checked={audienceIds.includes(user.id)} onChange={e=>setAudienceIds(current=>e.target.checked?[...current,user.id]:current.filter(id=>id!==user.id))}/><span className="text-ink">{user.name}</span>{user.village&&<span className="ml-auto text-xs text-muted">{user.village}</span>}</label>)}{!recipientOptions.length&&<p className="px-3 py-3 text-xs text-muted">{t('announcements.noneYet')}</p>}</div>}</div>}
      <div className="sm:col-span-2 rounded-xl border border-[#DEEDF9] bg-[#F4FAFF] px-4 py-3"><h3 className="text-sm font-semibold text-ink">{t('announcements.form.scheduleHeading')}</h3><p className="mt-1 text-xs text-ink-soft">{t('announcements.form.scheduleHelp')}</p></div><label><span className="form-label">{t('announcements.publication')}</span><select value={form.status} onChange={e=>setForm({...form,status:e.target.value as AnnouncementStatus})} className="form-input w-full"><option value="draft">{t('announcements.saveDraft')}</option><option value="published">{t('announcements.publishNow')}</option><option value="scheduled">{t('announcements.schedule')}</option></select></label>
      {form.status==='scheduled'&&<label><span className="form-label">{t('announcements.publishAt')} *</span><input type="datetime-local" required value={form.scheduledAt?localDateTime(form.scheduledAt):''} onChange={e=>setForm({...form,scheduledAt:e.target.value||null})} className="form-input w-full"/></label>}
      <label><span className="form-label">{t('announcements.expiryOptional')}</span><input type="datetime-local" value={form.expiresAt?localDateTime(form.expiresAt):''} onChange={e=>setForm({...form,expiresAt:e.target.value||null})} className="form-input w-full"/></label>
      <div className="sm:col-span-2 rounded-xl border border-[#DEEDF9] bg-[#F4FAFF] px-4 py-3"><h3 className="text-sm font-semibold text-ink">{t('announcements.detail.attachmentsHeading')}</h3><p className="mt-1 text-xs text-ink-soft">{t('announcements.form.attachmentsHelp')}</p></div><div className="sm:col-span-2"><span className="form-label">{t('announcements.attachments')} ({t('announcements.attachmentRequirements')})</span><label onDragOver={e=>{e.preventDefault();setDragActive(true)}} onDragLeave={e=>{e.preventDefault();setDragActive(false)}} onDrop={e=>{e.preventDefault();setDragActive(false);addAnnouncementFiles(Array.from(e.dataTransfer.files))}} className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${dragActive?'border-[#087EBD] bg-sky-100':'border-sky-200 bg-[#F5FAFF] hover:border-[#087EBD] hover:bg-sky-50'}`}><ImagePlus size={25} className="text-[#087EBD]"/><span className="mt-2 text-sm font-semibold text-[#0B3157]">{t('announcements.form.dropFiles')}</span><span className="mt-1 text-xs text-slate-500">{t('announcements.form.uploadAfterSave')}</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple onChange={e=>{addAnnouncementFiles(Array.from(e.target.files??[]));e.currentTarget.value=''}} className="sr-only"/></label><div className="mt-2 flex flex-wrap gap-2">{filePreviews.map(({file,url})=><span key={`${file.name}-${file.lastModified}`} className="inline-flex items-center gap-2 rounded-lg bg-cream px-2 py-1 text-xs text-ink-soft">{url?<img src={url} alt={t('announcements.previewAlt',{fileName:file.name})} className="h-10 w-10 rounded object-cover"/>:<ImagePlus size={13}/>}<span className="max-w-40 truncate">{file.name}  /  {(file.size/1024).toFixed(0)} KB</span><span className={`shrink-0 rounded px-2 py-1 text-[11px] font-semibold capitalize ${uploadItems.find(item=>item.file===file)?.status==='uploaded'?'bg-emerald-50 text-emerald-700':uploadItems.find(item=>item.file===file)?.status==='failed'?'bg-rose-50 text-rose-700':'bg-white text-slate-600'}`} aria-live="polite">{t(uploadItems.find(item=>item.file===file)?.status==='failed'?'announcements.upload.failedStatus':uploadItems.find(item=>item.file===file)?.status==='uploading'?'announcements.upload.uploading':uploadItems.find(item=>item.file===file)?.status==='uploaded'?'announcements.upload.uploaded':'announcements.upload.queued')}</span>{uploadItems.find(item=>item.file===file)?.error&&<span className="basis-full text-xs text-rose-700">{uploadItems.find(item=>item.file===file)?.error}</span>}<button type="button" aria-label={t('announcements.removeSelectedFile',{fileName:file.name})} disabled={uploadItems.find(item=>item.file===file)?.status==='uploaded'||uploadItems.find(item=>item.file===file)?.status==='uploading'} onClick={()=>setUploadItems(current=>current.filter(item=>item.file!==file))}><X size={13}/></button></span>)}</div></div>
      {previewOpen&&<section aria-label={t('announcements.form.preview')} className="sm:col-span-2 overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm"><div className="flex items-center justify-between gap-3 border-b border-sky-100 bg-[#EAF4FF] px-4 py-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-sky-800">{t('announcements.form.preview')}</p><p className="mt-0.5 text-xs text-sky-900/70">{t('announcements.form.previewHelp')}</p></div><button type="button" onClick={()=>setPreviewOpen(false)} aria-label={t('announcements.form.previewClose')} className="rounded-lg p-2 text-sky-900 hover:bg-white"><X size={16}/></button></div><div className="p-4 sm:p-5"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold capitalize text-sky-800">{t(`communications.priority.${form.priority}`,form.priority)}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{form.status==='scheduled'?t('announcements.form.previewScheduled'):form.status==='published'?t('announcements.form.previewPublished'):t('announcements.form.previewDraft')}</span></div><h3 className="mt-3 break-words text-xl font-semibold text-[#0B3157]">{form.title.trim()||t('announcements.form.titlePlaceholder')}</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{form.content.trim()||t('announcements.form.messagePlaceholder')}</p><div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500"><span className="font-semibold text-slate-700">{t('announcements.audience')}: </span>{form.audienceType==='all_families'?t('announcements.audienceTitle.temple'):form.audienceType==='specific_families'?t('announcements.detail.selectedRecipients',{count:audienceIds.length}):form.audienceType==='village'?`Village${typeof form.audienceDetails?.village==='string'&&form.audienceDetails.village?`: ${form.audienceDetails.village}`:''}`:'Committee'}<span className="mx-2"> / </span><span className="font-semibold text-slate-700">{t('announcements.form.timing')}: </span>{form.status==='scheduled'&&form.scheduledAt?prettyDate(new Date(form.scheduledAt).toISOString()):form.status==='published'?t('announcements.form.immediately'):t('announcements.form.whenPublished')}</div></div></section>}
      <div className="flex flex-wrap justify-end gap-2 border-t border-line-soft pt-4 sm:col-span-2"><button type="button" onClick={()=>setPreviewOpen(value=>!value)} className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#0B5F91] hover:bg-sky-50"><Eye size={16}/>{previewOpen?t('announcements.action.hidePreview'):t('announcements.action.preview')}</button><button type="button" onClick={closeEditor} className="rounded-lg border border-line px-4 py-2.5 text-sm font-semibold text-ink-soft">{t('common.close')}</button><button disabled={saving} type="submit" className="rounded-lg bg-[#087EBD] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving?t('common.saving'):persistedRecord&&uploadItems.some(item=>item.status==='failed')?t('announcements.form.retryAttachments'):form.status==='published'?t('announcements.publishNow'):editing?t('announcements.saveChanges'):form.status==='scheduled'?t('announcements.schedule'):t('announcements.saveDraft')}</button></div>
    </form></section></div>}

    {openMenuId&&createPortal((()=>{
      const item=rows.find(row=>row.id===openMenuId)
      if(!item)return null
      const menuActionClass='flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-sky-600'
      return <div ref={menuRef} role="menu" aria-label={`${t('announcements.action.more')} ${item.title}`} className="fixed z-[100] w-56 rounded-xl border border-[#D7E6F1] bg-white p-1.5 shadow-xl" style={{top:menuPosition.top,left:menuPosition.left,maxHeight:'min(70vh, 360px)',overflowY:'auto'}}>
        <button type="button" role="menuitem" onClick={()=>{setOpenMenuId(null);openEdit(item)}} className={`${menuActionClass} text-[#244B68] hover:bg-[#F1F7FC]`}><Pencil size={15}/>{t('announcements.action.edit')}</button>
        {(item.status==='draft'||item.status==='scheduled')&&<button type="button" role="menuitem" onClick={()=>{setOpenMenuId(null);void setStatus(item,'published')}} className={`${menuActionClass} text-emerald-700 hover:bg-emerald-50`}><Send size={15}/>{t('announcements.action.publish')}</button>}
        {['scheduled','published'].includes(item.status)&&<button type="button" role="menuitem" onClick={()=>{setOpenMenuId(null);void setStatus(item,'archived')}} className={`${menuActionClass} text-[#45657D] hover:bg-[#F1F7FC]`}><Archive size={15}/>{t('announcements.action.archive')}</button>}
        {['scheduled','published'].includes(item.status)&&<button type="button" role="menuitem" onClick={()=>{setOpenMenuId(null);void setStatus(item,'cancelled')}} className={`${menuActionClass} text-amber-700 hover:bg-amber-50`}><X size={15}/>{t('announcements.action.cancel')}</button>}
        {item.status==='draft'&&<><div className="my-1 border-t border-slate-100"/><button type="button" role="menuitem" onClick={()=>{setOpenMenuId(null);void remove(item)}} className={`${menuActionClass} text-rose-700 hover:bg-rose-50`}><Trash2 size={15}/>{t('announcements.action.delete')}</button></>}
      </div>
    })(),document.body)}

    {cancelTarget&&<div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)closeCancel()}}><section ref={cancelDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="announcement-cancel-title" aria-describedby="announcement-cancel-help" className="max-h-[min(90dvh,680px)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-7"><div className="flex items-start justify-between gap-4"><div><h2 id="announcement-cancel-title" className="text-xl font-semibold text-slate-900">{t('announcements.cancelDialog.title')}</h2><p id="announcement-cancel-help" className="mt-2 text-sm leading-6 text-slate-600">{t('announcements.cancelDialog.help')}</p><p className="mt-2 break-words text-sm font-semibold text-slate-800">{cancelTarget.title}</p></div><button type="button" onClick={closeCancel} aria-label={t('common.close')} className="min-h-11 min-w-11 rounded-lg p-2 hover:bg-slate-100"><X size={18}/></button></div><form onSubmit={submitCancellation} className="mt-5"><label htmlFor="announcement-cancel-reason" className="form-label">{t('announcements.cancelDialog.reason')} *</label><textarea id="announcement-cancel-reason" required minLength={10} maxLength={500} rows={4} value={cancelReason} onChange={e=>{setCancelReason(e.target.value);setCancelError('')}} className="form-input mt-1 w-full" aria-describedby={cancelError?'announcement-cancel-error':undefined}/><div className="mt-1 flex justify-between gap-3 text-xs text-slate-500"><span>{t('announcements.form.reasonLength')}</span><span>{cancelReason.length}/500</span></div>{cancelError&&<p id="announcement-cancel-error" role="alert" className="mt-2 text-sm text-rose-700">{cancelError}</p>}<div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={closeCancel} disabled={cancelSaving} className="min-h-11 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700">{t('common.close')}</button><button type="submit" disabled={cancelSaving||cancelReason.trim().length<10} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white disabled:opacity-50"><X size={16}/>{cancelSaving?t('common.saving'):t('announcements.cancelDialog.submit')}</button></div></form></section></div>}

    {selected&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)closeDetails()}}>
      <section ref={detailsDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="announcement-details-title" aria-describedby="announcement-details-description" aria-busy={attachmentLoading||readLoading} className="max-h-[min(90dvh,900px)] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold capitalize text-sky-800">{t(`communications.priority.${selected.priority}`,selected.priority)}</span>
            <h2 id="announcement-details-title" className="mt-3 break-words text-2xl font-bold text-slate-800">{selected.title}</h2>
            <p className="mt-2 text-xs text-slate-500">{t('announcements.status.' + selected.status)} / {t(`communications.priority.${selected.priority}`,selected.priority)}</p>
          </div>
          <button type="button" onClick={closeDetails} aria-label={t('announcements.detail.close')} className="min-h-11 min-w-11 rounded-lg p-2 hover:bg-slate-100"><X size={18}/></button>
        </div>

        {selected.status==='cancelled'&&<div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-900"><AlertCircle size={18} className="mt-0.5 shrink-0"/><div><p className="font-semibold">{t('announcements.cancelledBanner')}</p><p className="mt-1 text-sm">{t('announcements.cancelledHelp')}</p>{selected.cancelledAt&&<p className="mt-2 text-sm font-medium">{t('announcements.detail.cancelledAt',{date:prettyDate(selected.cancelledAt)})}</p>}{selected.cancellationReason&&<p className="mt-2 text-sm"><span className="font-semibold">{t('announcements.detail.cancellationReason')}: </span>{selected.cancellationReason}</p>}</div></div>}
        {selected.status==='archived'&&<div role="status" className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-800"><p className="font-semibold">{t('announcements.detail.archivedBanner')}</p><p className="mt-1 text-sm">{t('announcements.detail.archivedHelp')}</p></div>}

        <section aria-labelledby="announcement-information-heading" className="mt-5 rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-4">
          <h3 id="announcement-information-heading" className="font-semibold text-slate-800">{t('announcements.detail.information')}</h3>
          <p id="announcement-details-description" className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-700">{selected.content}</p>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-medium text-slate-500">{t('announcements.detail.priority')}</dt><dd className="mt-1 capitalize text-slate-800">{t(`communications.priority.${selected.priority}`,selected.priority)}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">{t('announcements.detail.status')}</dt><dd className="mt-1 capitalize text-slate-800">{t(`announcements.status.${selected.status}`)}</dd></div>
          </dl>
        </section>

        {canManage&&<section aria-labelledby="announcement-audience-heading" className="mt-3 rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-4">
          <h3 id="announcement-audience-heading" className="font-semibold text-slate-800">{t('announcements.detail.audienceHeading')}</h3>
          <p className="mt-2 text-sm text-slate-700">{t(`announcements.audience.${selected.audienceType==='all_families'?'temple':selected.audienceType==='specific_families'?'specific':selected.audienceType}`)}</p>
          {selected.audienceType==='village'&&typeof selected.audienceDetails?.village==='string'&&<p className="mt-1 text-sm text-slate-600">{t('announcements.detail.village',{village:selected.audienceDetails.village})}</p>}
          {canManage&&selected.audienceType==='specific_families'&&<p className="mt-1 text-sm text-slate-600">{t('announcements.detail.selectedRecipients',{count:Array.isArray(selected.audienceDetails?.userIds)?selected.audienceDetails.userIds.length:0})}</p>}
        </section>}

        {!canManage&&selected.publishedAt&&<p className="mt-3 text-sm text-slate-500">{t('announcements.detail.publishedOn',{date:prettyDate(selected.publishedAt)})}</p>}

        {canManage&&<section aria-labelledby="announcement-dates-heading" className="mt-3 rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-4">
          <h3 id="announcement-dates-heading" className="font-semibold text-slate-800">{t('announcements.detail.lifecycle')}</h3>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-medium text-slate-500">{t('announcements.detail.created')}</dt><dd className="mt-1 text-slate-700">{prettyDate(selected.createdAt)}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">{t('announcements.detail.scheduled')}</dt><dd className="mt-1 text-slate-700">{selected.scheduledAt?prettyDate(selected.scheduledAt):t('announcements.detail.notSet')}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">{t('announcements.published')}</dt><dd className="mt-1 text-slate-700">{selected.publishedAt?prettyDate(selected.publishedAt):t('announcements.detail.notPublished')}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">{t('announcements.expires')}</dt><dd className="mt-1 text-slate-700">{selected.expiresAt?prettyDate(selected.expiresAt):t('announcements.detail.noExpiry')}</dd></div>
          </dl>
        </section>}

        {canManage&&<section aria-labelledby="announcement-creator-heading" className="mt-3 rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-4">
          <h3 id="announcement-creator-heading" className="font-semibold text-slate-800">{t('announcements.detail.creator')}</h3>
          <p className="mt-2 break-all text-sm text-slate-700">{selected.createdByName??selected.createdByUserId}</p>
        </section>}

        <section aria-labelledby="announcement-attachments-heading" className="mt-3 rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-4">
          <h3 id="announcement-attachments-heading" className="font-semibold text-slate-800">{t('announcements.detail.attachmentsHeading')}</h3>
          {attachmentLoading?<p role="status" className="mt-2 text-sm text-slate-500">{t('announcements.detail.loadingFiles')}</p>:attachments.length===0?<p className="mt-2 text-sm text-slate-500">{t('announcements.detail.noAttachments')}</p>:<ul className="mt-2 divide-y divide-slate-100">{attachments.map(file=><li key={file.id} className="flex flex-wrap items-center justify-between gap-3 py-2"><span className="flex min-w-0 items-center gap-2 text-sm text-slate-700"><FileText size={16} className="shrink-0 text-sky-700"/><span className="truncate">{file.fileName}</span><span className="shrink-0 text-xs text-slate-400">{(file.fileSize/1024).toFixed(0)} KB</span></span><div className="flex gap-2"><button type="button" onClick={()=>void communicationsApi.downloadAttachment(selected.templeId,selected.id,file.id,file.fileName).catch(e=>setError(e.message))} className="min-h-10 rounded-lg border border-slate-200 px-3 text-slate-600" aria-label={t('announcements.action.downloadFile',{fileName:file.fileName})}><Download size={15}/></button>{canManage&&<button type="button" onClick={()=>void removeAttachment(file)} className="min-h-10 rounded-lg border border-slate-200 px-3 text-rose-700" aria-label={t('announcements.action.removeFile',{fileName:file.fileName})}><Trash2 size={15}/></button>}</div></li>)}</ul>}
        </section>

        {canManage&&<section aria-labelledby="announcement-read-heading" className="mt-3 rounded-xl border border-[#DEEDF9] bg-[#F8FBFE] p-4">
          <h3 id="announcement-read-heading" className="font-semibold text-slate-800">{t('announcements.detail.readInformation')}</h3>
          {readLoading?<p role="status" className="mt-2 text-sm text-slate-500">{t('announcements.detail.loadingReads')}</p>:<><div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-medium text-slate-700">{t('announcements.detail.eligible')}</p><p className="mt-1 text-2xl font-semibold text-slate-900">{readSummary.eligible}</p></div><div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs font-medium text-emerald-800">{t('announcements.detail.read')}</p><p className="mt-1 text-2xl font-semibold text-emerald-900">{readSummary.read}</p></div><div className="rounded-xl bg-sky-50 p-3"><p className="text-xs font-medium text-sky-800">{t('announcements.detail.unread')}</p><p className="mt-1 text-2xl font-semibold text-sky-900">{readSummary.unread}</p></div></div>{readReceipts.length>0&&<><p className="mt-3 text-xs text-slate-500">{t('announcements.detail.withReceipt')}</p><ul aria-label={t('announcements.detail.receiptDetails')} className="mt-2 divide-y divide-slate-100">{readReceipts.slice(0,10).map(receipt=><li key={receipt.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="text-slate-700">{receipt.userName??receipt.userId}</span><time className="text-xs text-slate-500">{prettyDate(receipt.readAt)}</time></li>)}</ul>{readReceipts.length>10&&<p className="mt-2 text-xs text-slate-500">{t('announcements.detail.recentReaders')}</p>}</>}</>}
        </section>}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {!canManage&&selected.status==='published'&&!selected.isRead&&<button type="button" onClick={()=>void markRead(selected)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white"><Bell size={15}/>{t('announcements.detail.markRead')}</button>}
          <button type="button" onClick={closeDetails} className="min-h-11 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold">{t('common.close')}</button>
        </div>
      </section>
    </div>}
  </main>
}

export default AnnouncementsPage
