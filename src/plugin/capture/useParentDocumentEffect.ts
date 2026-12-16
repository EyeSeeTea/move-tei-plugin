import { DependencyList, EffectCallback, useEffect } from "react";
import { once } from "./once";

/** Capture drops the plugin iframe without unmounting React, so the cleanup also runs on pagehide. */
export const useParentDocumentEffect = (effect: EffectCallback, deps: DependencyList): void => {
    useEffect(() => {
        const cleanup = effect();
        if (typeof cleanup !== "function") return;

        const release = once(() => {
            window.removeEventListener("pagehide", onPageHide);
            cleanup();
        });

        const onPageHide = (event: PageTransitionEvent): void => {
            if (!event.persisted) release();
        };

        window.addEventListener("pagehide", onPageHide);

        return release;
    }, deps);
};
