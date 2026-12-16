export const getParentDocument = (): Document => {
    if (window.self === window.parent) {
        throw new Error(
            "OCBA Move TEI: the plugin is not running inside a Capture iframe, there is no parent document."
        );
    }

    return window.parent.document;
};

const routeOf = (url: string): string | undefined => {
    try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
    } catch {
        return undefined;
    }
};

let missingIframeLogged = false;

export const findOwnIframe = (parentDocument: Document): HTMLIFrameElement | undefined => {
    const ownHref = window.location.href;
    const iframes = Array.from(parentDocument.querySelectorAll<HTMLIFrameElement>("iframe"));
    const ownRoute = routeOf(ownHref);
    const iframe =
        iframes.find(candidate => candidate.src === ownHref) ??
        iframes.find(candidate => ownRoute !== undefined && routeOf(candidate.src) === ownRoute);

    if (iframe === undefined && !missingIframeLogged) {
        missingIframeLogged = true;
        console.error(
            `OCBA Move TEI: could not find the plugin iframe in the parent document (expected src: ${ownHref}). Without it the "Move" item cannot be added and the overlay cannot open.`
        );
    }

    return iframe;
};
