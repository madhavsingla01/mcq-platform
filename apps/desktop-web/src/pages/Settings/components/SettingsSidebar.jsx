import IconNavigation from '../../../components/ui/IconNavigation';
import { rankSearchResults } from '../../../components/search/rankSearchResults';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  User,
  Shield,
  Bell,
  Trophy,
  Sliders,
  Palette,
  History,
  HelpCircle,
  MessageSquare,
} from 'lucide-react';

export const SETTINGS_CATEGORIES = [
  {
    id: 'account',
    title: 'Account & Profile',
    shortTitle: 'Account',
    icon: User,
    description: 'Personal info, username, avatar & security credentials',
    searchTerms: ['avatar', 'profile photo', 'name', 'username', 'email', 'password'],
  },
  {
    id: 'privacy',
    title: 'Privacy & Security',
    shortTitle: 'Privacy',
    icon: Shield,
    description: 'Public/private profile, sessions & security controls',
    searchTerms: ['visibility', 'private', 'public', 'login', 'sessions', 'blocked accounts', 'unblock'],
  },
  {
    id: 'notifications',
    title: 'Notifications',
    shortTitle: 'Notifications',
    icon: Bell,
    description: 'Challenge invites, followers, comments & email digests',
    searchTerms: ['alerts', 'email', 'push', 'updates'],
  },
  {
    id: 'messaging', title: 'Messaging', shortTitle: 'Messaging', icon: MessageSquare,
    description: 'Message composer, read receipts and typing privacy',
    searchTerms: ['chat', 'messages', 'read receipts', 'typing', 'enter'],
  },
  {
    id: 'challenges',
    title: 'Competition & Challenges',
    shortTitle: 'Challenges',
    icon: Trophy,
    description: 'Challenge invitations, quiz defaults & ranking visibility',
    searchTerms: ['competition', 'leaderboard', 'quiz defaults', 'ranking'],
  },
  {
    id: 'feed',
    title: 'Feed & Content',
    shortTitle: 'Feed',
    icon: Sliders,
    description: 'Explore preferences, difficulty filters & content controls',
    searchTerms: ['explore', 'recommendations', 'difficulty', 'filters'],
  },
  {
    id: 'appearance',
    title: 'Appearance & Accessibility',
    shortTitle: 'Appearance',
    icon: Palette,
    description: 'Dark theme, OLED black, density & motion preferences',
    searchTerms: ['theme', 'dark mode', 'font', 'contrast', 'reduced motion'],
  },
  {
    id: 'activity',
    title: 'Your Activity & Data',
    shortTitle: 'Your Activity',
    icon: History,
    description: 'Quiz history, data export & account deactivation',
    searchTerms: ['history', 'download', 'export', 'delete account'],
  },
  {
    id: 'help',
    title: 'Help & About',
    shortTitle: 'Help',
    icon: HelpCircle,
    description: 'FAQ, problem reporting, terms & platform version',
    searchTerms: ['support', 'contact', 'report a problem', 'legal'],
  },
];

export function searchSettingsCategories(query) {
  return rankSearchResults(SETTINGS_CATEGORIES, query, category => [
    category.title, category.shortTitle, category.searchTerms || [], category.description,
  ]);
}

export function SettingsSidebar({
  activeCategory,
  user,
  searchQuery = '',
}) {
  const avatarLetter = (user?.name?.[0] || user?.username?.[0] || 'U').toUpperCase();

  const filteredCategories = useMemo(() => {
    return searchSettingsCategories(searchQuery);
  }, [searchQuery]);

  return <aside className="settings-stacked-sidebar-card settings-icon-sidebar">
    {user?.username && <Link to={`/@${user.username}`} className="settings-icon-profile"
      title={user.name || user.username} aria-label="View public profile">
      {user.avatar ? <img src={user.avatar} alt="" /> : <span>{avatarLetter}</span>}
    </Link>}
    {filteredCategories.length === 0 ? <p role="status">No matching settings</p> :
      <IconNavigation label="Settings categories" selectedId={activeCategory}
        items={filteredCategories.map(cat => ({ id: cat.id, label: cat.title, to: `/settings/${cat.id}`, icon: <cat.icon /> }))} />}
  </aside>;
}

export default SettingsSidebar;
