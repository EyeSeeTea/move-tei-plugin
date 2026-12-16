import { useParentDocumentEffect } from "./useParentDocumentEffect";
import { acquireInjectedStyles, hostAttribute } from "./injected-styles";
import { findOwnIframe, getParentDocument } from "./parent-document";

export const useHideOwnContainer = (): void => {
    useParentDocumentEffect(() => {
        const parentDocument = getParentDocument();
        const host = findOwnIframe(parentDocument)?.parentElement;
        if (!host) return;

        const releaseStyles = acquireInjectedStyles(parentDocument);
        host.setAttribute(hostAttribute, "");

        return () => {
            host.removeAttribute(hostAttribute);
            releaseStyles();
        };
    }, []);
};
