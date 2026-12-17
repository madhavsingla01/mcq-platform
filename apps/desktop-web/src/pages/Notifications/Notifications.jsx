import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import { rankSearchResults } from '../../components/search/rankSearchResults';
import { usePageSearch } from '../../components/search/PageSearchContext';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Heart, MessageCircle, UserPlus, Check } from 'lucide-react';
import api from '../../api/axios';
import { Button, Spinner, EmptyState } from '../../components/ui';
import FilterSelect from '../../components/ui/FilterSelect';
import './Notifications.css';

const iconFor = (verb) => {
  if (verb === 'commented') return MessageCircle;
  if (verb === 'quiz_liked' || verb === 'comment_liked') return Heart;
  if (verb === 'followed') return UserPlus;
  return Bell;
};

const copyFor = (notification) => {
  if (notification.verb === 'marketplace_seller') {
    return { SUBMITTED: 'Seller application submitted', UNDER_REVIEW: 'Seller application under review',
      ACTION_REQUIRED: 'Your seller application needs more information', APPROVED: 'Seller application approved — check account activation',
      REJECTED: 'Seller application decision available', WITHDRAWN: 'Seller application withdrawn', APPEALED: 'Seller application appeal recorded',
      ACTIVE: 'Seller account reactivated', RESTRICTED: 'Seller account restricted', SUSPENDED: 'Seller account suspended', CLOSED: 'Seller account closed',
    }[notification.metadata?.action] || 'Seller registration updated';
  }
  if (notification.verb === 'marketplace_commerce') {
    const meta = notification.metadata || {};
    const decision = { payment_verified: meta.role === 'seller' ? 'Sale payment verified' : 'Purchase payment verified',
      refund_verified: 'Full refund verified', disputed: 'Payment disputed', dispute_won: 'Payment dispute resolved',
      chargeback: 'Payment reversed' }[meta.decision] || 'Order updated';
    return `${decision}${typeof meta.title === 'string' ? ': ' + meta.title : ''}`;
  }
  if (notification.verb === 'marketplace_moderation') {
    const meta = notification.metadata || {};
    const restrictionCopy = { suspended: 'Listing sales suspended', taken_down: 'Listing taken down', reinstated: 'Listing reinstated',
      report_resolved: 'Marketplace case updated', appeal_accepted: 'Marketplace appeal accepted', appeal_rejected: 'Marketplace appeal rejected' };
    const decision = restrictionCopy[meta.decision] || (meta.decision === 'verification_required' ? 'Verification requested' : meta.subjectType === 'organization'
      ? meta.decision === 'approved' ? 'Organization verified' : 'Organization verification rejected'
      : meta.decision === 'approved' ? 'Listing approved' : 'Listing rejected');
    return `${decision}${typeof meta.title === 'string' ? ': ' + meta.title : ''}`;
  }
  const actor = notification.actor?.username ? `@${notification.actor.username}` : 'Someone';
  const quizTitle = notification.quiz?.title ? ` "${notification.quiz.title}"` : '';
  if (notification.verb === 'commented') return `${actor} commented on your quiz${quizTitle}`;
  if (notification.verb === 'quiz_liked') return `${actor} liked your quiz${quizTitle}`;
  if (notification.verb === 'comment_liked') return `${actor} liked your comment`;
  if (notification.verb === 'followed') return `${actor} started following you`;
  return `${actor} interacted with your content`;
};

const targetFor = (notification) => {
  if (notification.verb === 'marketplace_seller') return '/marketplace/seller/register';
  if (notification.verb === 'marketplace_commerce') {
    const meta = notification.metadata || {};
    return meta.role === 'seller' && typeof meta.listingId === 'string' && /^[a-f\d]{24}$/i.test(meta.listingId)
      ? `/marketplace/manage/${encodeURIComponent(meta.listingId)}/edit` : '/marketplace/library';
  }
  if (notification.verb === 'marketplace_moderation') {
    const meta = notification.metadata || {};
    return meta.subjectType === 'listing' && typeof meta.subjectId === 'string' && /^[a-f\d]{24}$/i.test(meta.subjectId)
      ? `/marketplace/manage/${encodeURIComponent(meta.subjectId)}/edit` : '/marketplace/manage#seller-identity-title';
  }
  if (notification.quiz?._id) {
    return `/quiz/${notification.quiz._id}${notification.comment?._id ? `#comment-${notification.comment._id}` : ''}`;
  }
  if (notification.actor?.username) {
    return `/@${notification.actor.username}`;
  }
  return '#';
};

const timeAgo = (value) => {
  const minutes = Math.max(Math.floor((Date.now() - new Date(value).getTime()) / 60000), 0);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
};

