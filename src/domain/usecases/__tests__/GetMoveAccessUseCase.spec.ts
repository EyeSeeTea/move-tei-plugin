import { describe, expect, it } from "vitest";
import { MoveAccess } from "../../entities/MoveAccess";
import { CurrentUser } from "../../entities/CurrentUser";
import { CurrentUserRepository } from "../../repositories/CurrentUserRepository";
import { SettingsRepository, SettingsResult } from "../../repositories/SettingsRepository";
import { GetMoveAccessUseCase } from "../GetMoveAccessUseCase";

const allowedRoleId = "MoveRoleId01";
const otherRoleId = "OtherRoleId1";
const userId = "CurrentUser01";
const captureRoots = ["CaptureRoot1", "CaptureRoot2"];

const settingsFound: SettingsResult = {
    kind: "found",
    settings: { allowedMoveRoles: [allowedRoleId] },
};

const fakeSettingsRepository = (result: SettingsResult): SettingsRepository => ({
    get: async () => result,
});

const fakeCurrentUserRepository = (currentUser: CurrentUser): CurrentUserRepository => ({
    get: async () => currentUser,
});

type AuthorityFlags = Pick<CurrentUser, "canEditExpired" | "canReopenCompleted">;

const withAuthorities: AuthorityFlags = { canEditExpired: true, canReopenCompleted: true };

const user = (
    userRoleIds: ReadonlyArray<string>,
    flags: AuthorityFlags = withAuthorities
): CurrentUser => ({
    id: userId,
    userRoleIds,
    captureRoots,
    ...flags,
});

const execute = (result: SettingsResult, currentUser: CurrentUser): Promise<MoveAccess> =>
    new GetMoveAccessUseCase(
        fakeSettingsRepository(result),
        fakeCurrentUserRepository(currentUser)
    ).execute();

describe("GetMoveAccessUseCase", () => {
    describe("denies access", () => {
        it("when the settings are not configured", async () => {
            const access = await execute({ kind: "missing" }, user([allowedRoleId]));

            expect(access).toEqual({ kind: "denied", reason: "no-settings" });
        });

        it("when the settings cannot be read", async () => {
            const access = await execute({ kind: "unreadable" }, user([allowedRoleId]));

            expect(access).toEqual({ kind: "denied", reason: "settings-unreadable" });
        });

        it("when the user has none of the allowed roles", async () => {
            const access = await execute(settingsFound, user([otherRoleId]));

            expect(access).toEqual({ kind: "denied", reason: "role-not-allowed" });
        });
    });

    describe("allows access with any allowed role", () => {
        it("whatever authorities the user lacks, since they only pick the wording of the notices", async () => {
            const flags = { canEditExpired: false, canReopenCompleted: false };
            const access = await execute(settingsFound, user([otherRoleId, allowedRoleId], flags));

            expect(access).toEqual({ kind: "allowed", ...flags, captureRoots });
        });

        it("carrying each authority flag on its own", async () => {
            const onlyExpired = await execute(
                settingsFound,
                user([allowedRoleId], { canEditExpired: true, canReopenCompleted: false })
            );
            const onlyReopen = await execute(
                settingsFound,
                user([allowedRoleId], { canEditExpired: false, canReopenCompleted: true })
            );

            expect([onlyExpired, onlyReopen]).toEqual([
                { kind: "allowed", canEditExpired: true, canReopenCompleted: false, captureRoots },
                { kind: "allowed", canEditExpired: false, canReopenCompleted: true, captureRoots },
            ]);
        });
    });
});
