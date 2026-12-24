import {useEffect, useState} from 'react'
import {Link, useParams} from 'react-router-dom'
import {ArrowLeft, CalendarDays, Clock3, MapPin} from 'lucide-react'
import {useTranslation} from 'react-i18next'
import {communicationsApi, type PublicCommunicationEvent} from '../../../services/communicationsApi'
import {authRoutes} from '../../../routes/authRoutes'
import './activities-polish.css'

const dateLabel = (value: string, locale: string) => new Intl.DateTimeFormat(locale, {dateStyle: 'full'}).format(new Date(value))
const timeLabel = (value: string, locale: string) => new Intl.DateTimeFormat(locale, {hour: 'numeric', minute: '2-digit'}).format(new Date(value))

export default function PublicActivitiesPage() {
  const {templeId = '', eventId} = useParams()
  const {t, i18n} = useTranslation()
  const locale = i18n.resolvedLanguage === 'si' ? 'si-LK' : 'en'
  const requestKey = `${templeId}:${eventId ?? ''}`
  const [result, setResult] = useState<{key: string; events: PublicCommunicationEvent[]; selected: PublicCommunicationEvent | null; error: string}>({key: '', events: [], selected: null, error: ''})
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    const load = eventId
      ? communicationsApi.events.publicGet(templeId, eventId).then(item => { if (active) setResult({key: requestKey, events: [], selected: item, error: ''}) })
      : communicationsApi.events.publicList(templeId).then(items => { if (active) setResult({key: requestKey, events: items, selected: null, error: ''}) })
    void load.catch(() => { if (active) setResult({key: requestKey, events: [], selected: null, error: t('publicEvents.error')}) })
    return () => { active = false }
  }, [templeId, eventId, requestKey, retryCount, t])

  const loading = result.key !== requestKey
  const error = loading ? '' : result.error
  const events = loading ? [] : result.events
  const selected = loading ? null : result.selected

  return <main className="public-activities-page min-h-screen bg-slate-50 px-4 py-8 text-slate-800 sm:px-8 sm:py-12" lang={locale === 'si-LK' ? 'si' : 'en'}>
    <div className="mx-auto max-w-5xl">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-sky-700">{t('publicEvents.eyebrow')}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{t('publicEvents.title')}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{t('publicEvents.description')}</p>
        </div>
        <Link className="btn btn-outline" to={authRoutes.login}>{t('publicEvents.signIn')}</Link>
      </header>

      {eventId && <Link className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-sky-700 hover:text-sky-900" to={`/public/temples/${encodeURIComponent(templeId)}/events`}><ArrowLeft size={17}/>{t('publicEvents.back')}</Link>}
      {loading && <div className="card p-6 text-sm text-slate-600" role="status" aria-live="polite" aria-busy="true">{t('publicEvents.loading')}</div>}
      {!loading && error && <div className="card flex flex-col items-start gap-4 border-rose-200 p-6 text-sm text-rose-700 sm:flex-row sm:items-center sm:justify-between" role="alert"><span>{error}</span><button className="btn btn-outline" type="button" onClick={() => setRetryCount(count => count + 1)}>{t('publicEvents.retry', {defaultValue: 'Try again'})}</button></div>}
      {!loading && !error && eventId && !selected && <div className="card p-6 text-sm text-slate-600" role="status">{t('publicEvents.notFound')}</div>}
      {!loading && !error && selected && <article className="card overflow-hidden p-6 sm:p-8" aria-labelledby="public-event-title">
        <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{t('publicEvents.published')}</span>
        <h2 id="public-event-title" className="mt-4 text-2xl font-bold text-slate-900">{selected.title}</h2>
        {selected.category && <p className="mt-2 text-sm font-semibold text-sky-700">{selected.category}</p>}
        <div className="mt-5 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
          <p className="flex items-center gap-2"><CalendarDays size={17}/>{dateLabel(selected.startAt, locale)}</p>
          <p className="flex items-center gap-2"><Clock3 size={17}/>{timeLabel(selected.startAt, locale)}{selected.endAt ? ` – ${timeLabel(selected.endAt, locale)}` : ''}</p>
          {selected.venue && <p className="flex items-center gap-2"><MapPin size={17}/>{selected.venue}</p>}
        </div>
        {selected.description && <p className="mt-6 whitespace-pre-wrap text-sm leading-7 text-slate-700">{selected.description}</p>}
      </article>}
      {!loading && !error && !eventId && (events.length ? <section className="grid gap-4 sm:grid-cols-2" aria-label={t('publicEvents.title')}>
        {events.map(event => <Link key={event.id} aria-label={`${event.title}, ${dateLabel(event.startAt, locale)}`} className="card block p-5 transition-colors hover:border-sky-300" to={`/public/temples/${encodeURIComponent(templeId)}/events/${encodeURIComponent(event.id)}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{t('publicEvents.published')}</p>
          <h2 className="mt-2 text-lg font-bold text-slate-900">{event.title}</h2>
          {event.category && <p className="mt-1 text-sm text-sky-700">{event.category}</p>}
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-600"><CalendarDays size={16}/>{dateLabel(event.startAt, locale)}</p>
          {event.venue && <p className="mt-2 flex items-center gap-2 text-sm text-slate-600"><MapPin size={16}/>{event.venue}</p>}
        </Link>)}
      </section> : <div className="card p-6 text-sm text-slate-600" role="status">{t('publicEvents.empty')}</div>)}
    </div>
  </main>
}