export default function Notifications() {
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const { query: searchQuery } = usePageSearch();

  const fetchNotifications = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/social/notifications');
      setNotifications(data.data.notifications || []);
      setUnread(data.data.unread || 0);
    } catch {
      setError('Notifications could not load. Try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const markAllRead = async () => {
    try {
      await api.patch('/social/notifications/read-all');
      setNotifications((current) =>
        current.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() }))
      );
      setUnread(0);
    } catch {}
  };

  const markSingleRead = async (id, e) => {
    e?.preventDefault();
    e?.stopPropagation();
    try {
      await api.patch(`/social/notifications/${id}/read`);
      setNotifications((current) =>
        current.map((item) => (item._id === id ? { ...item, readAt: new Date().toISOString() } : item))
      );
      setUnread((prev) => Math.max(prev - 1, 0));
    } catch {}
  };

  const matchingFilter = notifications.filter(notification => {
    if (filter === 'marketplace') return ['marketplace_moderation', 'marketplace_commerce', 'marketplace_seller'].includes(notification.verb);
    if (filter === 'unread') return !notification.readAt;
    if (filter === 'read') return Boolean(notification.readAt);
    if (filter === 'likes') return ['quiz_liked', 'comment_liked'].includes(notification.verb);
    return filter === 'all' || notification.verb === filter;
  });
  const filteredNotifications = rankSearchResults(matchingFilter, searchQuery, notification => [
    notification.quiz?.title, notification.actor?.username, copyFor(notification), notification.comment?.body, notification.metadata?.notes,
  ]);

  return (
    <div className="notifications-shell">
        <div className="notifications-header app-page-tools">
          <WorkspaceSidebarSection title="Filter" order={10}><FilterSelect label="Notifications" value={filter} onChange={setFilter} options={[
            { value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' },
            { value: 'read', label: 'Read' }, { value: 'commented', label: 'Comments' },
            { value: 'likes', label: 'Likes' }, { value: 'followed', label: 'Followers' },
            { value: 'marketplace', label: 'Marketplace' },
          ]} /></WorkspaceSidebarSection>
          {unread > 0 && <span className="unread-count-pill">{unread} new</span>}
          <div className="notifications-header-actions">
            <Button variant="secondary" onClick={markAllRead} disabled={!unread}>
              <CheckCheck size={16} />
              <span>Mark all read</span>
            </Button>
          </div>
        </div>

        {error ? <div className="notifications-state" role="alert"><p>{error}</p><Button onClick={fetchNotifications}>Retry notifications</Button></div> : loading ? (
          <div className="notifications-state">
            <Spinner size={32} />
            <span>Loading notifications...</span>
          </div>
        ) : notifications.length === 0 ? (
          <EmptyState
            icon={<Bell size={24} />}
            title="No notifications yet"
            action={{
              label: "Explore Quizzes",
              to: "/explore"
            }}
          />
        ) : filteredNotifications.length === 0 ? (
          <div className="notifications-state">No notifications match {searchQuery ? 'your search and filter.' : 'this filter.'}</div>
        ) : (
          <div className="notifications-list">
            {filteredNotifications.map((notification) => {
              const Icon = iconFor(notification.verb);
              const isUnread = !notification.readAt;

              return (
                <div
                  key={notification._id}
                  className={`notification-row ${isUnread ? 'unread' : ''}`}
                >
                  <Link
                    to={targetFor(notification)}
                    className="notification-link"
                    onClick={() => {
                      if (isUnread) markSingleRead(notification._id);
                    }}
                  >
                    <span className={`notification-icon-wrap ${notification.verb}`}>
                      <Icon size={18} />
                    </span>
                    <span className="notification-copy">
                      <strong>{copyFor(notification)}</strong>
                      {notification.verb === 'marketplace_moderation' && typeof notification.metadata?.notes === 'string' && <span>{notification.metadata.notes}</span>}
                      <small>
                        {notification.verb === 'marketplace_seller' ? 'Seller registration · Open for current status and private feedback'
                          : notification.verb === 'marketplace_commerce' ? 'Marketplace sandbox order · Check current order and license for access'
                          : notification.verb === 'marketplace_moderation' ? 'Marketplace review' : notification.quiz?.title || notification.comment?.body || 'Community activity'} • {timeAgo(notification.createdAt)}
                      </small>
                    </span>
                  </Link>

                  {isUnread && (
                    <button
                      type="button"
                      className="btn-mark-single-read"
                      onClick={(e) => markSingleRead(notification._id, e)}
                      title="Mark as read"
                    >
                      <Check size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
  );
}
