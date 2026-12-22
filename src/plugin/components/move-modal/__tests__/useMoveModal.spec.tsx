import { act, renderHook, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeMoveRepository } from "../../../../domain/usecases/__tests__/fakeMoveRepository";
import { moveSuccessStorageKey } from "../../../hooks/useMoveSuccessAlert";
import { MoveModalState } from "../move-modal-state";
import { useMoveModal } from "../useMoveModal";
import {
    compositionRootWith,
    moveContext,
    njandama,
    sv,
    svEnrollment,
    teiId,
    TestProviders,
} from "./moveModalFixtures";

const reloadEnrollmentPage = vi.fn();

vi.mock("../../../capture/reload-enrollment", () => ({
    reloadEnrollmentPage: (page: unknown) => reloadEnrollmentPage(page),
}));

const target = { teiId, programId: sv, enrollmentId: svEnrollment };

/** Opens the modal, chooses Njandama, reviews and moves: the hook then reloads the page. */
const moveToNjandama = async (): Promise<MoveModalState["kind"]> => {
    const compositionRoot = compositionRootWith(fakeMoveRepository({ context: moveContext() }));
    const { result } = renderHook(() => useMoveModal(target), {
        wrapper: ({ children }: Readonly<{ children: React.ReactNode }>) => (
            <TestProviders compositionRoot={compositionRoot}>{children}</TestProviders>
        ),
    });
    const kind = () => result.current[0].kind;
    const dispatch = () => result.current[1];

    await waitFor(() => expect(kind()).toBe("choosing"));
    act(() => dispatch()({ type: "current-destination-chosen", orgUnit: njandama.id }));
    act(() => dispatch()({ type: "review" }));
    await waitFor(() => expect(kind()).toBe("preview-ready"));
    act(() => dispatch()({ type: "move" }));
    await waitFor(() => expect(reloadEnrollmentPage).toHaveBeenCalledTimes(1));
    return kind();
};

describe("useMoveModal after a move", () => {
    beforeEach(() => {
        window.sessionStorage.clear();
        reloadEnrollmentPage.mockReset();
    });

    afterEach(() => vi.restoreAllMocks());

    it("keeps the success message for the reloaded page", async () => {
        const state = await moveToNjandama();

        expect([state, window.sessionStorage.getItem(moveSuccessStorageKey)]).toEqual([
            "done",
            "Record moved. Sexual Violence to Njandama MCHP.",
        ]);
    });

    it("leaves no success message behind when the page cannot reload", async () => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        reloadEnrollmentPage.mockImplementation(() => {
            throw new Error("Blocked by the browser");
        });

        const state = await moveToNjandama();

        expect([
            state,
            window.sessionStorage.getItem(moveSuccessStorageKey),
            logged.mock.calls.map(([message]) => message),
        ]).toEqual([
            "reload-failed",
            null,
            ["OCBA Move TEI: the enrollment page could not be reloaded"],
        ]);
    });
});
