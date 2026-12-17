import type { DraftSummary } from './draft-contracts.js';

export const draftEventTypes = ['draft.created', 'draft.updated', 'import.completed', 'import.failed'] as const;
export type DraftEventType = typeof draftEventTypes[number];
export type CompletedDraftEventType = Exclude<DraftEventType, 'import.failed'>;
interface DraftEventMetadata {
  id: string;
  version: 1;
  occurredAt: Date;
  ownerId: string;
}
export type DraftEvent = DraftEventMetadata & (
  | { type: CompletedDraftEventType; data: Pick<DraftSummary, 'id' | 'kind' | 'questionCount' | 'updatedAt'> }
  | { type: 'import.failed'; data: { code: string } }
);
