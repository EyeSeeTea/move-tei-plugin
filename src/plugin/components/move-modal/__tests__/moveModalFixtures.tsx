import { CustomDataProvider } from "@dhis2/app-runtime";
import React from "react";
import { CompositionRoot, getTestCompositionRoot } from "../../../../CompositionRoot";
import { MoveContext } from "../../../../domain/entities/MoveContext";
import { OrgUnit, ProgramAccess } from "../../../../domain/entities/Tracker";
import { MoveRepository } from "../../../../domain/repositories/MoveRepository";
import { ExecuteMoveUseCase } from "../../../../domain/usecases/ExecuteMoveUseCase";
import { GetMoveContextUseCase } from "../../../../domain/usecases/GetMoveContextUseCase";
import { PreviewMoveUseCase } from "../../../../domain/usecases/PreviewMoveUseCase";
import { RestoreMoveUseCase } from "../../../../domain/usecases/RestoreMoveUseCase";
import { AppContext } from "../../../contexts/app-context";
import { AllowedAccess } from "../MoveModal";

export const teiId = "TrackedEnt01";
export const sv = "ProgramSV001";
export const mh = "ProgramMH001";
export const svEnrollment = "EnrollSV001";

export const captureRoot: OrgUnit = {
    id: "OrgUnitRoot",
    name: "Sierra Leone",
    path: "/OrgUnitRoot",
};
const child = (id: string, name: string): OrgUnit => ({
    id,
    name,
    path: `${captureRoot.path}/${id}`,
});
export const ngelehun = child("OrgUnitOrig", "Ngelehun CHC");
export const njandama = child("OrgUnitDest", "Njandama MCHP");
export const baoma = child("OrgUnitOthr", "Baoma Station CHP");
export const mhUnit = child("OrgUnitMhOr", "Ngelehun MH unit");
export const mhDestination = child("OrgUnitMhDs", "Njandama MH unit");
/** Assigned to the current program, but outside the user's capture scope. */
export const outsideScope: OrgUnit = {
    id: "OrgUnitFar1",
    name: "Far away clinic",
    path: "/OtherRoot01/OrgUnitFar1",
};

const orgUnits: ReadonlyArray<OrgUnit> = [
    captureRoot,
    ngelehun,
    njandama,
    baoma,
    mhUnit,
    mhDestination,
    outsideScope,
];

export const access = (overrides: Partial<AllowedAccess> = {}): AllowedAccess => ({
    kind: "allowed",
    canEditExpired: true,
    canReopenCompleted: true,
    captureRoots: [captureRoot.id],
    ...overrides,
});

const fullAccess: ProgramAccess = { dataRead: true, dataWrite: true };

export const moveContext = (overrides: Partial<MoveContext> = {}): MoveContext => ({
    trackedEntity: { id: teiId, orgUnit: ngelehun.id, writable: true },
    enrollments: [
        {
            id: svEnrollment,
            program: sv,
            orgUnit: ngelehun.id,
            events: [
                {
                    id: "EventSV0001",
                    orgUnit: ngelehun.id,
                    stageName: "First consultation",
                    occurredAt: "2026-11-02T00:00:00.000",
                },
            ],
            allEventsRead: true,
        },
        {
            id: "EnrollMH001",
            program: mh,
            orgUnit: mhUnit.id,
            events: [
                {
                    id: "EventMH0001",
                    orgUnit: mhUnit.id,
                    stageName: "Admission",
                    occurredAt: "2026-11-03T00:00:00.000",
                },
                {
                    id: "EventMH0002",
                    orgUnit: mhUnit.id,
                    stageName: "Follow-up",
                    occurredAt: undefined,
                },
            ],
            allEventsRead: true,
        },
    ],
    programs: [
        {
            id: sv,
            name: "Sexual Violence",
            orgUnits: [ngelehun.id, njandama.id, outsideScope.id],
            access: fullAccess,
        },
        {
            id: mh,
            name: "Mental Health",
            orgUnits: [mhUnit.id, mhDestination.id],
            access: fullAccess,
        },
    ],
    orgUnits: [ngelehun, njandama, outsideScope, mhUnit, mhDestination],
    pendingMove: undefined,
    ...overrides,
});

export const readOnly: ProgramAccess = { dataRead: true, dataWrite: false };
export const noAccess: ProgramAccess = { dataRead: false, dataWrite: false };

export const withAccess = (
    program: string,
    access: ProgramAccess
): Pick<MoveContext, "programs"> => ({
    programs: moveContext().programs.map(candidate =>
        candidate.id === program ? { ...candidate, access } : candidate
    ),
});

export const withoutMetadata = (program: string): Pick<MoveContext, "programs"> => ({
    programs: moveContext().programs.filter(candidate => candidate.id !== program),
});

/** The read of the program's events did not add up. */
export const partlyRead = (program: string): Pick<MoveContext, "enrollments"> => ({
    enrollments: moveContext().enrollments.map(enrollment =>
        enrollment.program === program ? { ...enrollment, allEventsRead: false } : enrollment
    ),
});

export const registrationReadOnly: Pick<MoveContext, "trackedEntity"> = {
    trackedEntity: { id: teiId, orgUnit: ngelehun.id, writable: false },
};

export const interruptedMove: Pick<MoveContext, "pendingMove"> = {
    pendingMove: { idle: true, unfinishedWork: true },
};

export const singleProgramContext = (overrides: Partial<MoveContext> = {}): MoveContext => {
    const context = moveContext();
    return moveContext({
        enrollments: context.enrollments.filter(enrollment => enrollment.program === sv),
        ...overrides,
    });
};

export const compositionRootWith = (repository: MoveRepository): CompositionRoot => ({
    ...getTestCompositionRoot(),
    move: {
        getContext: new GetMoveContextUseCase(repository),
        preview: new PreviewMoveUseCase(repository),
        execute: new ExecuteMoveUseCase(repository),
        restore: new RestoreMoveUseCase(repository),
    },
});

type OrgUnitQuery = Readonly<{ id?: string; params?: Readonly<Record<string, unknown>> }>;

const childrenOf = (parent: OrgUnit): ReadonlyArray<OrgUnit> =>
    orgUnits.filter(orgUnit => orgUnit.path === `${parent.path}/${orgUnit.id}`);

/** Answers the three queries OrganisationUnitTree sends: the roots, a node's child count and its children. */
type OrgUnitAnswer = { [field: string]: string | number | Array<Record<string, string>> };

const organisationUnits = async (_type: string, query: OrgUnitQuery): Promise<OrgUnitAnswer> => {
    const orgUnit = orgUnits.find(candidate => candidate.id === query.id);
    if (!orgUnit) throw new Error(`no org unit ${query.id} in the test tree`);
    const fields = String(query.params?.["fields"]);
    const children = childrenOf(orgUnit);

    if (fields.includes("children[")) {
        return {
            children: children.map(({ id, name, path }) => ({ id, path, displayName: name })),
        };
    }
    if (fields.includes("children::size")) return { path: orgUnit.path, children: children.length };
    return { id: orgUnit.id, path: orgUnit.path, displayName: orgUnit.name };
};

export function TestProviders({
    compositionRoot,
    children,
}: Readonly<{ compositionRoot: CompositionRoot; children: React.ReactNode }>): React.ReactElement {
    return (
        <CustomDataProvider data={{ organisationUnits }}>
            <AppContext.Provider value={{ compositionRoot }}>{children}</AppContext.Provider>
        </CustomDataProvider>
    );
}
