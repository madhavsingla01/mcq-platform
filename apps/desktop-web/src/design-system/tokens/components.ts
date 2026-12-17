/**
 * QuizFocus Component Tokens (Tier 3)
 * Standardized component mappings linking semantic colors, spacing,
 * and radii to Button, Card, Input, Modal, Select, Badge, and Toast components.
 */

import { radii, spacing, zIndex } from './foundation';

export interface ComponentTokens {
  switch: { thumb: string; track: string };
  button: {
    heightSm: string;
    heightMd: string;
    heightLg: string;
    radius: string;
    paddingSm: string;
    paddingMd: string;
    paddingLg: string;
    activeScale: number;
  };
  card: {
    radius: string;
    paddingDesktop: string;
    paddingMobile: string;
    activeScale: number;
  };
  input: {
    height: string;
    radius: string;
    fontSize: string;
  };
  modal: {
    radius: string;
    backdrop: string;
    zIndexBackdrop: number;
    zIndexModal: number;
  };
  dropdown: {
    radius: string;
    zIndex: number;
  };
  badge: {
    radius: string;
    fontSize: string;
    padding: string;
  };
  toast: {
    radius: string;
    zIndex: number;
    duration: number;
  };
}

export const componentTokens: ComponentTokens = {
  switch: { thumb: '#FFFFFF', track: '#6B7280' },
  button: {
    heightSm: '32px',
    heightMd: spacing.buttonHeight,
    heightLg: spacing.buttonHeightPrimary,
    radius: radii.control,
    paddingSm: '0 12px',
    paddingMd: '0 16px',
    paddingLg: '0 20px',
    activeScale: 0.97,
  },
  card: {
    radius: radii.container,
    paddingDesktop: spacing.cardPaddingDesktop,
    paddingMobile: spacing.cardPaddingMobile,
    activeScale: 0.97,
  },
  input: {
    height: spacing.inputHeight,
    radius: radii.control,
    fontSize: '16px', // iOS Safari zoom prevention
  },
  modal: {
    radius: radii.xl,
    backdrop: 'rgba(0, 0, 0, 0.72)',
    zIndexBackdrop: zIndex.modalBackdrop,
    zIndexModal: zIndex.modal,
  },
  dropdown: {
    radius: radii.md,
    zIndex: zIndex.dropdown,
  },
  badge: {
    radius: radii.sm,
    fontSize: '11.5px',
    padding: '3px 8px',
  },
  toast: {
    radius: radii.container,
    zIndex: zIndex.toast,
    duration: 3500,
  },
};
