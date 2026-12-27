import { useEffect, useRef, useState } from 'react';
import { EntryContext } from '../context/EntryContext';

// Entry animation that waits for the block to be on screen: below the fold it would be over before anyone scrolls
// there. Bars inside it wait too (.bar-fill in index.css).
export default function Reveal({ delay = 0, className = '', style, ...props }) {
  const ref = useRef(null);
  const [wait, setWait] = useState(null);

  useEffect(() => {
    let onLoad = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        // Blocks on screen from the start enter one after another; one reached by scrolling has nothing to wait for.
        setWait(onLoad ? delay : 0);
        observer.disconnect();
      }
      onLoad = false;
      // A little inside the screen, or the start of the animation is lost at the very edge.
    }, { rootMargin: '0px 0px -80px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [delay]);

  return (
    <EntryContext value={wait}>
      <div
        ref={ref}
        className={`${className} ${wait === null ? 'awaiting-entry' : 'animate-fade-in-up'}`.trim()}
        style={{ ...style, '--entry-delay': `${wait ?? 0}s` }}
        {...props}
      />
    </EntryContext>
  );
}
