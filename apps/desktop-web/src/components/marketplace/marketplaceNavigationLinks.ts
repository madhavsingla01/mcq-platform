import { Store, BookOpen, Package, Plus, BadgeCheck, LayoutDashboard, Settings } from 'lucide-react';

/** Shared route definitions for page controls and the shell's loading/detail fallback. */
export const marketplaceNavigation = [
  { to: '/marketplace', label: 'Browse', icon: Store },
  { to: '/marketplace/library', label: 'My Library', icon: BookOpen },
  { to: '/marketplace/seller', label: 'Seller Center', icon: LayoutDashboard },
  { to: '/marketplace/seller/store', label: 'Store Settings', icon: Settings },
  { to: '/marketplace/manage', label: 'My Listings', icon: Package },
  { to: '/marketplace/manage/new', label: 'List Product', icon: Plus },
  { to: '/marketplace/seller/register', label: 'Become a Seller', icon: BadgeCheck },
] as const;
