import { MoveContext } from "../entities/MoveContext";
import { Id } from "../entities/Ref";
import { MoveRepository } from "../repositories/MoveRepository";

export class GetMoveContextUseCase {
    constructor(private readonly moveRepository: MoveRepository) {}

    execute(teiId: Id): Promise<MoveContext> {
        return this.moveRepository.getContext(teiId);
    }
}
