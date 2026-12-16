import { MoveAccess } from "../entities/MoveAccess";
import { CurrentUser } from "../entities/CurrentUser";
import { MoveSettings } from "../entities/MoveSettings";
import { CurrentUserRepository } from "../repositories/CurrentUserRepository";
import { SettingsRepository } from "../repositories/SettingsRepository";

export class GetMoveAccessUseCase {
    constructor(
        private readonly settingsRepository: SettingsRepository,
        private readonly currentUserRepository: CurrentUserRepository
    ) {}

    async execute(): Promise<MoveAccess> {
        const result = await this.settingsRepository.get();

        switch (result.kind) {
            case "missing":
                return { kind: "denied", reason: "no-settings" };
            case "unreadable":
                return { kind: "denied", reason: "settings-unreadable" };
            case "found": {
                const currentUser = await this.currentUserRepository.get();
                return accessFor(result.settings, currentUser);
            }
        }
    }
}

const accessFor = (settings: MoveSettings, currentUser: CurrentUser): MoveAccess => {
    const hasAllowedRole = currentUser.userRoleIds.some(roleId =>
        settings.allowedMoveRoles.includes(roleId)
    );

    return hasAllowedRole
        ? {
              kind: "allowed",
              canEditExpired: currentUser.canEditExpired,
              canReopenCompleted: currentUser.canReopenCompleted,
              captureRoots: currentUser.captureRoots,
          }
        : { kind: "denied", reason: "role-not-allowed" };
};
