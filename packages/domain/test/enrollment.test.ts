import { describe, it, expect } from "vitest";
import { earliestEnrolledVersion } from "../src/enrollment";
import { row } from "./fixtures";

describe("T-03 enrolled version = earliest row", () => {
  it("later rows stamped with a newer version do not change the enrolled version", () => {
    const rows = [
      row({ enrolled_version: "2", module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }),
      row({ enrolled_version: "3", module_id: "M2", completed_at: "2026-12-01T10:00:00Z" }),
    ];
    expect(earliestEnrolledVersion(rows)).toBe("2");
  });

  it("compares real instants, not text: dd/mm/yyyy row is earlier than an ISO row", () => {
    // 05/11/2026 is 5 Nov. 2026-11-04T23:00Z is 4 Nov, so the ISO row is earliest.
    // A text sort would wrongly pick the slash row ("0" sorts before "2").
    const rows = [
      row({ enrolled_version: "1", completed_at: "05/11/2026 09:00" }),
      row({ enrolled_version: "2", completed_at: "2026-11-04T23:00:00Z" }),
    ];
    expect(earliestEnrolledVersion(rows)).toBe("2");
  });

  it("zone-less timestamps are read in the learner's timezone", () => {
    // 2026-11-04 23:30 in Asia/Kolkata (UTC+5:30) = 2026-11-04T18:00Z, earlier than the Z row below.
    const rows = [
      row({ enrolled_version: "1", timezone: "Asia/Kolkata", completed_at: "2026-11-04 23:30:00" }),
      row({ enrolled_version: "3", timezone: "Asia/Kolkata", completed_at: "2026-11-04T19:00:00Z" }),
    ];
    expect(earliestEnrolledVersion(rows)).toBe("1");
  });

  it("ties are not guessed: returns null when the earliest rows disagree", () => {
    const rows = [
      row({ enrolled_version: "1", completed_at: "2026-11-01T10:00:00Z" }),
      row({ enrolled_version: "2", completed_at: "2026-11-01T10:00:00Z" }),
    ];
    expect(earliestEnrolledVersion(rows)).toBeNull();
  });
});
