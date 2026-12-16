import { Codec, array, string } from "purify-ts";
import { SettingsRepository, SettingsResult } from "../../domain/repositories/SettingsRepository";
import { D2Api } from "../../types/d2-api";

const settingsKey = "settings";

const moveSettingsCodec = Codec.interface({
    allowedMoveRoles: array(string),
});

export class SettingsD2Repository implements SettingsRepository {
    constructor(private readonly api: D2Api) {}

    async get(): Promise<SettingsResult> {
        const namespace = process.env.DHIS2_APP_DATASTORE_NAMESPACE;
        if (namespace === undefined || namespace === "") return { kind: "unreadable" };

        try {
            const value = await this.api.dataStore(namespace).get<unknown>(settingsKey).getData();
            if (value === undefined) return { kind: "missing" };

            return moveSettingsCodec.decode(value).caseOf<SettingsResult>({
                Left: error => {
                    console.error(
                        `OCBA Move TEI: the settings key has an unexpected shape. ${error}`
                    );
                    return { kind: "unreadable" };
                },
                Right: settings => ({ kind: "found", settings }),
            });
        } catch (error) {
            console.error("OCBA Move TEI: the settings key could not be read", error);
            return { kind: "unreadable" };
        }
    }
}
