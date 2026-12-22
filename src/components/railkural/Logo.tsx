export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" className="fill-secondary" />
      <circle cx="24" cy="32" r="9" className="fill-primary" />
      <path
        d="M38 20a17 17 0 0 1 0 24M45 13a27 27 0 0 1 0 38"
        fill="none"
        strokeWidth="4.5"
        strokeLinecap="round"
        className="stroke-foreground"
      />
      <path d="M10 54h44" strokeWidth="3" strokeLinecap="round" className="stroke-steel" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <LogoMark className="size-10 shrink-0" />
      <div className="min-w-0">
        <p className="font-display text-xl leading-none font-bold tracking-wide">
          Rail<span className="text-primary">Kural</span>
        </p>
        <p className="mt-1 truncate text-[11px] tracking-wide text-muted-foreground">
          The Voice of Every Station
        </p>
      </div>
    </div>
  );
}
