import { NonEmptyArray } from "../../utils/ts-utils";
import { MovePlan } from "./MovePlan";
import { MoveProblem } from "./MoveProblem";

export type MovePreview =
    | Readonly<{ kind: "ready"; plan: MovePlan }>
    | Readonly<{ kind: "invalid"; problems: NonEmptyArray<MoveProblem> }>;
