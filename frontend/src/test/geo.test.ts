import { describe, expect, it } from "vitest";
import { computeBounds, formatRing, parseRing } from "../lib/geo";

describe("computeBounds (AUDIT H2: map must frame the data, not [0,0])", () => {
  it("returns null when there is nothing to show", () => {
    expect(computeBounds([])).toBeNull();
  });

  it("frames all points", () => {
    expect(
      computeBounds([
        [27.6892, 85.3278],
        [27.6899, 85.3265],
        [27.6881, 85.3284],
      ]),
    ).toEqual([
      [27.6881, 85.3265],
      [27.6899, 85.3284],
    ]);
  });

  it("pads a single point so the map can zoom to it", () => {
    const b = computeBounds([[27.6892, 85.3278]])!;
    expect(b[0][0]).toBeLessThan(27.6892);
    expect(b[1][0]).toBeGreaterThan(27.6892);
    expect(b[0][1]).toBeLessThan(85.3278);
    expect(b[1][1]).toBeGreaterThan(85.3278);
  });

  it("ignores NaN, Infinity and out-of-range points (AUDIT H1)", () => {
    expect(
      computeBounds([
        [Number.NaN, Number.NaN],
        [Infinity, 0],
        [91, 0],
        [0, 181],
      ]),
    ).toBeNull();
    const b = computeBounds([[Number.NaN, 1], [27.6892, 85.3278]])!;
    expect(b[0][0]).toBeCloseTo(27.6887, 4);
  });
});

describe("parseRing", () => {
  it("parses comma, space or semicolon separated lines", () => {
    expect(parseRing("27.1, 85.1\n27.2 85.2\r\n27.3;85.3\n\n")).toEqual([
      [27.1, 85.1],
      [27.2, 85.2],
      [27.3, 85.3],
    ]);
  });

  it("rejects bad input with a line number", () => {
    expect(() => parseRing("27.1, 85.1\nabc\n27.3, 85.3")).toThrow("Line 2");
    expect(() => parseRing("27.1, 85.1\n27.2, 85.2")).toThrow("at least 3");
    expect(() => parseRing("95, 85\n1, 1\n2, 2")).toThrow("Line 1");
  });

  it("round-trips with formatRing", () => {
    const ring: [number, number][] = [
      [27.688771, 85.328188],
      [27.688981, 85.327117],
      [27.689651, 85.327594],
    ];
    expect(parseRing(formatRing(ring))).toEqual(ring);
  });
});
