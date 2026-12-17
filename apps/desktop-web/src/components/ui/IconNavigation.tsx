import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import './IconNavigation.css';

export interface IconNavigationItem {
  id: string;
  label: string;
  icon: ReactNode;
  to?: string;
  href?: `#${string}`;
  end?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}
interface Props {
  label: string;
  items: readonly IconNavigationItem[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  className?: string;
}
/** Links retain native navigation; selection controls remain ordinary toggle buttons. */
export default function IconNavigation({ label, items, selectedId, onSelect, className = '' }: Props) {
  const content = items.map(item => {
    const contents = <><span className="qf-icon-nav-icon" aria-hidden="true">{item.icon}</span>
      <span className="qf-icon-nav-label">{item.label}</span></>;
    if (item.href !== undefined && !item.disabled) return <a key={item.id} href={item.href} title={item.label}
      aria-label={item.label} aria-current={selectedId === item.id ? 'location' : undefined}
      className={`qf-icon-nav-item ${selectedId === item.id ? 'is-active' : ''}`.trim()} onClick={item.onSelect}>{contents}</a>;
    if (item.to !== undefined && !item.disabled && selectedId !== undefined) {
      return <Link key={item.id} to={item.to} title={item.label} aria-label={item.label}
        aria-current={selectedId === item.id ? 'page' : undefined}
        className={`qf-icon-nav-item ${selectedId === item.id ? 'is-active' : ''}`.trim()} onClick={item.onSelect}>{contents}</Link>;
    }
    return item.to !== undefined && !item.disabled
      ? <NavLink key={item.id} to={item.to} end={item.end ?? true} title={item.label}
          aria-label={item.label} className={({ isActive }) => `qf-icon-nav-item ${isActive ? 'is-active' : ''}`.trim()} onClick={item.onSelect}>{contents}</NavLink>
      : <button key={item.id} type="button" className={`qf-icon-nav-item ${selectedId === item.id ? 'is-active' : ''}`.trim()} title={item.label}
          aria-label={item.label} aria-pressed={selectedId === undefined ? undefined : selectedId === item.id}
          disabled={item.disabled} onClick={() => { onSelect?.(item.id); item.onSelect?.(); }}>{contents}</button>;
  });
  const props = { className: `qf-icon-nav ${className}`.trim(), 'aria-label': label };
  return items.some(item => item.to !== undefined || item.href !== undefined)
    ? <nav {...props}>{content}</nav> : <div {...props} role="group">{content}</div>;
}
