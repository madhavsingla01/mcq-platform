export * from './ProcessedEvent.model.js';
export * from './AnalyticsEvent.model.js';
export * from './DailyQuizMetric.model.js';
export * from './DailyCreatorMetric.model.js';
export * from './DailyMarketplaceMetric.model.js';
export * from './DailyAudienceMetric.model.js';
export * from './DailyChallengeMetric.model.js';

import { AnalyticsEvent } from './AnalyticsEvent.model.js';
import { ProcessedEvent } from './ProcessedEvent.model.js';
import { DailyQuizMetric } from './DailyQuizMetric.model.js';
import { DailyCreatorMetric } from './DailyCreatorMetric.model.js';
import { DailyMarketplaceMetric } from './DailyMarketplaceMetric.model.js';
import { DailyAudienceMetric } from './DailyAudienceMetric.model.js';
import { DailyChallengeMetric } from './DailyChallengeMetric.model.js';

export async function initializeAnalyticsModels(): Promise<void> {
  await Promise.all([
    AnalyticsEvent.init(), ProcessedEvent.init(), DailyQuizMetric.init(),
    DailyCreatorMetric.init(), DailyMarketplaceMetric.init(), DailyAudienceMetric.init(),
    DailyChallengeMetric.init(),
  ]);
}
