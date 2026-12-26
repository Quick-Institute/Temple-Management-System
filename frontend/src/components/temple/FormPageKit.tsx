/*
 * The form-page kit - the shape of the "Add User" screen, reusable.
 * The form-page kit - the shape of the "Add User" screen, reusable.
 *
 * The Add User page (pages/admin/users/AddUserPage.tsx) settled a look for the office's long forms:
 * a sky-blue banner with the stupa on the right, a numbered journey strip over a live completion bar,
 * one card whose header says what the form is, numbered sections each in its own colour, and the
 * actions at the bottom of that card. This file is that look, as parts, so Add Temple, Settings and
 * the registration approvals screen are the same screen with different contents instead of three
 * separate interpretations of it.
 *
 * Everything here is presentation only: no state, no data, no translations resolved inside. A page
 * passes in the strings it already has.
 *
 * The `.form-label` / `.form-input` / `.card` classes these parts use are the ones Add User uses; they
 * are scoped to `.temple-portal`, so a page using this kit wraps itself in `<div className="temple-portal">`.
 */

import type {ReactNode} from 'react'
import {Link} from 'react-router-dom'

/** The five colours Add User cycles through, one per section. */
export type Tone = 'sky' | 'emerald' | 'amber' | 'indigo' | 'purple'

const TONES: Record<
    Tone,
    { icon: string; header: string; border: string; seal: string; text: string; hover: string; bar: string }
> = {
    sky: {
        icon: 'bg-sky-100 text-[#0284C7]',
        header: 'border-sky-100 bg-gradient-to-r from-sky-50/70 via-sky-50/20 to-transparent',
        border: 'border-sky-200',
        seal: 'bg-sky-100 text-sky-800 border-sky-200',
        text: 'text-[#0284C7]',
        hover: 'hover:bg-sky-50 hover:border-sky-200',
        bar: 'from-[#38BDF8] to-[#0284C7]',
    },
    emerald: {
        icon: 'bg-emerald-100 text-[#059669]',
        header: 'border-emerald-100 bg-gradient-to-r from-emerald-50/70 via-emerald-50/20 to-transparent',
        border: 'border-emerald-200',
        seal: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        text: 'text-[#059669]',
        hover: 'hover:bg-emerald-50 hover:border-emerald-200',
        bar: 'from-[#34D399] to-[#059669]',
    },
    amber: {
        icon: 'bg-amber-100 text-[#D97706]',
        header: 'border-amber-100 bg-gradient-to-r from-amber-50/70 via-amber-50/20 to-transparent',
        border: 'border-amber-200',
        seal: 'bg-amber-100 text-amber-800 border-amber-200',
        text: 'text-[#D97706]',
        hover: 'hover:bg-amber-50 hover:border-amber-200',
        bar: 'from-[#FBBF24] to-[#D97706]',
    },
    indigo: {
        icon: 'bg-indigo-100 text-[#4F46E5]',
        header: 'border-indigo-100 bg-gradient-to-r from-indigo-50/70 via-indigo-50/20 to-transparent',
        border: 'border-indigo-200',
        seal: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        text: 'text-[#4F46E5]',
        hover: 'hover:bg-indigo-50 hover:border-indigo-200',
        bar: 'from-[#818CF8] to-[#4F46E5]',
    },
    purple: {
        icon: 'bg-purple-100 text-[#7E22CE]',
        header: 'border-purple-100 bg-gradient-to-r from-purple-50/70 via-purple-50/20 to-transparent',
        border: 'border-purple-200',
        seal: 'bg-purple-100 text-purple-800 border-purple-200',
        text: 'text-[#7E22CE]',
        hover: 'hover:bg-purple-50 hover:border-purple-200',
        bar: 'from-[#C084FC] to-[#7E22CE]',
    },
}

/* ------------------------------------------------------------------ banner */

export type HeroBadge = { label: string; tone?: 'sky' | 'amber' | 'emerald' | 'purple' }

const BADGE: Record<string, string> = {
    sky: 'bg-[#BAE6FD]/70 text-[#0369A1] border-sky-300/60',
    amber: 'bg-amber-100 text-amber-900 border-amber-300',
    emerald: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    purple: 'bg-purple-100 text-purple-900 border-purple-300',
}

/**
 * The sky-blue banner. The stupa sits on the right, fading into the blue; the copy, the back pill and
 * the badges sit on the left, and the verse keeps the centre.
 */
