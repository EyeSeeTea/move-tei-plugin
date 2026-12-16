import React, { useContext } from "react";
import type { CompositionRoot } from "../../CompositionRoot";

export type AppContextState = Readonly<{
    compositionRoot: CompositionRoot;
}>;

export const AppContext = React.createContext<AppContextState | null>(null);

export function useAppContext(): AppContextState {
    const context = useContext(AppContext);
    if (!context) throw new Error("App context uninitialized");
    return context;
}
