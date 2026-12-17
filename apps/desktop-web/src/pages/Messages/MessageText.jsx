import { Link } from 'react-router-dom';
const linkPattern = /((?:https?:\/\/|localhost:\d+|127\.0\.0\.1:\d+)[^\s<>]*)/gi;

export default function MessageText({ text = '' }) {
  return (text || '').split(linkPattern).map((part, index) => {
    if (index % 2 === 0) return part;
    const label = part.replace(/[.,!?;:'")\]}]+$/, '');
    let href;
    try {
      const url = new URL(/^https?:\/\//i.test(label) ? label : 'http://' + label);
      if (url.username || url.password) return part;
      href = url.href;
    } catch {
      return part;
    }
    const url = new URL(href);
    if (url.origin === window.location.origin) return <span key={index}><Link to={url.pathname + url.search + url.hash}>{label}</Link>{part.slice(label.length)}</span>;
    return <span key={index}>
      <a href={href} target="_blank" rel="noopener noreferrer">{label}</a>
      {part.slice(label.length)}
    </span>;
  });
}
