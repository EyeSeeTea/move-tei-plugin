import { MoveProblem } from "../entities/MoveProblem";
import { Id } from "../entities/Ref";
import { MoveRepository } from "../repositories/MoveRepository";

export class RestoreMoveUseCase {
    constructor(private readonly moveRepository: MoveRepository) {}

    execute(teiId: Id): Promise<ReadonlyArray<MoveProblem>> {
        return this.moveRepository.restore(teiId);
    }
}
