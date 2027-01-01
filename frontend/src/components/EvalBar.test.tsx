import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeLine } from "../test/fixtures";
import { EvalBar, formatEvaluation } from "./EvalBar";

describe("formatEvaluation", () => {
  it.each([
    [makeLine({ score_cp: 135 }), "+1.35"],
    [makeLine({ score_cp: -50 }), "-0.50"],
    [makeLine({ score_cp: 0 }), "0.00"],
    [makeLine({ score_cp: null, score_mate: 3 }), "+M3"],
    [makeLine({ score_cp: null, score_mate: -2 }), "-M2"],
    [null, "0.00"],
  ])("formats line %#", (line, expected) => {
    expect(formatEvaluation(line, false, "white")).toBe(expected);
  });

  it("shows the result after checkmate", () => {
    expect(formatEvaluation(null, true, "white")).toBe("0-1");
    expect(formatEvaluation(null, true, "black")).toBe("1-0");
  });
});

describe("EvalBar", () => {
  it.each([
    [makeLine({ score_cp: 0 }), "50"],
    [makeLine({ score_cp: 5000 }), "96"],
    [makeLine({ score_cp: null, score_mate: -1 }), "0"],
  ])("fills White's share for line %#", (line, expected) => {
    render(<EvalBar topLine={line} turn="white" orientation="white" isCheckmate={false} />);
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe(expected);
  });
});
