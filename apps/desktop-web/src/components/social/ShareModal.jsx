import { useState, useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Send,
  Check,
  Copy,
  Users,
  Link2,
} from 'lucide-react';
import api from '../../api/axios';
import { toast } from 'sonner';
import { useAuthStore } from '../../store/authStore';
import { Spinner } from '../ui';
import './ShareModal.css';

export default function ShareModal(props) {
  const auth = useAuthStore();
  if (!props.isOpen) return null;
  const { quiz, comment, profile, listing, forward } = props;
  const subject = listing ? ['listing', listing.listingId] : profile ? ['profile', profile.url]
    : forward ? ['forward', forward.messageId ?? forward.title, forward.preview]
      : comment ? ['comment', comment._id] : ['quiz', typeof quiz === 'string' ? quiz : quiz?._id ?? quiz?.id, quiz?.isChallenge];
  const scope = JSON.stringify([auth.isAuthenticated, auth.user?._id ?? auth.user?.id, ...subject]);
  return <ShareDialog key={scope} {...props} auth={auth} />;
}

function readContacts(value) {
  if (!Array.isArray(value)) throw new Error('Invalid connections response');
  const contacts = new Map();
  for (const contact of value) {
    if (!contact || typeof contact !== 'object' || typeof contact._id !== 'string' || !/^[a-f\d]{24}$/i.test(contact._id) ||
        (contact.name != null && typeof contact.name !== 'string') ||
        (contact.username != null && typeof contact.username !== 'string') ||
        (contact.avatar != null && typeof contact.avatar !== 'string') || !(contact.name || contact.username)) {
      throw new Error('Invalid connection');
    }
    contacts.set(contact._id, { _id: contact._id, name: contact.name || '', username: contact.username || '', avatar: contact.avatar || '' });
  }
  return [...contacts.values()];
}

