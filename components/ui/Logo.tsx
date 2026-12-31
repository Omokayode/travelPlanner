// The app's mark: the compass icon (public/icon.svg) and "Travel Planner" in the display serif.
// size: "sm" top bar, "lg" login page; byline adds a small "by JKBLabs".
/* eslint-disable @next/next/no-img-element -- a tiny static SVG */
import clsx from 'clsx'
import { APP_NAME } from '@/lib/config'

export default function Logo({ size = 'sm', byline = false, className }: { size?: 'sm' | 'lg'; byline?: boolean; className?: string }) {
  const [first, ...rest] = APP_NAME.split(' ')
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <img src="/icon.svg" alt="" aria-hidden className={clsx('shrink-0 rounded-[22%] shadow-sm', size === 'lg' ? 'w-10 h-10' : 'w-7 h-7')} />
      <span className="leading-none">
        <span className={clsx('font-display font-semibold text-ink tracking-tight whitespace-nowrap', size === 'lg' ? 'text-2xl' : 'text-lg')}>
          {first} <span className="text-accent">{rest.join(' ')}</span>
        </span>
        {byline && <span className="block text-[11px] text-ink-4 mt-1 tracking-wide">by JKBLabs</span>}
      </span>
    </span>
  )
}
