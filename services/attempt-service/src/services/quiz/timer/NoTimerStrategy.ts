import { BaseTimerStrategy } from './BaseTimerStrategy.js';

export class NoTimerStrategy extends BaseTimerStrategy {
  override isExpired() {
    return false;
  }

  override getRemainingSeconds() {
    return Infinity;
  }

  override validateSubmission() {
    return { isLate: false, flags: [] };
  }
}
