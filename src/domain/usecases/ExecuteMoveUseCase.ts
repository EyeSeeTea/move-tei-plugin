import { buildMovePlan } from "../entities/MovePlan";
import { MoveRequest } from "../entities/MoveRequest";
import { MoveResult } from "../entities/MoveResult";
import { MoveRepository } from "../repositories/MoveRepository";

export class ExecuteMoveUseCase {
    constructor(private readonly moveRepository: MoveRepository) {}

    async execute(request: MoveRequest): Promise<MoveResult> {
        const context = await this.moveRepository.getContext(request.teiId);
        const planned = buildMovePlan(context, request);
        if (planned.kind === "invalid") return planned;

        const applied = await this.moveRepository.apply(planned.plan);
        return applied.kind === "applied" ? { kind: "moved" } : applied;
    }
}
