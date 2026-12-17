import { Link } from 'react-router-dom';
import { FileQuestion, Quote } from 'lucide-react';
import './SharedMessageCard.css';
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const label = (value: unknown) => typeof value === 'string' ? value : '';
function image(value: unknown) {
  if (typeof value !== 'string' || !value) return undefined;
  try { const url = new URL(value, window.location.origin); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined; }
  catch { return undefined; }
}
export default function SharedMessageCard({ message }: { message: unknown }) {
  if (!record(message)) return null;
  const comment = message.type === 'comment_share' && record(message.comment) ? message.comment : null;
  const quiz = comment && record(comment.quiz) ? comment.quiz : record(message.quiz) ? message.quiz : null;
  if (!quiz || !/^[a-f\d]{24}$/i.test(label(quiz._id))) return null;
  const author = comment && record(comment.author) ? comment.author : record(quiz.uploader) ? quiz.uploader : null;
  const title = label(quiz.title) || 'Open quiz', name = author ? label(author.name) || label(author.username) : '';
  const cover = image(quiz.thumbnail), avatar = image(author?.avatar);
  return <Link to={`/quiz/${label(quiz._id)}${comment ? '#comments' : ''}`} className="shared-message-card" aria-label={`${comment ? 'View comment on' : 'Open'} ${title}`}>
    <div className="shared-message-banner">{cover ? <img src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <FileQuestion size={28} aria-hidden="true" />}
      {comment && <span><Quote size={12} aria-hidden="true" /> Comment</span>}</div>
    <div className="shared-message-caption">{avatar ? <img src={avatar} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <FileQuestion size={20} aria-hidden="true" />}
      <div><strong>{title}</strong>{name && <small>{name}</small>}{comment && <p>{label(comment.body)}</p>}</div></div>
  </Link>;
}
