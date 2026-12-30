import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({
      to,
      children,
      activeOptions: _activeOptions,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      activeOptions?: unknown;
      [key: string]: unknown;
    }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

import { AppShell } from "@/components/railkural/AppShell";
import { AboutPage } from "@/routes/about";
import { ContactPage } from "@/routes/contact";

describe("Contact Us page and navigation", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders official email, secure Instagram link, welcoming copy, and no backend form", () => {
    const { container } = render(<ContactPage />);

    expect(container.querySelector("form")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /We'd love to hear from you/i,
    );
    expect(container.textContent).toMatch(/feedback/i);
    expect(container.textContent).toMatch(/suggestions/i);
    expect(container.textContent).toMatch(/bug reports/i);
    expect(container.textContent).toMatch(/feature requests/i);

    const emailLinks = screen.getAllByRole("link", {
      name: /railkural2027@gmail\.com|Open Email App/i,
    });
    expect(emailLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of emailLinks) {
      expect(link).toHaveAttribute("href", "mailto:railkural2027@gmail.com");
    }

    const officialIgLinks = screen.getAllByRole("link", { name: /@railkural/i });
    expect(officialIgLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of officialIgLinks) {
      expect(link).toHaveAttribute("href", "https://www.instagram.com/railkural/");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }

    // Creator identity remains separate from official RailKural account
    const creatorSection = screen.getByRole("region", { name: "Creator Identity" });
    expect(within(creatorSection).getByText("Andrew")).toBeInTheDocument();
    const creatorIgLink = within(creatorSection).getByRole("link", { name: /@drizzlingwind/i });
    expect(creatorIgLink).toHaveAttribute("href", "https://www.instagram.com/drizzlingwind/");
    expect(creatorIgLink).toHaveAttribute("target", "_blank");
    expect(creatorIgLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(creatorIgLink).not.toHaveAttribute("href", "https://www.instagram.com/railkural/");
  });

  it("copies the official email address and shows confirmation feedback", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<ContactPage />);

    const copyBtn = screen.getByTestId("copy-email-btn");
    expect(copyBtn).toHaveTextContent("Copy Email");
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("railkural2027@gmail.com");
      expect(copyBtn).toHaveTextContent("Copied");
    });
    expect(screen.getByTestId("copy-email-status")).toHaveTextContent(
      "Copied railkural2027@gmail.com to your clipboard.",
    );
  });

  it("handles clipboard copy failures gracefully without throwing", async () => {
    const writeText = vi.fn(async () => {
      throw new Error("Permission denied");
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<ContactPage />);
    fireEvent.click(screen.getByTestId("copy-email-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("copy-email-status")).toHaveTextContent(/Automatic copy failed/i);
    });
  });

  it("links to /contact from the About page and keeps Creator & Credits separate", () => {
    render(<AboutPage />);

    const creditsSection = screen.getByRole("region", { name: "Creator & Credits" });
    expect(within(creditsSection).getByText("Andrew")).toBeInTheDocument();
    expect(within(creditsSection).getByRole("link", { name: /@drizzlingwind/i })).toHaveAttribute(
      "href",
      "https://www.instagram.com/drizzlingwind/",
    );

    const contactSection = screen.getByRole("region", { name: "Contact Us" });
    expect(
      within(contactSection).getByRole("link", { name: /railkural2027@gmail\.com/i }),
    ).toHaveAttribute("href", "mailto:railkural2027@gmail.com");
    const igLink = within(contactSection).getByRole("link", { name: /@railkural/i });
    expect(igLink).toHaveAttribute("href", "https://www.instagram.com/railkural/");
    expect(igLink).toHaveAttribute("target", "_blank");
    expect(igLink).toHaveAttribute("rel", "noopener noreferrer");

    const contactPageLinks = within(contactSection).getAllByRole("link", {
      name: /Contact Page|Visit Contact Us/i,
    });
    for (const link of contactPageLinks) {
      expect(link).toHaveAttribute("href", "/contact");
    }
  });

  it("links to /contact from the global footer while keeping creator credits separate and out of primary nav", () => {
    render(
      <AppShell>
        <div>Page body</div>
      </AppShell>,
    );

    const primaryNav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(primaryNav).queryByRole("link", { name: /Contact Us/i })).toBeNull();

    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "Contact Us" })).toHaveAttribute(
      "href",
      "/contact",
    );
    expect(within(footer).getByText("Andrew")).toBeInTheDocument();
    expect(within(footer).getByRole("link", { name: "@drizzlingwind" })).toHaveAttribute(
      "href",
      "https://www.instagram.com/drizzlingwind/",
    );
  });
});
