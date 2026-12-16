import { useEffect, useState } from "react";
import { MoveAccess } from "../../domain/entities/MoveAccess";
import { useAppContext } from "../contexts/app-context";

export type MoveAccessState = Readonly<{ kind: "loading" }> | MoveAccess;

export const useMoveAccess = (): MoveAccessState => {
    const { compositionRoot } = useAppContext();
    const getMoveAccess = compositionRoot.moveAccess.get;
    const [state, setState] = useState<MoveAccessState>({ kind: "loading" });

    useEffect(() => {
        let isMounted = true;

        getMoveAccess
            .execute()
            .then(access => {
                if (isMounted) setState(access);
            })
            .catch((error: unknown) => {
                console.error(
                    "OCBA Move TEI: the move settings or the current user could not be read",
                    error
                );
                if (isMounted) setState({ kind: "denied", reason: "settings-unreadable" });
            });

        return () => {
            isMounted = false;
        };
    }, [getMoveAccess]);

    return state;
};
