/** Creator views are URLs; their status values match the existing seller API. */
export const listingViews = [
  { status: 'all', to: '/marketplace/manage', label: 'All', title: 'All listings',
    description: 'Manage every listing you own, including returned or restricted listings that need attention.' },
  { status: 'published', to: '/marketplace/manage/published', label: 'Published', title: 'Published listings',
    description: 'Listings available in the Marketplace. Archiving stops new sales while existing buyers retain access.' },
  { status: 'draft', to: '/marketplace/manage/drafts', label: 'Draft', title: 'Draft listings',
    description: 'Private, unpublished listings. Finish their details and contents, then submit them for review.' },
  { status: 'pending_review', to: '/marketplace/manage/in-review', label: 'In Review', title: 'Listings in review',
    description: 'Submitted listings awaiting moderation. Recall a submission to draft before making changes.' },
  { status: 'archived', to: '/marketplace/manage/archived', label: 'Archived', title: 'Archived listings',
    description: 'Listings withdrawn from new sales. Restore them to draft and resubmit for review; existing buyers keep access.' },
] as const;

export function listingViewForPath(pathname: string) {
  const path = pathname.replace(/\/+$/, '');
  return listingViews.find(view => view.to === path) ?? listingViews[0];
}

export function listingPageFromSearch(params: URLSearchParams): number {
  const raw = params.get('page');
  if (!raw || !/^[1-9]\d*$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : 1;
}

export const editListingPath = (id: string) => `/marketplace/manage/${encodeURIComponent(id)}/edit`;

/** Returned/rejected listings remain discoverable in All; use the saved state. */
export function listingManagementPath(status: unknown): string {
  return listingViews.find(view => view.status === status)?.to ?? listingViews[0].to;
}

export function marketplaceNavigationSelection(pathname: string): string {
  const path = pathname.replace(/\/+$/, '');
  if (path === '/marketplace/seller/register') return path;
  if (path === '/marketplace/seller' || path === '/marketplace/seller/store') return path;
  if (path === '/marketplace/manage/new') return path;
  if (path === '/marketplace/manage' || path.startsWith('/marketplace/manage/')) return '/marketplace/manage';
  if (path === '/marketplace/library' || path.startsWith('/marketplace/library/')) return '/marketplace/library';
  return '/marketplace';
}
