// An existing deployment must retain the same namespace across upgrades.
export const libraryId = process.env.PTP_LIBRARY_ID ?? 'planetopart'
if (!/^[a-z][a-z0-9_-]{0,47}$/.test(libraryId))
  throw Error(
    'PTP_LIBRARY_ID must start with a lowercase letter and use up to 48 lowercase letters, digits, hyphens or underscores.',
  )

if (process.argv.includes('--upgrade') && !process.env.PTP_LIBRARY_ID)
  throw Error('Set PTP_LIBRARY_ID to the namespace of the existing installation before building its update.')
