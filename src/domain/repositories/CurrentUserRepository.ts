import { CurrentUser } from "../entities/CurrentUser";

export interface CurrentUserRepository {
    get(): Promise<CurrentUser>;
}
