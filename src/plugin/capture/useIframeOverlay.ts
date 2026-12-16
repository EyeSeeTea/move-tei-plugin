import { useParentDocumentEffect } from "./useParentDocumentEffect";
import { acquireInjectedStyles, overlayAttribute } from "./injected-styles";
import { findOwnIframe, getParentDocument } from "./parent-document";

export const useIframeOverlay = (active: boolean): void => {
    useParentDocumentEffect(() => {
        if (!active) return;

        const parentDocument = getParentDocument();
        const iframe = findOwnIframe(parentDocument);
        if (!iframe) return;

        const releaseStyles = acquireInjectedStyles(parentDocument);
        iframe.setAttribute(overlayAttribute, "");

        // The iframe covers the whole viewport, so its own body must not paint a background or
        // it would hide Capture instead of letting the page show through under the modal.
        document.body.style.backgroundColor = "transparent";

        return () => {
            iframe.removeAttribute(overlayAttribute);
            document.body.style.backgroundColor = "";
            releaseStyles();
        };
    }, [active]);
};
