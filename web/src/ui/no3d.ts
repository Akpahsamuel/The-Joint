/**
 * Builds a 3D view, or shows a plain message when this browser cannot draw it (no WebGL or no
 * canvas). The rest of the game (the counter panels) keeps working either way.
 */
export function try3d<T>(host: HTMLElement, build: () => T): T | null {
  try {
    return build();
  } catch {
    host.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'no3d';
    p.textContent = 'This browser cannot draw the 3D town. Turn on hardware acceleration or try another browser. The counter on the right still works.';
    host.appendChild(p);
    return null;
  }
}
