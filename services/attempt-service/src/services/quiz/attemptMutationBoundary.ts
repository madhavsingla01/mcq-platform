import Attempt from '../../models/Attempt.model.js';
import { AppError } from '../../middleware/error.middleware.js';

export { withAttemptStartBoundary as withAttemptMutationBoundary } from './attemptStartBoundary.js';

/** Fence the authorized Attempt before mutation; a transactional retry must reload its state. */
export async function fenceAttemptForMutation(id: string): Promise<void> {
  const changed = await Attempt.updateOne({ _id: id }, { $inc: { mutationFence: 1 } }, { timestamps: false });
  if (changed.matchedCount !== 1) throw new AppError('Attempt not found', 404);
}
