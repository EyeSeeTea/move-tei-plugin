import { CurrentUser } from "../../domain/entities/CurrentUser";
import { CurrentUserRepository } from "../../domain/repositories/CurrentUserRepository";
import { testCaptureRoot } from "./MoveTestRepository";
import { testMoveRoleId } from "./SettingsTestRepository";

export class CurrentUserTestRepository implements CurrentUserRepository {
    async get(): Promise<CurrentUser> {
        return {
            id: "TestUser0001",
            userRoleIds: [testMoveRoleId],
            canEditExpired: true,
            canReopenCompleted: true,
            captureRoots: [testCaptureRoot],
        };
    }
}