function ShareDialog({ isOpen, onClose, quiz, comment = null, profile = null, listing = null, forward = null, auth }) {
  const { isAuthenticated, user } = auth;
  const actorId = user?._id ?? user?.id;
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [contactsError, setContactsError] = useState('');
  const [contactsOwner, setContactsOwner] = useState(null);
  const [reloadContacts, setReloadContacts] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [selectedContacts, setSelectedContacts] = useState([]);
  const [customMessage, setCustomMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const dialogRef = useRef(null);
  const linkRef = useRef(null);
  const titleId = useId();
  const pressedOutside = useRef(false);
  const sendIds = useRef(new Map());
  const active = useRef(true);
  const sendController = useRef(null);
  const copyTimer = useRef(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      sendController.current?.abort();
      clearTimeout(copyTimer.current);
    };
  }, []);

  const isComment = Boolean(comment);
  const quizId = typeof quiz === 'string'
    ? quiz
    : (quiz?._id || quiz?.id || comment?.quiz?._id || comment?.quiz?.id || (typeof comment?.quiz === 'string' ? comment.quiz : null));
  const quizTitle = quiz?.title || 'Shared quiz';
  const commentAuthor = comment?.author?.name || comment?.author?.username || 'user';
  const effectiveTitle = forward?.title || listing?.title || profile?.title || (isComment ? `Comment by @${commentAuthor}` : quizTitle);

  const challengeUrl = listing ? (/^[a-f\d]{24}$/i.test(listing.listingId || '') && typeof window !== 'undefined'
    ? `${window.location.origin}/marketplace/${listing.listingId}` : '') : profile?.url || (quizId && typeof window !== 'undefined'
    ? (isComment
        ? `${window.location.origin}/quiz/${quizId}#comment-${comment._id}`
        : `${window.location.origin}/${quiz?.isChallenge ? 'challenges' : 'quiz'}/${quizId}${quiz?.isChallenge ? '/take' : ''}`)
    : '');

  const shareText = listing ? `Check out "${listing.title}" on QuizFocus Marketplace` : profile ? `${profile.title} on QuizFocus` : isComment
    ? `Check out @${commentAuthor}'s comment on QuizFocus: "${comment.body?.slice(0, 100)}..."`
    : `Check out this quiz: "${quizTitle}" on QuizFocus!`;

  // Native modal supplies focus containment, background inertness and focus return.
  useEffect(() => {
    if (!isOpen) return;
    sendIds.current.clear();
    const element = dialogRef.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, [isOpen]);

  const outside = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };

  // Account-specific contacts; failed requests never invent recipients.
  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setContacts([]); setSelectedContacts([]);
    setContactsOwner(actorId || null); setContactsError('');
    if (!isAuthenticated || !actorId) { setLoading(false); return; }
    setLoading(true);
    api.get('/social/share-contacts', { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const validated = readContacts(data?.data?.contacts);
      setContacts(validated);
    }).catch(() => {
      if (!controller.signal.aborted) setContactsError('Could not load connections.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [isOpen, isAuthenticated, actorId, reloadContacts]);

  if (!isOpen) return null;

  const handleCopyLink = async () => {
    if (!challengeUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(challengeUrl);
      } else {
        linkRef.current?.focus();
        linkRef.current?.select();
        if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
      }
      if (!active.current) return;
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => { if (active.current) setCopied(false); }, 2000);

      // Record share stat
      if (isAuthenticated && quizId) {
        api.post(`/social/quizzes/${quizId}/share`, { channel: 'copy_link' }).catch(() => {});
      }
    } catch {
      if (!active.current) return;
      linkRef.current?.focus();
      linkRef.current?.select();
      toast.error('Could not copy automatically. Select the link and copy it.');
    }
  };

  const handleToggleContact = (contact) => {
    if (isSending) return;
    setSelectedContacts((prev) => {
      const exists = prev.some((c) => c._id === contact._id);
      if (exists) {
        return prev.filter((c) => c._id !== contact._id);
      } else {
        return [...prev, contact];
      }
    });
  };

  const handleSendToSelected = async () => {
    if (selectedContacts.length === 0 || sendController.current || !isAuthenticated || contactsOwner !== actorId) return;
    const targets = [...selectedContacts];
    const msg = customMessage.trim();

    const controller = new AbortController();
    sendController.current = controller;
    setIsSending(true);

    try {
      const results = await Promise.allSettled(targets.map(async contact => {
        if (forward) return forward.send(contact._id, controller.signal);
        const key = JSON.stringify([actorId, contact._id, challengeUrl, msg || shareText]);
        if (!sendIds.current.has(key)) sendIds.current.set(key, crypto.randomUUID());
        return api.post('/messages/start', {
          recipientId: contact._id, initialMessage: msg || shareText, clientMessageId: sendIds.current.get(key),
          ...(profile || listing ? { link: challengeUrl } : { quizId, ...(isComment ? { commentId: comment._id } : {}) }),
        }, { signal: controller.signal });
      }));
      if (!active.current || controller.signal.aborted) return;
      const failed = targets.filter((_, index) => results[index].status === 'rejected');
      const sent = targets.length - failed.length;
      setSelectedContacts(failed);
      if (sent) toast.success(sent === 1 ? 'Shared with 1 connection' : 'Shared with ' + sent + ' connections');
      if (failed.length) toast.error('Could not send to ' + failed.length + ' connection(s). Check their messaging permissions and retry.');
      else { setCustomMessage(''); onClose(); }

    } finally {
      if (sendController.current === controller) sendController.current = null;
      if (active.current && !controller.signal.aborted) setIsSending(false);
    }
  };

  const ownContacts = contactsOwner === actorId ? contacts : [];
  const filteredContacts = ownContacts.filter(contact => {
    const query = searchQuery.toLowerCase().trim();
    return !query || [contact.name, contact.username].some(value => value?.toLowerCase().includes(query));
  });
  const modalContent = (
      <dialog
        ref={dialogRef}
        className="share-modal-dialog"
        aria-labelledby={titleId}
        aria-busy={isSending}
        aria-describedby={isSending ? titleId + '-sending' : undefined}
        closedby={isSending ? 'none' : 'any'}
        onCancel={event => { if (isSending) event.preventDefault(); }}
        onClose={event => { if (active.current && !event.currentTarget.open) onClose(); }}
        onPointerDown={event => { pressedOutside.current = outside(event); }}
        onPointerUp={event => {
          if (!('closedBy' in HTMLDialogElement.prototype) && !isSending && pressedOutside.current && outside(event)) onClose();
          pressedOutside.current = false;
        }}
      >
        {/* ── Modal Header (Screenshot: Orange Send icon box + Title + Close X) ── */}
        <div className="share-dialog-header">
          <div className="share-dialog-header-left">
            <div className="share-header-icon-box">
              <Send size={18} strokeWidth={2.4} />
            </div>
            <div className="share-header-meta">
              <h3 id={titleId} className="share-dialog-title">
                {forward ? 'Share message' : listing ? 'Share listing' : profile ? 'Share profile' : isComment ? 'Share Comment' : 'Share Quiz'}
              </h3>
              <p className="share-dialog-subtitle" title={effectiveTitle}>
                {effectiveTitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="share-dialog-close-btn"
            onClick={onClose}
            disabled={isSending}
            aria-label="Close dialog"
          >
            <X size={18} />
          </button>
        </div>

        {/* ── SHARE LINK Section (Screenshot: Label + Input + Copy link button + Social row) ── */}
        {!forward && <div className="share-link-block">
          <span className="share-link-label">SHARE LINK</span>

          <div className="share-link-input-row">
            <div className="share-link-box">
              <Link2 size={16} className="share-link-box-icon" />
              <input
                ref={linkRef}
                type="text"
                aria-label="Share link"
                readOnly
                value={challengeUrl}
                className="share-link-native-input"
                onClick={(e) => e.target.select()}
                spellCheck="false"
              />
            </div>

            <button
              type="button"
              className={`share-pill-copy-btn ${copied ? 'copied' : ''}`}
              onClick={handleCopyLink}
              disabled={!challengeUrl}
            >
              {copied ? (
                <>
                  <Check size={14} strokeWidth={2.8} />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy size={14} />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>

          {/* Social Platforms Row (Screenshot: WhatsApp, @ X, Telegram, LinkedIn, Reddit) */}
          <div className="share-social-row">
            <a
              href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText} ${challengeUrl}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="social-pill-link"
            >
              <span className="social-pill-dot" />
              <span>WhatsApp</span>
            </a>

            <a
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(challengeUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="social-pill-link"
            >
              <span className="social-pill-symbol">@</span>
              <span>X</span>
            </a>

            <a
              href={`https://t.me/share/url?url=${encodeURIComponent(challengeUrl)}&text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="social-pill-link"
            >
              <Send size={11} className="social-pill-icon" />
              <span>Telegram</span>
            </a>

            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(challengeUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="social-pill-link"
            >
              <span className="social-pill-dot linkedin" />
              <span>LinkedIn</span>
            </a>

            <a
              href={`https://www.reddit.com/submit?url=${encodeURIComponent(challengeUrl)}&title=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="social-pill-link"
            >
              <span className="social-pill-dot reddit" />
              <span>Reddit</span>
            </a>
          </div>
        </div>}

        {/* ── Two-Column Layout (Screenshot: Connections on left, Message preview on right) ── */}
        <div className="share-panels-grid">
          {/* ── LEFT COLUMN: Connections ── */}
          <div className="share-connections-col">
            <div className="col-header-row">
              <h4 className="col-title">Connections</h4>
              <span className="col-count-text">
                {selectedContacts.length} selected
              </span>
            </div>

            {/* Pill Search Input */}
            <div className="connections-search-capsule consistent-search-field">
              <input
                ref={element => element?.setAttribute('autofocus', '')}
                type="text"
                placeholder="Search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="connections-search-input consistent-search-input"
                aria-label="Search connections"
              />
            </div>

            {/* Vertical Connections List */}
            <div className="connections-list-scroll custom-scrollbar">
              {loading && <div role="status"><Spinner size="sm" /> Loading connections…</div>}
              {contactsError && <p role="alert">{contactsError} <button type="button" onClick={() => setReloadContacts(n => n + 1)}>Retry</button></p>}
              {!loading && !contactsError && filteredContacts.length === 0 && <p>{!isAuthenticated ? 'Sign in to share with connections.' : searchQuery ? 'No matching connections.' : forward ? 'Your connections will appear here.' : 'Your connections will appear here. You can still copy the link.'}</p>}
              {filteredContacts.map((contact) => {
                const isSelected = selectedContacts.some((c) => c._id === contact._id);
                const initial = (contact.name?.[0] || contact.username?.[0] || 'U').toUpperCase();

                return (
                  <div
                    key={contact._id}
                    role="checkbox"
                    aria-checked={isSelected}
                    tabIndex={0}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleToggleContact(contact); } }}
                    className={`connection-row-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleToggleContact(contact)}
                  >
                    <div className="connection-row-avatar">
                      {contact.avatar ? (
                        <img src={contact.avatar} alt={contact.username} className="connection-row-img" />
                      ) : (
                        <span>{initial}</span>
                      )}
                    </div>

                    <div className="connection-row-info">
                      <h5 className="connection-display-name">{contact.name || contact.username}</h5>
                      <p className="connection-handle-name">@{contact.username}</p>
                    </div>

                    <div className={`connection-row-check ${isSelected ? 'checked' : ''}`}>
                      {isSelected ? (
                        <Check size={12} strokeWidth={3} />
                      ) : (
                        <span className="connection-plus-symbol">+</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── RIGHT COLUMN: Message preview ── */}
          <div className="share-preview-col">
            <div className="col-header-row">
              <h4 className="col-title">Message preview</h4>
            </div>

            {/* Quiz Preview Box with Textarea */}
            <div className="quiz-preview-card">
              <div className="preview-quiz-top">
                <div className="preview-quiz-texts">
                  <h5 className="preview-quiz-name">{effectiveTitle}</h5>
                </div>
              </div>

              {forward ? <p className="share-forward-preview">{forward.preview}</p> : <><textarea
                className="preview-quiz-textarea"
                placeholder={listing || profile ? 'Add a message…' : 'Try this quiz and challenge me...'}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                rows={3}
                maxLength={2000}
                aria-label="Optional message"
                disabled={isSending}
              />

              <span className="preview-hint-note">{listing ? 'Sharing a listing link does not grant access to its content.' : 'Your message is optional.'}</span></>}
            </div>

            {/* Bottom Recipient Action Card (Dark Warm Box) */}
            <div className="recipient-action-box">
              <div className="action-box-info-row">
                <div className="action-box-users-icon">
                  <Users size={18} />
                </div>
                <div className="action-box-texts">
                  <h5 className="action-count-title">
                    {selectedContacts.length} {selectedContacts.length === 1 ? 'recipient' : 'recipients'}
                  </h5>
                  <p className="action-status-desc" id={titleId + '-sending'} role={isSending ? 'status' : undefined}>
                    {isSending ? 'Sharing in progress. Please wait…' : selectedContacts.length === 0
                      ? 'Select connections from the left'
                      : forward ? 'Ready to send' : 'Ready to receive your invitation'}
                  </p>
                </div>
              </div>

              <div className="action-box-buttons-row">
                <button
                  type="button"
                  className="action-btn-clear-all"
                  onClick={() => {
                    setSelectedContacts([]);
                    setCustomMessage('');
                  }}
                  disabled={selectedContacts.length === 0 || isSending}
                >
                  Clear all
                </button>

                <button
                  type="button"
                  className="action-btn-send-main"
                  onClick={handleSendToSelected}
                  disabled={selectedContacts.length === 0 || isSending || (!forward && !challengeUrl) || !isAuthenticated || contactsOwner !== actorId}
                >
                  {isSending ? (
                    <Spinner size={14} />
                  ) : (
                    <>
                      <Send size={14} />
                      <span>Send ({selectedContacts.length})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </dialog>
  );

  return createPortal(modalContent, document.body);
}
