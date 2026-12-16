import { MoveSettings } from "../entities/MoveSettings";

export type SettingsResult =
    | Readonly<{ kind: "found"; settings: MoveSettings }>
    | Readonly<{ kind: "missing" }>
    | Readonly<{ kind: "unreadable" }>;

export interface SettingsRepository {
    get(): Promise<SettingsResult>;
}
