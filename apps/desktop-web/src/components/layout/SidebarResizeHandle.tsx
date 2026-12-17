import { useRef, type PointerEvent } from 'react';

interface Props {
  label: string;
  controls: string;
  width: number;
  min: number;
  max: number;
  defaultWidth: number;
  onResize: (width: number, persist?: boolean) => void;
}

/** Direct manipulation has no width transition; keyboard users get the same bounds. */
export default function SidebarResizeHandle({ label, controls, width, min, max, defaultWidth, onResize }: Props) {
  const drag = useRef<{ id: number; x: number; width: number; latest: number } | null>(null);
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)));
  const finish = (event: PointerEvent<HTMLDivElement>, cancel = false) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    onResize(cancel ? current.width : current.latest);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <div className="sidebar-resize-handle" role="separator" tabIndex={0}
    aria-label={label} aria-controls={controls} aria-orientation="vertical"
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={width} aria-valuetext={`${width} pixels`}
    title="Drag to resize. Arrow keys adjust width; Home/End set limits. Double-click to reset."
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: event.clientX, width, latest: width };
    }}
    onPointerMove={event => {
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
      current.latest = clamp(current.width + (event.clientX - current.x) * direction);
      onResize(current.latest, false);
    }}
    onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)}
    onLostPointerCapture={event => finish(event)}
    onDoubleClick={() => onResize(defaultWidth)}
    onKeyDown={event => {
      const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
      const step = event.shiftKey ? 32 : 8;
      let next: number;
      if (event.key === 'ArrowLeft') next = width - step * direction;
      else if (event.key === 'ArrowRight') next = width + step * direction;
      else if (event.key === 'Home') next = min;
      else if (event.key === 'End') next = max;
      else return;
      event.preventDefault();
      onResize(clamp(next));
    }} />;
}
