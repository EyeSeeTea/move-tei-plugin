import { useConfig } from "@dhis2/app-runtime";
import i18n from "./i18n";
import React from "react";
import { getPluginCompositionRoot } from "../CompositionRoot";
import "../locales";
import { createD2Api } from "../types/d2-api";
import { useEnrollmentActionsItem } from "./capture/useEnrollmentActionsItem";
import { useHideOwnContainer } from "./capture/useHideOwnContainer";
import { useIframeOverlay } from "./capture/useIframeOverlay";
import { MoveModal } from "./components/move-modal/MoveModal";
import { AppContext, AppContextState } from "./contexts/app-context";
import { useMoveAccess } from "./hooks/useMoveAccess";
import { useMoveSuccessAlert } from "./hooks/useMoveSuccessAlert";
import { EnrollmentPluginProps } from "./Plugin.types";

export const moveItemLabel = (): string => i18n.t("Move");
export const pluginMarkerDataTest = "ocba-move-tei-plugin";
export const pluginMarkerText = "OCBA Move TEI plugin loaded";

const markerStyle: React.CSSProperties = { position: "fixed", top: 0, left: "-10000px" };

export default function Plugin(props: EnrollmentPluginProps): React.ReactElement {
    const { baseUrl } = useConfig();
    // The plugin runs same-origin inside Capture, so the session cookie authenticates the requests.
    const appContext = React.useMemo<AppContextState>(
        () => ({ compositionRoot: getPluginCompositionRoot(createD2Api(baseUrl)) }),
        [baseUrl]
    );

    return (
        <AppContext.Provider value={appContext}>
            <MovePlugin {...props} />
        </AppContext.Provider>
    );
}

function MovePlugin(props: EnrollmentPluginProps): React.ReactElement {
    const [isMoveModalOpen, setMoveModalOpen] = React.useState(false);
    const closeMoveModal = () => setMoveModalOpen(false);

    const access = useMoveAccess();

    useHideOwnContainer();
    useMoveSuccessAlert();
    useEnrollmentActionsItem({
        enabled: access.kind === "allowed",
        label: moveItemLabel(),
        onSelect: () => setMoveModalOpen(true),
    });
    useIframeOverlay(isMoveModalOpen);

    return (
        <React.Fragment>
            <span data-test={pluginMarkerDataTest} style={markerStyle}>
                {pluginMarkerText}
            </span>

            {isMoveModalOpen && access.kind === "allowed" && (
                <MoveModal
                    teiId={props.teiId}
                    programId={props.programId}
                    enrollmentId={props.enrollmentId}
                    access={access}
                    onClose={closeMoveModal}
                />
            )}
        </React.Fragment>
    );
}
