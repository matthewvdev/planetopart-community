// Direct Node consumers use the same default namespace without Vite.
declare const __PTP_LIBRARY_ID__: string
export const libraryId = typeof __PTP_LIBRARY_ID__ === 'string' ? __PTP_LIBRARY_ID__ : 'planetopart'
