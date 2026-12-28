import { useRef, useState } from 'react';

// Stays on screen until its closing animation ends. Meanwhile it is inert, so a second Enter can't send a form again, and
// it keeps its last content: what it was showing, like the account to delete, is usually cleared by the same click.
export default function Modal({ open, onClose, style, children }) {
  const [isMounted, setIsMounted] = useState(open);
  const lastContent = useRef(null);
  if (open) lastContent.current = children;
  if (open && !isMounted) setIsMounted(true);
  if (!isMounted) return null;

  return (
    <div
      className={`modal-overlay ${open ? '' : 'closing'}`.trim()}
      inert={!open}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onAnimationEnd={(e) => { if (!open && e.target === e.currentTarget) setIsMounted(false); }}
    >
      <div className="modal-content" style={style}>{lastContent.current}</div>
    </div>
  );
}
