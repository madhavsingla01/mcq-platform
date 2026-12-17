export const analyticsProducers = {
  'attempt-service': {
    key: 'ANALYTICS_ATTEMPT_INGEST_KEY',
    events: [
      'quiz.started.v1', 'quiz.completed.v1', 'quiz.abandoned.v1', 'quiz.question_answered.v1',
      'quiz.attempt.started.v1', 'quiz.attempt.completed.v1', 'quiz.attempt.abandoned.v1',
      'challenge.participated.v1', 'challenge.submitted.v1',
    ],
  },
  'challenge-service': {
    key: 'ANALYTICS_CHALLENGE_INGEST_KEY',
    events: ['challenge.created.v1'],
  },
  'marketplace-service': {
    key: 'ANALYTICS_MARKETPLACE_INGEST_KEY',
    events: [
      'marketplace.listing_viewed.v1', 'marketplace.listing_purchased.v1', 'marketplace.refund_processed.v1',
      'marketplace.purchase.completed.v1', 'marketplace.refund.processed.v1',
    ],
  },
  'social-service': {
    key: 'ANALYTICS_SOCIAL_INGEST_KEY',
    events: ['audience.user_followed.v1', 'creator.followed.v1', 'quiz.social_engagement.v1'],
  },
  'quiz-service': {
    key: 'ANALYTICS_QUIZ_INGEST_KEY',
    events: ['audience.discovery_source_logged.v1', 'search.query.executed.v1',
      'quiz.discovery.impression.v1', 'quiz.discovery.opened.v1',
      'quiz.search.topic-demand.v1', 'quiz.search.result-opened.v1'],
  },
  'auth-service': {
    key: 'ANALYTICS_AUTH_INGEST_KEY',
    events: ['user.registered.v1', 'user.email_verified.v1'],
  },
};

export function readProducerCredentials(source: Record<string, unknown>, jwtSecret: string) {
  const usedKeys = new Set([jwtSecret]);
  return Object.entries(analyticsProducers).flatMap(([producer, { key, events }]) => {
    const credential = source[key];
    if (credential === undefined || credential === '') return [];
    if (typeof credential !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(credential)) {
      throw new Error(`${key} must contain 32–256 URL-safe characters`);
    }
    if (usedKeys.has(credential)) throw new Error(`${key} must use a distinct credential`);
    usedKeys.add(credential);
    return [{ producer, events, credential }];
  });
}
