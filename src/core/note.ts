/** Lets the visit record know that a file left the app. */
export const noteFile = (what: string) => void (typeof dispatchEvent === 'function' && dispatchEvent(new CustomEvent('nt-file', { detail: what })));
