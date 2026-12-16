import { useEffect, useRef } from "react";
import { once } from "./once";
import { getParentDocument } from "./parent-document";
import { useParentDocumentEffect } from "./useParentDocumentEffect";
import {
    enrollmentActionsFollowupSelector,
    enrollmentActionsItemSelector,
    moveItemDataTest,
    moveItemSelector,
    enrollmentActionsToggleSelector,
} from "./selectors";

const moveItemIcon = "↔";

type EnrollmentActionsItemOptions = Readonly<{
    enabled: boolean;
    label: string;
    onSelect: () => void;
}>;

const buildMoveItem = (
    parentDocument: Document,
    template: Element,
    label: string,
    onSelect: () => void
): HTMLLIElement => {
    const item = parentDocument.createElement("li");
    item.className = template.className;
    item.setAttribute("data-test", moveItemDataTest);
    item.setAttribute("role", "presentation");

    const templateLink = template.querySelector("a");
    const link = parentDocument.createElement("a");
    link.className = templateLink === null ? "" : templateLink.className;
    link.setAttribute("role", "menuitem");

    const icon = parentDocument.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = moveItemIcon;

    const text = parentDocument.createElement("span");
    text.textContent = label;

    link.append(icon, parentDocument.createTextNode(" "), text);
    item.appendChild(link);

    item.addEventListener("click", () => {
        onSelect();
        parentDocument.querySelector<HTMLElement>(enrollmentActionsToggleSelector)?.click();
    });

    return item;
};

export const useEnrollmentActionsItem = ({
    enabled,
    label,
    onSelect,
}: EnrollmentActionsItemOptions): void => {
    const onSelectRef = useRef(onSelect);

    useEffect(() => {
        onSelectRef.current = onSelect;
    }, [onSelect]);

    useParentDocumentEffect(() => {
        if (!enabled) return;

        const parentDocument = getParentDocument();

        const reportMissingAnchor = once((missingSelector: string) =>
            console.error(
                `OCBA Move TEI: could not find "${missingSelector}" in the open enrollment actions menu. Without it the "Move" item cannot be added.`
            )
        );

        const syncMoveItem = (): void => {
            const isMenuOpen = parentDocument.querySelector(enrollmentActionsItemSelector) !== null;
            if (!isMenuOpen) return;
            if (parentDocument.querySelector(moveItemSelector) !== null) return;

            const template = parentDocument.querySelector(enrollmentActionsFollowupSelector);
            if (template === null) return reportMissingAnchor(enrollmentActionsFollowupSelector);

            const list = template.closest("ul");
            if (list === null)
                return reportMissingAnchor(`ul ancestor of ${enrollmentActionsFollowupSelector}`);

            list.appendChild(
                buildMoveItem(parentDocument, template, label, () => onSelectRef.current())
            );
        };

        syncMoveItem();

        const observer = new MutationObserver(syncMoveItem);
        observer.observe(parentDocument.body, { childList: true, subtree: true });

        return () => {
            observer.disconnect();
            parentDocument.querySelector(moveItemSelector)?.remove();
        };
    }, [enabled, label]);
};
