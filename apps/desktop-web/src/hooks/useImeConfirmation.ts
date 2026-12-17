import { useRef, type CompositionEvent, type KeyboardEvent } from 'react';

export function useImeConfirmation() {
  const compositionEndedAt = useRef<number | null>(null);

  function onCompositionEnd(event: CompositionEvent) {
    compositionEndedAt.current = event.nativeEvent.timeStamp;
  }

  function isImeConfirmation(event: KeyboardEvent) {
    // Older Safari can report compositionend before the confirming Enter.
    return event.key === 'Enter'
      && compositionEndedAt.current !== null
      && Math.abs(event.nativeEvent.timeStamp - compositionEndedAt.current) < 50;
  }

  return { onCompositionEnd, isImeConfirmation };
}
