export const enrollmentActionsButtonSelector = '[data-test="widget-enrollment-actions-button"]';

// The menu's data-test sits on a wrapper div; the button inside it is what opens and closes.
export const enrollmentActionsToggleSelector =
    '[data-test="widget-enrollment-actions-button"] [data-test="dhis2-uicore-dropdownbutton-toggle"]';

// The prefix is scoped to li because the menu button is also widget-enrollment-actions-*
// and stays in the DOM while the menu is closed.
export const enrollmentActionsItemSelector = 'li[data-test^="widget-enrollment-actions-"]';

export const enrollmentActionsFollowupSelector =
    '[data-test^="widget-enrollment-actions-followup-"]';

export const moveItemDataTest = "widget-enrollment-actions-move";

export const moveItemSelector = `[data-test="${moveItemDataTest}"]`;
