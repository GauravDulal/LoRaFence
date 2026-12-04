import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { NodePopup } from "../components/NodePopup";
import type { NodeSummary } from "../types";

const hostile = '<img src=x onerror="window.__pwned=1">';

const node: NodeSummary = {
  id: 7,
  node_uid: "NODE_7",
  display_name: hostile,
  species: "<b>Tiger</b>",
  color: "#e11d48",
  geofence_id: 1,
  is_active: true,
  last_seen_at: new Date().toISOString(),
  zone: "WARNING",
  latest: {
    id: 1,
    seq: 1,
    fix_time: new Date().toISOString(),
    recv_time: new Date().toISOString(),
    lat: 27.68875,
    lon: 85.3275,
    hdop: 3.1,
    sats: 6,
    battery_mv: 3750,
    rssi: -101,
    snr: 4.5,
    reported_zone: "WARNING",
    evaluated_zone: "WARNING",
    fix_ok: false,
  },
};

describe("NodePopup (AUDIT C3: no HTML injection through node data)", () => {
  it("renders hostile names as plain text", () => {
    const { container } = render(
      <MemoryRouter>
        <NodePopup node={node} />
      </MemoryRouter>,
    );
    expect(screen.getByText(hostile)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it("shows zone, position, fix quality and a history link", () => {
    render(
      <MemoryRouter>
        <NodePopup node={node} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Warning")).toBeInTheDocument();
    expect(screen.getByText(/27\.688750, 85\.327500/)).toBeInTheDocument();
    expect(screen.getByText(/\(poor\)/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open history/i })).toHaveAttribute("href", "/app/nodes/7");
  });

  it("handles a collar that has never reported", () => {
    render(
      <MemoryRouter>
        <NodePopup node={{ ...node, latest: null, zone: "UNKNOWN" }} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/no position received yet/i)).toBeInTheDocument();
  });
});
