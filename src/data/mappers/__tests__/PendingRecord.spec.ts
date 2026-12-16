import { describe, expect, it } from "vitest";
import { abandonedAfterMs, isIdle, PendingRecord } from "../PendingRecord";

const now = new Date("2026-03-04T10:00:00.000Z");
const takenAgo = (ms: number): string => new Date(now.getTime() - ms).toISOString();

const pendingRecord = (overrides: Partial<PendingRecord> = {}): PendingRecord => ({
    lockId: "LockIdRun01",
    takenAt: now.toISOString(),
    releasedAt: undefined,
    destinations: {},
    locked: [],
    ...overrides,
});

describe("isIdle", () => {
    describe("a record still held", () => {
        it.each([
            ["taken just now", 0],
            ["taken a minute ago", 60 * 1000],
            ["taken exactly when it would be abandoned", abandonedAfterMs],
        ])("is busy when %s", (_, ago) => {
            expect(isIdle(pendingRecord({ takenAt: takenAgo(ago) }), now)).toBe(false);
        });
    });

    describe("a record no move holds", () => {
        it("is idle once released, however recently it was taken", () => {
            expect(isIdle(pendingRecord({ releasedAt: now.toISOString() }), now)).toBe(true);
        });

        it("is idle when takenAt cannot be read as a date, so the lock cannot last forever", () => {
            expect(isIdle(pendingRecord({ takenAt: "yesterday" }), now)).toBe(true);
        });

        it("is idle once abandoned, a millisecond past the limit", () => {
            expect(isIdle(pendingRecord({ takenAt: takenAgo(abandonedAfterMs + 1) }), now)).toBe(
                true
            );
        });
    });
});