export const PageHero = ({
                             backTo,
                             backLabel,
                             badges = [],
                             lead,
                             title,
                             meta,
                             tagline,
                             verse,
                         }: {
    backTo: string
    backLabel: string
    badges?: HeroBadge[]
    lead: string
    title: string
    /** One line under the heading - a temple, an account, a registration. */
    meta?: ReactNode
    tagline?: string
    verse?: { line1: string; line2: string }
}) => (
    <section
        className="relative overflow-hidden rounded-2xl border border-[#BAE6FD] shadow-[0_4px_20px_rgba(2,132,199,0.08)] bg-gradient-to-r from-[#D0E8F9] via-[#E4F2FD] to-[#D5EDFD] min-h-[160px] sm:min-h-[185px] flex items-center justify-between px-5 sm:px-8 lg:px-9 py-5 sm:py-6 select-text animate-fade-up">
        <div className="absolute right-0 top-0 bottom-0 w-[48%] pointer-events-none select-none overflow-hidden">
            <img src="/kataragama_stupa.jpg" alt=""
                 className="w-full h-full object-cover object-right"
                 style={{
                     maskImage: 'linear-gradient(to left, black 40%, rgba(0,0,0,0.6) 65%, transparent 95%)',
                     WebkitMaskImage: 'linear-gradient(to left, black 40%, rgba(0,0,0,0.6) 65%, transparent 95%)',
                 }}/>
        </div>

        <div className="relative z-10 flex flex-col max-w-xl">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
                <Link to={backTo}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] uppercase tracking-wider font-bold transition-all hover:bg-white bg-white/80 text-sky-900 border border-sky-300 shadow-xs">
                    <span className="material-symbols-outlined text-[14px]">arrow_back</span>
                    <span>{backLabel}</span>
                </Link>
                {badges.map((badge) => (
                    <span key={badge.label}
                          className={`px-2.5 py-0.5 rounded-md text-[10.5px] font-bold border shadow-2xs ${BADGE[badge.tone ?? 'sky']}`}>
                        {badge.label}
                    </span>
                ))}
            </div>

            <span className="text-[12px] sm:text-[13px] font-medium text-sky-800 leading-none mb-1">{lead}</span>
            <h1 className="font-serif text-[22px] sm:text-[27px] font-bold text-[#0C4A6E] tracking-tight leading-tight">
                {title}
            </h1>
            {meta && (
                <div className="flex items-center gap-2 mt-1.5 mb-2 flex-wrap">
                    <div className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0C4A6E]">
                        <span className="material-symbols-outlined text-[15px] text-[#0284C7]">location_on</span>
                        <span>{meta}</span>
                    </div>
                </div>
            )}
            {tagline && (
                <p className="text-[12px] sm:text-[13px] text-sky-900/80 font-normal leading-relaxed">{tagline}</p>
            )}
        </div>

        {verse && (
            <div
                className="relative z-10 hidden sm:flex flex-col items-center justify-center text-center px-4 max-w-[260px] mx-auto flex-shrink-0 select-text">
                <img src="/banner_lotus.svg" alt="" aria-hidden="true" className="mb-2 h-7 w-14 object-contain"/>
                <p className="font-serif italic font-normal text-[14px] text-[#2e434d] leading-normal">
                    “{verse.line1}<br/>{verse.line2}”
                </p>
                <img src="/banner_lotus_divider.svg" alt="" aria-hidden="true"
                     className="mt-1 h-7 w-20 object-contain"/>
            </div>
        )}

        <div className="hidden lg:block w-[28%] xl:w-[32%] flex-shrink-0 pointer-events-none" aria-hidden="true"/>
    </section>
)

/* ------------------------------------------------------- journey / progress */

export type RailStep = {
    /** The element id to scroll to; the section carries the same id. */
    id: string
    label: string
    icon: string
    tone: Tone
    /** Counts towards the completion bar. */
    done?: boolean
}

/**
 * The numbered journey strip. Each step scrolls to its section; the bar underneath counts the steps
 * that are already done, so it answers "how much is left" at a glance.
 */
