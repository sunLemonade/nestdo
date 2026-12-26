import { useId } from 'react';

export function Logo({ size = 28 }: { size?: number }) {
  const gradientId = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradientId})`} />
      <path
        d="M17 45c3.5 6 8.5 9 15 9s11.5-3 15-9"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.42"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M19 32.5 28.5 42 46 22"
        fill="none"
        stroke="#ffffff"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
