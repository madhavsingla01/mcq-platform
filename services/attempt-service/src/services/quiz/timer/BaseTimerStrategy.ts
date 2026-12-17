export interface TimedAttempt {
  deadlineAt?: Date | string | number | null;
}

export interface SubmissionTiming {
  attempt: TimedAttempt;
  currentTime?: Date;
}

export interface ValidatedSubmissionTiming {
  isLate: boolean;
  isOvertime?: boolean;
  flags: { code: string; message: string }[];
}

export abstract class BaseTimerStrategy {
  abstract isExpired(attempt: TimedAttempt, currentTime?: Date): boolean;
  abstract getRemainingSeconds(attempt: TimedAttempt, currentTime?: Date): number;
  abstract validateSubmission(timing: SubmissionTiming): ValidatedSubmissionTiming;
}
