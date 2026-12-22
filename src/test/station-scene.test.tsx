import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StationScene } from "@/components/railkural/StationScene";
import { cameraForAnnouncement } from "@/components/railkural/scene/camera";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";

describe("2.5D StationScene simulation", () => {
  it("maps each announcement type to a matching camera angle", () => {
    expect(cameraForAnnouncement("arriving")).toBe("front_3q");
    expect(cameraForAnnouncement("coach_position")).toBe("side_tracking");
    expect(cameraForAnnouncement("late")).toBe("birds_eye");
    expect(cameraForAnnouncement("departing")).toBe("rear_departure");
    expect(cameraForAnnouncement("on_platform")).toBe("passenger_pov");
    expect(cameraForAnnouncement("cancelled")).toBe("front_3q");
  });

  it("renders all five manual camera controls and switches angles on click", () => {
    render(<StationScene form={{ ...DEFAULT_FORM, type: "arriving" }} />);

    expect(
      screen.getByRole("region", { name: "Station simulation viewport and camera controls" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Front 3/4" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("train")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Side Track" }));
    expect(screen.getByRole("button", { name: "Side Track" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("img", { name: /Side tracking view/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Bird's-Eye" }));
    expect(screen.getByRole("img", { name: /Elevated bird's-eye view/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rear Depart" }));
    expect(screen.getByRole("img", { name: /Rear departure view/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Passenger" }));
    expect(screen.getByRole("img", { name: /Passenger perspective/i })).toBeInTheDocument();
  });

  it("follows announcement type changes when Auto is enabled and locks when manually overridden", () => {
    const { rerender } = render(<StationScene form={{ ...DEFAULT_FORM, type: "arriving" }} />);
    expect(screen.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: /Front three-quarter view/i })).toBeInTheDocument();

    rerender(<StationScene form={{ ...DEFAULT_FORM, type: "departing" }} />);
    expect(screen.getByRole("img", { name: /Rear departure view/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Side Track" }));
    expect(screen.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "false");

    rerender(<StationScene form={{ ...DEFAULT_FORM, type: "on_platform" }} />);
    expect(screen.getByRole("img", { name: /Side tracking view/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Auto" }));
    expect(screen.getByRole("img", { name: /Passenger perspective/i })).toBeInTheDocument();
  });

  it("supports pausing, resuming, and hiding train on cancelled/late announcements", () => {
    const { rerender } = render(<StationScene form={{ ...DEFAULT_FORM, type: "arriving" }} />);

    const pauseBtn = screen.getByRole("button", { name: "Pause animation" });
    fireEvent.click(pauseBtn);
    expect(screen.getByRole("button", { name: "Resume animation" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(screen.getByRole("button", { name: "Pause animation" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    rerender(<StationScene form={{ ...DEFAULT_FORM, type: "cancelled", platform: null }} />);
    expect(screen.queryByTestId("train")).not.toBeInTheDocument();
  });
});
