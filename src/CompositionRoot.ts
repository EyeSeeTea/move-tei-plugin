import { CurrentUserTestRepository } from "./data/repositories/CurrentUserTestRepository";
import { MoveD2Repository } from "./data/repositories/MoveD2Repository";
import { MoveTestRepository } from "./data/repositories/MoveTestRepository";
import { CurrentUserD2Repository } from "./data/repositories/CurrentUserD2Repository";
import { SettingsD2Repository } from "./data/repositories/SettingsD2Repository";
import { SettingsTestRepository } from "./data/repositories/SettingsTestRepository";
import { CurrentUserRepository } from "./domain/repositories/CurrentUserRepository";
import { MoveRepository } from "./domain/repositories/MoveRepository";
import { SettingsRepository } from "./domain/repositories/SettingsRepository";
import { ExecuteMoveUseCase } from "./domain/usecases/ExecuteMoveUseCase";
import { GetMoveAccessUseCase } from "./domain/usecases/GetMoveAccessUseCase";
import { GetMoveContextUseCase } from "./domain/usecases/GetMoveContextUseCase";
import { PreviewMoveUseCase } from "./domain/usecases/PreviewMoveUseCase";
import { RestoreMoveUseCase } from "./domain/usecases/RestoreMoveUseCase";
import { D2Api } from "./types/d2-api";

export type CompositionRoot = ReturnType<typeof getCompositionRoot>;

type Repositories = Readonly<{
    settingsRepository: SettingsRepository;
    currentUserRepository: CurrentUserRepository;
    moveRepository: MoveRepository;
}>;

function getCompositionRoot(repositories: Repositories) {
    const { settingsRepository, currentUserRepository, moveRepository } = repositories;

    return {
        moveAccess: {
            get: new GetMoveAccessUseCase(settingsRepository, currentUserRepository),
        },
        move: {
            getContext: new GetMoveContextUseCase(moveRepository),
            preview: new PreviewMoveUseCase(moveRepository),
            execute: new ExecuteMoveUseCase(moveRepository),
            restore: new RestoreMoveUseCase(moveRepository),
        },
    };
}

export const missingNamespaceMessage =
    "OCBA Move TEI: DHIS2_APP_DATASTORE_NAMESPACE is not set. Build the plugin with the repository's .env";

/**
 * The datastore namespace comes from .env at build time. A build without it has nowhere to read the
 * settings or keep a move's record, so it stops here instead of failing later with a misleading message.
 */
const dataStoreNamespace = (): string => {
    const namespace = process.env.DHIS2_APP_DATASTORE_NAMESPACE;
    if (!namespace) throw new Error(missingNamespaceMessage);
    return namespace;
};

export function getPluginCompositionRoot(api: D2Api) {
    const namespace = dataStoreNamespace();
    return getCompositionRoot({
        settingsRepository: new SettingsD2Repository(api, namespace),
        currentUserRepository: new CurrentUserD2Repository(api),
        moveRepository: new MoveD2Repository(api, { namespace }),
    });
}

export function getTestCompositionRoot() {
    return getCompositionRoot({
        settingsRepository: new SettingsTestRepository(),
        currentUserRepository: new CurrentUserTestRepository(),
        moveRepository: new MoveTestRepository(),
    });
}
