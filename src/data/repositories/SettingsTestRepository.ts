import { SettingsRepository, SettingsResult } from "../../domain/repositories/SettingsRepository";

export const testMoveRoleId = "TestMoveRole";

export class SettingsTestRepository implements SettingsRepository {
    async get(): Promise<SettingsResult> {
        return { kind: "found", settings: { allowedMoveRoles: [testMoveRoleId] } };
    }
}
