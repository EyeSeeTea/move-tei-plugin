import { once } from "./once";

export const hostAttribute = "data-ocba-move-host";

export const overlayAttribute = "data-ocba-move-overlay";

export const styleElementId = "ocba-move-tei-styles";

// 10000 sits above the highest @dhis2/ui layer (layers.alert = 9999), the one Capture alerts
// use; Capture's menus and modals are below it.
const overlayZIndex = 10000;

// The container is collapsed instead of hidden with display: none because the overlay iframe is
// its child, and display: none would stop the browser painting the overlay too.
const hostRule = `[${hostAttribute}] {
    height: 0 !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
}`;

const overlayRule = `[${overlayAttribute}] {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    z-index: ${overlayZIndex} !important;
    border: 0 !important;
}`;

const stylesheet = `${hostRule}\n${overlayRule}\n`;

// The count lives on the shared element, not in module state, because each plugin iframe has its
// own JS realm while all of them share the one stylesheet in Capture's document.
const consumersAttribute = "data-consumers";

const consumersOf = (style: HTMLElement): number =>
    Number(style.getAttribute(consumersAttribute) ?? 0);

const setConsumers = (style: HTMLElement, consumers: number): void => {
    style.setAttribute(consumersAttribute, String(consumers));
};

const appendStyleElement = (parentDocument: Document): HTMLElement => {
    const style = parentDocument.createElement("style");
    style.id = styleElementId;
    style.textContent = stylesheet;
    parentDocument.head.appendChild(style);
    return style;
};

export const acquireInjectedStyles = (parentDocument: Document): (() => void) => {
    const style =
        parentDocument.getElementById(styleElementId) ?? appendStyleElement(parentDocument);
    setConsumers(style, consumersOf(style) + 1);

    return once(() => {
        const remaining = consumersOf(style) - 1;
        if (remaining > 0) {
            setConsumers(style, remaining);
            return;
        }

        style.remove();
    });
};
