/** Remembered for this browser session (sessionStorage) once the landing intro has started, so it plays once per session. */
export const INTRO_SEEN_KEY = "o26-intro-seen";

/**
 * Runs before the landing page paints (inline in page.tsx): marks a returning visitor, or one who asks
 * for reduced motion, so the stage stays hidden until the story has jumped to its last frame instead of
 * flashing the night sky first. A plain module (not "use client") so the server page can inline it.
 */
export const INTRO_SEEN_SCRIPT = `try{if(sessionStorage.getItem("${INTRO_SEEN_KEY}")||matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("o26-intro-seen")}catch(e){}`;
