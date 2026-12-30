import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Bug,
  Check,
  Copy,
  ExternalLink,
  Instagram,
  Lightbulb,
  Mail,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/railkural/head";

const OFFICIAL_EMAIL = "railkural2027@gmail.com";
const OFFICIAL_INSTAGRAM_HANDLE = "@railkural";
const OFFICIAL_INSTAGRAM_URL = "https://www.instagram.com/railkural/";

const CREATOR_NAME = "Andrew";
const CREATOR_INSTAGRAM_HANDLE = "@drizzlingwind";
const CREATOR_INSTAGRAM_URL = "https://www.instagram.com/drizzlingwind/";

const TOPICS = [
  {
    icon: MessageSquare,
    title: "Feedback",
    text: "Share what you enjoy about RailKural or what feels awkward during announcements.",
  },
  {
    icon: Lightbulb,
    title: "Suggestions",
    text: "Recommend station names, pronunciation fixes, or workflow improvements.",
  },
  {
    icon: Bug,
    title: "Bug Reports",
    text: "Let us know your device, browser, and the steps that caused an issue.",
  },
  {
    icon: Sparkles,
    title: "Feature Requests",
    text: "Tell us which railway announcement or simulation features you want next.",
  },
] as const;

export const Route = createFileRoute("/contact")({
  head: () =>
    pageHead(
      "Contact Us",
      "Reach RailKural for feedback, suggestions, bug reports, and feature requests.",
    ),
  component: ContactPage,
});

function fallbackCopyText(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export function ContactPage() {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const scheduleReset = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setCopyState("idle");
      timerRef.current = null;
    }, 2500);
  };

  const handleCopyEmail = async () => {
    let copied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(OFFICIAL_EMAIL);
        copied = true;
      } else {
        copied = fallbackCopyText(OFFICIAL_EMAIL);
      }
    } catch {
      copied = fallbackCopyText(OFFICIAL_EMAIL);
    }

    if (copied) {
      setCopyState("copied");
      toast.success("Email address copied to clipboard.");
    } else {
      setCopyState("error");
      toast.error("Could not copy automatically. Please copy the email address manually.");
    }
    scheduleReset();
  };

  return (
    <>
      <PageHeader eyebrow="Contact Us" title="We'd love to hear from you">
        Have feedback, suggestions, bug reports, or feature requests for RailKural? Reach out
        through our official email or Instagram account below — every message helps make the station
        experience better.
      </PageHeader>

      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
        <Panel
          title="Official Email"
          aside={<Mail className="size-4 shrink-0 text-primary" aria-hidden="true" />}
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            Send detailed feedback, pronunciation notes, bug reports, or feature ideas straight to
            the RailKural inbox.
          </p>
          <div className="mt-4 rounded-md border border-border bg-secondary p-4">
            <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              Email Address
            </p>
            <a
              href={`mailto:${OFFICIAL_EMAIL}`}
              className="mt-1.5 inline-flex max-w-full items-center gap-2 rounded-sm font-display text-base font-semibold break-all text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:text-lg"
            >
              <span>{OFFICIAL_EMAIL}</span>
            </a>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant={copyState === "copied" ? "default" : "outline"}
                size="sm"
                data-testid="copy-email-btn"
                onClick={() => void handleCopyEmail()}
              >
                {copyState === "copied" ? (
                  <>
                    <Check className="size-4 shrink-0" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-4 shrink-0" aria-hidden="true" />
                    <span>Copy Email</span>
                  </>
                )}
              </Button>
              <a
                href={`mailto:${OFFICIAL_EMAIL}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-primary/50 bg-background px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <Mail className="size-4 shrink-0" aria-hidden="true" />
                <span>Open Email App</span>
              </a>
            </div>
            <p
              role="status"
              aria-live="polite"
              data-testid="copy-email-status"
              className="mt-2 min-h-4 text-xs text-muted-foreground"
            >
              {copyState === "copied"
                ? "Copied railkural2027@gmail.com to your clipboard."
                : copyState === "error"
                  ? "Automatic copy failed — select the email address above to copy it manually."
                  : ""}
            </p>
          </div>
        </Panel>

        <Panel
          title="Official Instagram"
          aside={<Instagram className="size-4 shrink-0 text-primary" aria-hidden="true" />}
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            Follow RailKural for updates, announcements, and community highlights, or send a quick
            direct message with suggestions.
          </p>
          <div className="mt-4 rounded-md border border-border bg-secondary p-4">
            <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              Official Account
            </p>
            <a
              href={OFFICIAL_INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 inline-flex items-center gap-1.5 rounded-sm font-display text-lg font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <span>{OFFICIAL_INSTAGRAM_HANDLE}</span>
              <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
            </a>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Opens instagram.com/railkural in a new tab.
            </p>
            <div className="mt-4">
              <a
                href={OFFICIAL_INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-primary/50 bg-background px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <Instagram className="size-4 shrink-0" aria-hidden="true" />
                <span>Follow {OFFICIAL_INSTAGRAM_HANDLE}</span>
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            </div>
          </div>
        </Panel>
      </div>

      <section aria-label="What to reach out about" className="mt-6 max-w-5xl">
        <Panel title="What You Can Share With Us">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TOPICS.map((topic) => (
              <div
                key={topic.title}
                className="min-w-0 rounded-md border border-border bg-secondary p-4"
              >
                <topic.icon className="size-4 text-primary" aria-hidden="true" />
                <h3 className="mt-2.5 font-display text-sm font-semibold text-foreground">
                  {topic.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{topic.text}</p>
              </div>
            ))}
          </div>
        </Panel>
      </section>

      <section aria-label="Creator Identity" className="mt-6 max-w-5xl">
        <Panel
          title="Creator & Credits"
          aside={
            <span className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              Personal Profile
            </span>
          }
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm leading-relaxed text-muted-foreground">
              <p>
                RailKural is created and administered by{" "}
                <span className="font-semibold text-foreground">{CREATOR_NAME}</span> (
                <a
                  href={CREATOR_INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <span>{CREATOR_INSTAGRAM_HANDLE}</span>
                  <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                </a>
                ), separate from the official{" "}
                <span className="font-medium text-foreground">{OFFICIAL_INSTAGRAM_HANDLE}</span>{" "}
                project account.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Made in Tamil Nadu, India · Made by a RailFan, made for a Rail Fan
              </p>
            </div>
            <Link
              to="/about"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <span>About RailKural</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </Panel>
      </section>
    </>
  );
}
