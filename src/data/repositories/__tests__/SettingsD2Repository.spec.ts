import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsResult } from "../../../domain/repositories/SettingsRepository";
import { getMockApi } from "../../../types/d2-api";
import { SettingsD2Repository } from "../SettingsD2Repository";

const namespaceVariable = "DHIS2_APP_DATASTORE_NAMESPACE";
const buildNamespace = process.env[namespaceVariable];

const fakeNamespace = "ocba-move-tei";
const settingsUrl = `/dataStore/${fakeNamespace}/settings`;
const allowedRoleId = "MoveRoleId01";

const setDataStoreNamespace = (namespace: string | undefined): void => {
    if (namespace === undefined) delete process.env[namespaceVariable];
    else process.env[namespaceVariable] = namespace;
};

const getSettings = (status: number, body?: unknown): Promise<SettingsResult> => {
    const { api, mock } = getMockApi();
    mock.onGet(settingsUrl).reply(status, body);

    return new SettingsD2Repository(api).get();
};

describe("SettingsD2Repository", () => {
    beforeEach(() => {
        setDataStoreNamespace(fakeNamespace);
    });

    afterEach(() => {
        setDataStoreNamespace(buildNamespace);
        vi.restoreAllMocks();
    });

    it("reads allowedMoveRoles from the settings key of the app namespace", async () => {
        const result = await getSettings(200, { allowedMoveRoles: [allowedRoleId] });

        expect(result).toEqual({ kind: "found", settings: { allowedMoveRoles: [allowedRoleId] } });
    });

    it("reports missing when the key is not there", async () => {
        const result = await getSettings(404);

        expect(result).toEqual({ kind: "missing" });
    });

    it("reports unreadable when the read fails for any other reason", async () => {
        // d2-api reports the failed request through console.error before rejecting.
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const result = await getSettings(403);

        expect(result).toEqual({ kind: "unreadable" });
    });

    it("reports unreadable when allowedMoveRoles is not an array", async () => {
        const result = await getSettings(200, { allowedMoveRoles: allowedRoleId });

        expect(result).toEqual({ kind: "unreadable" });
    });

    it("reports unreadable when allowedMoveRoles holds something other than strings", async () => {
        const result = await getSettings(200, { allowedMoveRoles: [{ id: allowedRoleId }] });

        expect(result).toEqual({ kind: "unreadable" });
    });

    it("reports unreadable when the app was built without a dataStore namespace", async () => {
        setDataStoreNamespace(undefined);

        const result = await getSettings(200, { allowedMoveRoles: [allowedRoleId] });

        expect(result).toEqual({ kind: "unreadable" });
    });
});