export const StepRail = ({
                             steps,
                             completionLabel,
                             sectionsLabel,
                         }: {
    steps: RailStep[]
    completionLabel: string
    /** e.g. "3 of 5 sections complete" - built by the page, which knows the wording. */
    sectionsLabel: string
}) => {
    const done = steps.filter((step) => step.done).length
    const percent = Math.round((done / Math.max(steps.length, 1)) * 100)

    return (
        <div className="card p-3.5 sm:p-4 border border-[#E2E8F0] shadow-xs bg-white animate-fade-up">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {steps.map((step, index) => (
                    <button
                        /* Two steps may point at the same section (the counters, the queue), so the id
                           alone is not unique - key on the position to keep React quiet. */
                        key={`${step.id}-${index}`}
                        type="button"
                        onClick={() => document.getElementById(step.id)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start'
                        })}
                        className={`flex items-center gap-2.5 p-2 rounded-xl transition-all text-left border border-transparent group ${step.tone === 'sky' ? TONES.sky.hover : ''} ${step.tone === 'emerald' ? TONES.emerald.hover : ''} ${step.tone === 'amber' ? TONES.amber.hover : ''} ${step.tone === 'indigo' ? TONES.indigo.hover : ''} ${step.tone === 'purple' ? TONES.purple.hover : ''}`}
                    >
                        <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 shadow-2xs transition-colors ${TONES[step.tone].icon} group-hover:brightness-95`}>
                            <span className="material-symbols-outlined text-[17px]">{step.icon}</span>
                        </div>
                        <div className="min-w-0">
                            <div className={`text-[9.5px] font-bold uppercase tracking-wider ${TONES[step.tone].text}`}>
                                {String(index + 1).padStart(2, '0')}
                                {step.done && <span className="ml-1 opacity-70">✓</span>}
                            </div>
                            <div className="text-[12px] font-bold text-[#0F172A] truncate">{step.label}</div>
                        </div>
                    </button>
                ))}
            </div>

            <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs text-gray-500">
                    <span className="font-semibold text-[#0C4A6E]">{completionLabel}</span>
                    <span>{sectionsLabel}</span>
                </div>
                <div className="w-36 sm:w-48 h-2 rounded-full bg-gray-100 overflow-hidden">
                    <div
                        className="h-full bg-gradient-to-r from-[#38BDF8] via-[#059669] to-[#0C4A6E] transition-all duration-500 rounded-full"
                        style={{width: `${percent}%`}}/>
                </div>
            </div>
        </div>
    )
}

/* ------------------------------------------------------------------- card */

/**
 * The one card the form lives in: a colour accent on top, a header strip that says what this form is
 * and which record it belongs to, then the sections.
 */
export const FormCard = ({
                             icon,
                             badge,
                             formId,
                             heading,
                             description,
                             side,
                             children,
                         }: {
    icon: string
    badge?: string
    formId?: string
    heading: string
    description?: string
    /** Extra line or control in the header, e.g. a status pill. */
    side?: ReactNode
    children: ReactNode
}) => (
    <div className="card overflow-hidden animate-fade-up border border-sky-100 shadow-md bg-white">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#0284C7] via-[#38BDF8] to-[#0369A1]"/>

        {/* The header stacks on a phone: the icon and the heading get the width, the status strip and
            its buttons sit under them. Side by side, a 360 px screen gave the description a column
            two words wide and crushed the heading onto three lines. */}
        <div
            className="flex flex-col items-start gap-4 border-b border-sky-100 bg-[#F0F9FF] p-4 sm:flex-row sm:gap-5 sm:p-6 md:p-8">
            <div
                className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm bg-white text-[#0284C7] border-2 border-sky-300">
                <span className="material-symbols-outlined text-[26px]">{icon}</span>
            </div>
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                    {badge && (
                        <span className="text-[10px] uppercase tracking-wider font-bold text-sky-700">{badge}</span>
                    )}
                    {badge && formId && <span className="text-[10px] text-sky-300">•</span>}
                    {formId && <span className="text-[10px] font-mono text-sky-700 font-semibold">{formId}</span>}
                </div>
                <h2 className="text-[17px] sm:text-[19px] font-bold leading-tight text-[#0C4A6E]">{heading}</h2>
                {description && <p className="text-[13px] mt-1 text-sky-800/80">{description}</p>}
            </div>
            {side && <div className="w-full min-w-0 sm:w-auto sm:flex-none">{side}</div>}
        </div>

        <div className="p-6 md:p-8 space-y-8">{children}</div>
    </div>
)

/**
 * One numbered section. Same coloured header, icon chip and seal as Add User, and the fields inside
 * land on a two-column grid on anything wider than a phone.
 */
export const FormSection = ({
                                id,
                                step,
                                icon,
                                tone,
                                title,
                                seal,
                                right,
                                children,
                                columns = 2,
                            }: {
    id: string
    step?: number
    icon: string
    tone: Tone
    title: string
    seal?: string
    right?: ReactNode
    children: ReactNode
    /** 1 for full-width blocks (tables, paragraphs), 2 for fields. */
    columns?: 1 | 2
}) => (
    <section id={id} className="scroll-mt-24">
        <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-2.5 mb-4 pb-2.5 border-b p-3 rounded-xl ${TONES[tone].header}`}>
            <div className="flex items-center gap-2.5">
                <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shadow-2xs flex-shrink-0 ${TONES[tone].icon}`}>
                    <span className="material-symbols-outlined text-[19px]">{icon}</span>
                </span>
                <h3 className="text-[14px] sm:text-[15px] font-bold flex flex-wrap items-center gap-1.5 text-[#0F172A] leading-snug">
                    {step !== undefined && <span className="text-[#64748B] font-mono text-[12px]">{step}.</span>}
                    <span>{title}</span>
                </h3>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
                {right}
                {seal && (
                    <span
                        className={`px-2.5 py-0.5 sm:py-1 rounded-full text-[10.5px] font-bold uppercase tracking-wider border ${TONES[tone].seal}`}>
                        {seal}
                    </span>
                )}
            </div>
        </div>

        <div className={columns === 2 ? 'grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5' : 'space-y-4'}>
            {children}
        </div>
    </section>
)

/* ---------------------------------------------------------------- actions */

/** Cancel on the left, the committing actions on the right - the Add User footer. */
export const FormActions = ({cancel, children}: { cancel: ReactNode; children: ReactNode }) => (
    <div
        className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between pt-5 sm:pt-7 border-t border-slate-200 gap-3">
        {cancel}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
            {children}
        </div>
    </div>
)

/** The quiet line under the card: what the office keeps, and that the record is protected. */
export const AuditFootnote = ({note, badge}: { note: string; badge?: string }) => (
    <div className="mt-6 flex flex-col sm:flex-row items-center justify-between px-2 text-[11px] gap-2 text-[#64748B]">
        <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px] text-[#0C4A6E]">history_edu</span>
            <span>{note}</span>
        </div>
        {badge && (
            <div
                className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#CBD5E1] shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-[#166534] inline-block"/>
                <span className="font-semibold text-[#0F172A]">{badge}</span>
            </div>
        )}
    </div>
)

/* ------------------------------------------------------------------ alerts */

/** The banner strip Add User shows at the top: notice, error or a quiet explanation. */
export const FormAlert = ({
                              tone = 'info',
                              icon,
                              title,
                              children,
                              onClose,
                              closeLabel,
                          }: {
    tone?: 'info' | 'success' | 'error' | 'warn'
    icon?: string
    title?: string
    children?: ReactNode
    onClose?: () => void
    closeLabel?: string
}) => {
    const skin = {
        info: 'bg-[#E0F2FE] border-[#7DD3FC] text-[#075985]',
        success: 'bg-[#DCFCE7] border-[#166534] text-[#166534]',
        error: 'bg-[#FEE2E2] border-[#991B1B] text-[#991B1B]',
        warn: 'bg-[#FEF3C7] border-[#B45309] text-[#92400E]',
    }[tone]
    const glyph = icon ?? {info: 'info', success: 'check_circle', error: 'error', warn: 'warning'}[tone]

    return (
        <div role={tone === 'error' ? 'alert' : 'status'}
             className={`p-4 rounded-xl border text-sm font-semibold flex items-start gap-2 animate-fade-up shadow-sm ${skin}`}>
            <span className="material-symbols-outlined text-[20px] flex-none">{glyph}</span>
            <div className="flex-1 min-w-0">
                {title && <span className="block">{title}</span>}
                {children && <div className="font-normal mt-0.5 leading-relaxed">{children}</div>}
            </div>
            {onClose && (
                <button type="button" onClick={onClose} aria-label={closeLabel ?? 'Close'}
                        className="p-1 rounded-lg transition-colors hover:bg-black/5">
                    <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
            )}
        </div>
    )
}

/** A pair of read-only facts, used inside detail forms. */
export const ReadOnlyFact = ({label, value, icon}: { label: string; value: ReactNode; icon?: string }) => (
    <div className="min-w-0">
        <span className="form-label">{label}</span>
        <div
            className="flex items-center gap-2 rounded-xl border-[1.5px] border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[13.5px] font-medium text-[#0F172A]">
            {icon && <span className="material-symbols-outlined text-[17px] text-[#64748B]">{icon}</span>}
            <span className="min-w-0 break-words">{value}</span>
        </div>
    </div>
)