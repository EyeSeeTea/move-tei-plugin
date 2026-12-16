import { isNonEmpty } from "../../utils/ts-utils";
import { buildMovePlan } from "../entities/MovePlan";
import { MovePreview } from "../entities/MovePreview";
import { MoveRequest } from "../entities/MoveRequest";
import { MoveRepository } from "../repositories/MoveRepository";

export class PreviewMoveUseCase {
    constructor(private readonly moveRepository: MoveRepository) {}

    async execute(request: MoveRequest): Promise<MovePreview> {
        const context = await this.moveRepository.getContext(request.teiId);
        const planned = buildMovePlan(context, request);
        if (planned.kind === "invalid") return planned;

        const problems = await this.moveRepository.validate(planned.plan);
        return isNonEmpty(problems)
            ? { kind: "invalid", problems }
            : { kind: "ready", plan: planned.plan };
    }
}
