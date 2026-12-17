import { createContext, type MouseEvent, type KeyboardEvent, type RefObject } from 'react';

export interface Section { id: string; title: string; order: number; scope: string }
export interface WorkspaceContext {
  enabled: boolean;
  scope: string;
  collapsed: boolean;
  compact: boolean;
  mobileOpen: boolean;
  toggle: () => void;
  toggleRef: RefObject<HTMLButtonElement>;
  onNavigate: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  sections: readonly Section[];
  hosts: ReadonlyMap<string, HTMLDivElement>;
  register: (section: Section) => () => void;
  setHost: (id: string, element: HTMLDivElement | null) => void;
}

// Keep context identity outside the refreshed component module. Lazy pages can
// otherwise retain its previous Vite URL while the shell loads a new revision.
export const WorkspaceSidebarContext = createContext<WorkspaceContext | null>(null);
