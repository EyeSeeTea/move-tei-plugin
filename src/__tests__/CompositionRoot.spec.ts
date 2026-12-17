import { afterEach, describe, expect, it } from "vitest";
import { getPluginCompositionRoot, missingNamespaceMessage } from "../CompositionRoot";
import { getMockApi } from "../types/d2-api";

const namespaceVariable = "DHIS2_APP_DATASTORE_NAMESPACE";
const buildNamespace = process.env[namespaceVariable];
const builtNamespace = "built-namespace";

const setNamespace = (namespace: string | undefined): void => {
    if (namespace === undefined) delete process.env[namespaceVariable];
    else process.env[namespaceVariable] = namespace;
};

describe("getPluginCompositionRoot", () => {
    afterEach(() => setNamespace(buildNamespace));

    it("reads the settings from the datastore namespace set at build time", async () => {
        setNamespace(builtNamespace);
        const { api, mock } = getMockApi();
        mock.onGet(`/dataStore/${builtNamespace}/settings`).reply(404);

        const access = await getPluginCompositionRoot(api).moveAccess.get.execute();

        expect([access, mock.history.get?.map(request => request.url)]).toEqual([
            { kind: "denied", reason: "no-settings" },
            [`/dataStore/${builtNamespace}/settings`],
        ]);
    });

    it.each([undefined, ""])("refuses to start when the build set no namespace (%j)", namespace => {
        setNamespace(namespace);

        expect(() => getPluginCompositionRoot(getMockApi().api)).toThrow(missingNamespaceMessage);
    });
});
