import { createContext } from 'react';

// Seconds until the surrounding Reveal enters, or null while it is still off screen. It is for drawings that keep their
// own clock, like the donut; plain CSS animations use --entry-delay.
export const EntryContext = createContext(0);
