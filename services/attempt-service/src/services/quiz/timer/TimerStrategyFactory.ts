import type { BaseTimerStrategy } from './BaseTimerStrategy.js';
import { NoTimerStrategy } from './NoTimerStrategy.js';
import { StrictTimerStrategy } from './StrictTimerStrategy.js';
import { SoftTimerStrategy } from './SoftTimerStrategy.js';

/**
 * TimerStrategyFactory (SOLID: Single Responsibility & Open/Closed Principle)
 * Resolves the appropriate timer strategy for any given quiz attempt.
 */
class TimerStrategyFactoryImpl {
  private readonly noTimer = new NoTimerStrategy();
  private readonly strategies = new Map<string, BaseTimerStrategy>([
    ['none', this.noTimer],
    ['strict', new StrictTimerStrategy()],
    ['soft', new SoftTimerStrategy()],
  ]);

  /**
   * Register a new timer strategy.
   * @param {string} mode
   * @param {BaseTimerStrategy} strategy
   */
  register(mode: string, strategy: BaseTimerStrategy) {
    this.strategies.set(mode.toLowerCase(), strategy);
  }

  /**
   * Resolve timer strategy by timerMode string.
   * @param {string} mode
   * @returns {BaseTimerStrategy}
   */
  getStrategy(mode?: string | null): BaseTimerStrategy {
    const key = (mode || 'none').toLowerCase();
    return this.strategies.get(key) ?? this.strategies.get('none') ?? this.noTimer;
  }
}

export const TimerStrategyFactory = new TimerStrategyFactoryImpl();
export default TimerStrategyFactory;
