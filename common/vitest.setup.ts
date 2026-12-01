// Settings code needs structuredClone, which jsdom lacks.
if (typeof globalThis.structuredClone === 'undefined') {
    globalThis.structuredClone = (value) => JSON.parse(JSON.stringify(value));
}

// jsdom's DOMException comes from another realm; use this realm's Error so
// `instanceof Error` matches browsers.
if (typeof DOMException !== 'undefined' && !(new DOMException() instanceof Error)) {
    Object.setPrototypeOf(DOMException.prototype, Error.prototype);
}
