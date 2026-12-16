import { CurrentUser } from "../../domain/entities/CurrentUser";
import { CurrentUserRepository } from "../../domain/repositories/CurrentUserRepository";
import { D2Api } from "../../types/d2-api";

const editExpiredAuthorities = ["F_EDIT_EXPIRED", "ALL"];
const reopenCompletedAuthorities = ["F_UNCOMPLETE_EVENT", "ALL"];

const currentUserFields = {
    id: true,
    userRoles: { id: true },
    authorities: true,
    organisationUnits: { id: true },
} as const;

export class CurrentUserD2Repository implements CurrentUserRepository {
    constructor(private readonly api: D2Api) {}

    async get(): Promise<CurrentUser> {
        const d2User = await this.api.currentUser.get({ fields: currentUserFields }).getData();

        const hasAnyOf = (authorities: ReadonlyArray<string>): boolean =>
            d2User.authorities.some(authority => authorities.includes(authority));

        return {
            id: d2User.id,
            userRoleIds: d2User.userRoles.map(userRole => userRole.id),
            canEditExpired: hasAnyOf(editExpiredAuthorities),
            canReopenCompleted: hasAnyOf(reopenCompletedAuthorities),
            captureRoots: d2User.organisationUnits.map(orgUnit => orgUnit.id),
        };
    }
}
