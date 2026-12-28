import { useState } from 'react';

// Stays on screen until its closing animation ends. Meanwhile it is inert, so a second Enter can't send a form again.
export default function Modal({ open, onClose, children }) {
  const [isMounted, setIsMounted] = useState(open);
  if (open && !isMounted) setIsMounted(true);
  if (!isMounted) return null;

  return (
    <div
      className={`modal-overlay ${open ? '' : 'closing'}`.trim()}
      inert={!open}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onAnimationEnd={(e) => { if (!open && e.target === e.currentTarget) setIsMounted(false); }}
    >
      <div className="modal-content">{children}</div>
    </div>
  );
}
