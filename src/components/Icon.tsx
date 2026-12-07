import { useId, type ReactNode } from 'react';

const paths = {
  home: <path d="M12.5 17.5v-6.67a.83.83 0 0 0-.83-.83H8.33a.83.83 0 0 0-.83.83v6.67M2.5 8.33a1.67 1.67 0 0 1 .59-1.27l5.83-5a1.67 1.67 0 0 1 2.16 0l5.83 5a1.67 1.67 0 0 1 .59 1.27v7.5a1.67 1.67 0 0 1-1.67 1.67H4.17A1.67 1.67 0 0 1 2.5 15.83z" />,
  'chart-line': <path d="M2.5 2.5v13.33a1.67 1.67 0 0 0 1.67 1.67H17.5M15.83 7.5l-4.16 4.17-3.34-3.34-2.5 2.5" />,
  'clock-arrow-up': <path d="M10 5v5l1.3.65M11.02 18.27A8.33 8.33 0 1 1 18.33 10.28M18.33 15 15 11.67 11.67 15M15 11.67v6.66" />,
  info: <><circle cx="10" cy="10" r="7.5" /><path d="M10 9v4.5" /><circle cx="10" cy="6.35" r=".6" fill="currentColor" /></>,
  sun: <><circle cx="10" cy="10" r="3.2" /><path d="M10 2v1.6M10 16.4V18M2 10h1.6M16.4 10H18M4.34 4.34l1.13 1.13M14.53 14.53l1.13 1.13M4.34 15.66l1.13-1.13M14.53 5.47l1.13-1.13" /></>,
  moon: <path d="M16.5 11.6A6.8 6.8 0 0 1 8.4 3.5a6.8 6.8 0 1 0 8.1 8.1z" />,
  'arrow-left': <path d="M12.5 15 7.5 10l5-5" />,
  'arrow-right': <path d="m7.5 15 5-5-5-5" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

/** Elexea mark: a lowercase "e" whose bowl holds seawater, the crossbar is the wave line. */
export function BrandMark({ size = 26, className }: { size?: number; className?: string }) {
  const clip = useId();
  return <svg className={className} width={size} height={size} viewBox="2.5 2.5 27 27" fill="none" aria-hidden="true" focusable="false">
    <defs><clipPath id={clip}><circle cx="16" cy="16" r="8.6" /></clipPath></defs>
    <path d="M4.6 16.2c2.3-2.6 4.6-2.6 6.9 0s4.6 2.6 6.9 0 4.6-2.6 6.9 0L26.9 16.2V32H4.6Z" fill="var(--color-brand)" clipPath={`url(#${clip})`} />
    <path d="M27.2 16.2A11.2 11.2 0 1 0 24.6 23.4" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" />
    <path d="M4.8 16.2c2.3-2.6 4.6-2.6 6.9 0s4.6 2.6 6.9 0 4.6-2.6 6.9 0" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}

/** Wordmark: the mark stands in for the first "e"; the "x" is the spark. */
export function Wordmark({ className, markClassName }: { className?: string; markClassName?: string }) {
  return <span className={className} role="img" aria-label="Elexea">
    <BrandMark className={markClassName} size={26} />
    <span aria-hidden="true">le<b>x</b>ea</span>
  </span>;
}
