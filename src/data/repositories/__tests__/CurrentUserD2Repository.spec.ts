import { describe, expect, it } from "vitest";
import { CurrentUser } from "../../../domain/entities/CurrentUser";
import { getMockApi } from "../../../types/d2-api";
import { CurrentUserD2Repository } from "../CurrentUserD2Repository";

const meUrl = "/me";
const userId = "CurrentUser01";
const firstRoleId = "MoveRoleId01";
const secondRoleId = "OtherRoleId1";
const captureRoot = "CaptureRoot1";
const otherCaptureRoot = "CaptureRoot2";

const meResponse = (authorities: ReadonlyArray<string>): unknown => ({
    id: userId,
    userRoles: [{ id: firstRoleId }, { id: secondRoleId }],
    organisationUnits: [{ id: captureRoot }, { id: otherCaptureRoot }],
    authorities,
});

const authorityFlags = (currentUser: CurrentUser) => ({
    canEditExpired: currentUser.canEditExpired,
    canReopenCompleted: currentUser.canReopenCompleted,
});

const getCurrentUser = (me: unknown): Promise<CurrentUser> => {
    const { api, mock } = getMockApi();
    mock.onGet(meUrl).reply(200, me);

    return new CurrentUserD2Repository(api).get();
};

describe("CurrentUserD2Repository", () => {
    it("maps the user id, its role ids and its data capture org units", async () => {
        const currentUser = await getCurrentUser(meResponse([]));

        expect(currentUser).toEqual({
            id: userId,
            userRoleIds: [firstRoleId, secondRoleId],
            canEditExpired: false,
            canReopenCompleted: false,
            captureRoots: [captureRoot, otherCaptureRoot],
        });
    });

    describe("authority flags", () => {
        it("are both false without F_EDIT_EXPIRED, F_UNCOMPLETE_EVENT or ALL", async () => {
            const currentUser = await getCurrentUser(
                meResponse(["F_TEI_CASCADE_DELETE", "F_ENROLLMENT_CASCADE_DELETE"])
            );

            expect(authorityFlags(currentUser)).toEqual({
                canEditExpired: false,
                canReopenCompleted: false,
            });
        });

        it("set only canEditExpired with F_EDIT_EXPIRED", async () => {
            const currentUser = await getCurrentUser(meResponse(["F_EDIT_EXPIRED"]));

            expect(authorityFlags(currentUser)).toEqual({
                canEditExpired: true,
                canReopenCompleted: false,
            });
        });

        it("set only canReopenCompleted with F_UNCOMPLETE_EVENT", async () => {
            const currentUser = await getCurrentUser(meResponse(["F_UNCOMPLETE_EVENT"]));

            expect(authorityFlags(currentUser)).toEqual({
                canEditExpired: false,
                canReopenCompleted: true,
            });
        });

        it("are both true with ALL", async () => {
            const currentUser = await getCurrentUser(meResponse(["ALL"]));

            expect(authorityFlags(currentUser)).toEqual({
                canEditExpired: true,
                canReopenCompleted: true,
            });
        });
    });
});
