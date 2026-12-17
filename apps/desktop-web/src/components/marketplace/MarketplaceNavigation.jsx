import IconNavigation from '../ui/IconNavigation';
import { WorkspaceSidebarSection } from '../layout/WorkspaceSidebar';
import { marketplaceNavigation } from './marketplaceNavigationLinks';
import { useLocation } from 'react-router-dom';
import { marketplaceNavigationSelection } from './marketplaceManageRoutes';

export default function MarketplaceNavigation() {
  const { pathname } = useLocation();
  return <WorkspaceSidebarSection title="Marketplace" order={10}><IconNavigation label="Marketplace" selectedId={marketplaceNavigationSelection(pathname)} items={marketplaceNavigation.map(({ to, label, icon: Icon }) =>
    ({ id: to, to, label, icon: <Icon /> }))} /></WorkspaceSidebarSection>;
}
