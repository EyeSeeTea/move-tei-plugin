import { NonEmptyArray } from "../../utils/ts-utils";
import { MoveProblem } from "./MoveProblem";

export type MoveResult =
    | Readonly<{ kind: "moved" }>
    | Readonly<{ kind: "invalid"; problems: NonEmptyArray<MoveProblem> }>
    | Readonly<{ kind: "rejected"; problems: NonEmptyArray<MoveProblem> }>
    | Readonly<{ kind: "interrupted"; problems: NonEmptyArray<MoveProblem> }>;

export type ApplyResult =
    | Readonly<{ kind: "applied" }>
    | Readonly<{ kind: "rejected"; problems: NonEmptyArray<MoveProblem> }>
    | Readonly<{ kind: "interrupted"; problems: NonEmptyArray<MoveProblem> }>;
