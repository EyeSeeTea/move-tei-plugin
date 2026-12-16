import { useAlert } from "@dhis2/app-runtime";
import { useEffect } from "react";

export const moveSuccessStorageKey = "ocba-move-tei:move-success";

const successAlertMessage = ({ message }: Readonly<{ message: string }>): string => message;
const successAlertOptions = { success: true } as const;

/** Reading or writing sessionStorage throws when the browser blocks site data or the quota is full. */
const withSessionStorage = <T>(use: (storage: Storage) => T, fallback: T): T => {
    try {
        return use(window.sessionStorage);
    } catch (error) {
        console.error("OCBA Move TEI: sessionStorage is not available", error);
        return fallback;
    }
};

/** The page reload that follows a move wipes every alert, so the message waits in sessionStorage. */
export const saveMoveSuccess = (message: string): void =>
    withSessionStorage(storage => storage.setItem(moveSuccessStorageKey, message), undefined);

/** For a reload that failed: the message would show up later, on a page it does not belong to. */
export const discardMoveSuccess = (): void =>
    withSessionStorage(storage => storage.removeItem(moveSuccessStorageKey), undefined);

const takeMoveSuccess = (): string | undefined =>
    withSessionStorage(storage => {
        const message = storage.getItem(moveSuccessStorageKey);
        storage.removeItem(moveSuccessStorageKey);
        return message ?? undefined;
    }, undefined);

export const useMoveSuccessAlert = (): void => {
    const { show } = useAlert(successAlertMessage, successAlertOptions);

    // Only on mount. The hash change that comes before the reload makes Capture send new props to
    // the plugin that saved the message, and that re-render must not take it: its alert would die
    // with the reload (measured on Capture 107.8.1).
    useEffect(() => {
        const message = takeMoveSuccess();
        if (message !== undefined) show({ message });
    }, []);
};
