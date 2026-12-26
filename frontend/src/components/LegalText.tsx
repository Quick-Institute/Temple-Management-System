import {type ReactNode, useSyncExternalStore} from 'react'
import {publicSettings, subscribePublicSettings} from '../services/platformPublic'

/*
 * Renders the two inline marks the legal documents use:
 *   **bold**   -> <strong>
 *   `mono`     -> <code>
 * Everything else is plain text. Keeping the markup out of JSX is what lets the same sentence be
 * translated in the data files without touching a component.
 */
const TOKEN = /(\*\*[^*]+\*\*|`[^`]+`)/g

/*
 * The two contact details the legal documents print are platform settings, so they are substituted
 * here rather than baked into the sentences: the same paragraph exists in English and in Sinhala,
 * and rewriting both whenever the office changes its number is exactly the kind of edit that gets
 * forgotten in one of them.
 *
 * The literals below are the values the documents were written with. If an administrator changes
 * them on Platform Settings, the published text follows; if the public settings route is
 * unreachable, the text simply reads as written.
 */
const withContacts = (text: string, email: string, phone: string): string =>
    text
        .replaceAll('contact@inquicksolutions.com', email)
        .replaceAll('+94 11 727 5300', phone)

export const LegalText = ({text}: { text: string }) => {
    /*
     * The contacts are read from the public settings, which arrive after the first paint. Without
     * this subscription the document would already be drawn with the build's own values and would
     * keep them until the reader navigated away - the answer would arrive and nothing would change.
     */
    const contacts = useSyncExternalStore(subscribePublicSettings, publicSettings)
    const parts = withContacts(text, contacts.supportEmail, contacts.supportPhone).split(TOKEN).filter((part) => part !== '')

    return (
        <>
            {parts.map((part, index): ReactNode => {
                if (part.startsWith('**') && part.endsWith('**')) {
                    return (
                        <strong key={index} className="font-semibold text-sage-900">
                            {part.slice(2, -2)}
                        </strong>
                    )
                }
                if (part.startsWith('`') && part.endsWith('`')) {
                    return (
                        <code key={index}
                              className="rounded-md border border-line bg-[#f1f8fd] px-1.5 py-0.5 font-mono text-[0.88em] break-all text-sage-800">
                            {part.slice(1, -1)}
                        </code>
                    )
                }
                return <span key={index}>{part}</span>
            })}
        </>
    )
}