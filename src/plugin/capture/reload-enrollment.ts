import { Id, OrgUnitId, ProgramId } from "../../domain/entities/Ref";

export type EnrollmentPage = Readonly<{
    programId: ProgramId;
    orgUnitId: OrgUnitId;
    teiId: Id;
    enrollmentId: Id;
}>;

export const enrollmentRoute = (page: EnrollmentPage): string => {
    const query = new URLSearchParams({
        programId: page.programId,
        orgUnitId: page.orgUnitId,
        teiId: page.teiId,
        enrollmentId: page.enrollmentId,
    });
    return `/enrollment?${query.toString()}`;
};

/**
 * A route change alone is not enough after a move: Capture keeps the org units it had in memory
 * until the page reloads (M4, measured on Capture 107.8.1). The plugin's `navigate` prop crosses
 * the iframe asynchronously, so the parent window, same origin, is changed directly.
 */
export const reloadEnrollmentPage = (page: EnrollmentPage): void => {
    const location = window.parent.location;
    location.hash = enrollmentRoute(page);
    location.reload();
};
