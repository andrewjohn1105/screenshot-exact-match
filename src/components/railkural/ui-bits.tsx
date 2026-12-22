import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Panel({
  title,
  aside,
  children,
  className,
}: {
  title?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border bg-card p-4 shadow-lg shadow-background/40 sm:p-5",
        className,
      )}
    >
      {title ? (
        <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 className="truncate font-display text-sm font-semibold tracking-[0.18em] text-muted-foreground uppercase">
            {title}
          </h2>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="mb-6 max-w-3xl">
      <p className="font-display text-xs font-semibold tracking-[0.25em] text-primary uppercase">
        {eyebrow}
      </p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-wide sm:text-4xl">{title}</h1>
      {children ? (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          {children}
        </p>
      ) : null}
    </header>
  );
}

export function DemoTag({ children = "Demonstration data" }: { children?: ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium tracking-wide text-primary uppercase">
      <span className="size-1.5 rounded-full bg-primary" />
      {children}
    </span>
  );
}

export function RadioGroup({
  children,
  className,
  ariaLabel,
  ariaLabelledBy,
}: {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    if (
      key !== "ArrowRight" &&
      key !== "ArrowDown" &&
      key !== "ArrowLeft" &&
      key !== "ArrowUp" &&
      key !== "Home" &&
      key !== "End"
    ) {
      return;
    }

    const radios = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        '[role="radio"]:not([disabled]):not([aria-disabled="true"])',
      ),
    );
    if (radios.length === 0) return;

    const currentIndex = radios.findIndex((el) => el === document.activeElement);
    if (currentIndex === -1 && document.activeElement !== event.currentTarget) return;

    event.preventDefault();

    let nextIndex = 0;
    if (key === "Home") {
      nextIndex = 0;
    } else if (key === "End") {
      nextIndex = radios.length - 1;
    } else if (key === "ArrowRight" || key === "ArrowDown") {
      nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % radios.length;
    } else {
      nextIndex = currentIndex <= 0 ? radios.length - 1 : currentIndex - 1;
    }

    const target = radios[nextIndex];
    if (!target) return;
    target.focus();
    target.click();
  };

  return (
    <div
      role="radiogroup"
      {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
      {...(ariaLabelledBy ? { "aria-labelledby": ariaLabelledBy } : {})}
      onKeyDown={handleKeyDown}
      className={className}
    >
      {children}
    </div>
  );
}

/** One option in a single-choice or multi-choice button group. */
export function ChoiceButton({
  selected,
  mode,
  onClick,
  children,
  className,
  label,
  tabIndex,
}: {
  selected: boolean;
  mode: "radio" | "toggle";
  onClick: () => void;
  children: ReactNode;
  className?: string;
  label?: string;
  tabIndex?: number;
}) {
  const aria =
    mode === "radio" ? { role: "radio", "aria-checked": selected } : { "aria-pressed": selected };
  return (
    <button
      type="button"
      {...aria}
      {...(label ? { "aria-label": label } : {})}
      {...(tabIndex !== undefined ? { tabIndex } : {})}
      onClick={onClick}
      className={cn(
        "cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-secondary/50 text-foreground hover:border-primary/60 hover:bg-secondary",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed bg-card/50 p-8 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      <div className="mt-2 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}
