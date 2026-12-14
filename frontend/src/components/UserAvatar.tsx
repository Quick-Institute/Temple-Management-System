import {useState} from 'react'

/*
 * One avatar, everywhere.
 *
 * The picture uploaded on /settings has to look the same in the top bar, the dashboard header, the
 * account menu and the Settings card, so none of them draws its own circle any more: they all render
 * this component with the session's `avatarUrl`.
 *
 * When there is no picture - or the URL stops resolving, for instance because the file was deleted
 * from uploads/avatar - it falls back to the initials on the gold disc, which is exactly the avatar
 * the app had before pictures existed. A failed load is remembered per URL, so a broken link is not
 * retried on every render.
 *
 * `shape` is `circle` in the bars and `square` on the Settings page, where the picture is the thing
 * being edited and a square reads as a photo rather than as a status dot.
 */

export type UserAvatarProps = {
    /** The uploaded picture, when there is one. */
    src?: string | null
    /** "NP" - shown when there is no picture. */
    initials: string
    /** The person's name, for the alt text. */
    name?: string
    /** Pixel size of the avatar. */
    size?: number
    /** `circle` (default) in the bars; `square` on the Settings page. */
    shape?: 'circle' | 'square'
    /** Extra classes for the wrapper (margins, ring colour overrides). */
    className?: string
}

const FALLBACK_CLASS = 'bg-gold-500 font-bold text-sage-950 ring-2 ring-gold-200'

export const UserAvatar = ({
                               src,
                               initials,
                               name,
                               size = 36,
                               shape = 'circle',
                               className = '',
                           }: UserAvatarProps) => {
    const [broken, setBroken] = useState<string | null>(null)
    const showImage = Boolean(src) && broken !== src
    const corners = shape === 'square' ? 'rounded-xl' : 'rounded-full'

    return (
        <span
            className={`grid flex-none place-items-center overflow-hidden ${corners} ${showImage ? '' : FALLBACK_CLASS} ${className}`}
            style={{width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.31))}}
            aria-hidden={showImage ? undefined : true}>
            {showImage && src ? (
                <img
                    src={src}
                    alt={name ? `${name}'s picture` : 'Profile picture'}
                    className="h-full w-full object-cover"
                    loading="lazy"
                    onError={() => setBroken(src)}
                />
            ) : (
                <span aria-hidden="true">{initials}</span>
            )}
        </span>
    )
}