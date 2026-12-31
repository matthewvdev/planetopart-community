import { useEffect, useRef, useState } from 'react'
import clip from './triangle.mp4?url'
import poster from './triangle-poster.jpg?url'
import { CirclePlay, ChevronDown, ChevronUp } from 'lucide-react'

const chapters = [
  [0, 'Start on a face', 'Tap the top face once, choose Path on face, then Next.'],
  [10.6, 'Draw three corners', 'With Line, tap 1, 2 and 3. That draws two sides.'],
  [15.08, 'Close the loop', 'Tap 1 again or choose Close. A blue fill shows the profile is ready.'],
  [21.62, 'Fix an open outline', 'Used End? Choose Close loop to join the two open ends.'],
  [
    28.34,
    'Raise the triangle',
    'Tap Next, then tap inside the fill. With Union, pull up 6 mm. Tap Next, then Undo pull.',
  ],
  [41.8, 'Cut a pocket', 'Tap the fill. Enter −3, or choose Subtract and enter 3. Tap Next, then Undo pull.'],
  [
    51.75,
    'Make a play key',
    'Tap the fill, choose New body and enter 6. In Step hint, choose Blue key to color it.',
  ],
] as const
const stamp = (seconds: number) => '0:' + String(Math.round(seconds)).padStart(2, '0')

// Keep the written walkthrough in the app. Don't request any media until
// the lesson is opened, including when the user is working from a local file.
export function TriangleFilm() {
  const [open, toggle] = useState(false)
  const [failed, fail] = useState(false)
  const [url, setURL] = useState<string>()
  // The host may return 200 for byte ranges. A local object URL makes seeking
  // reliable and lets the same chapter controls work in the standalone file.
  useEffect(() => {
    if (!open) return
    const abort = new AbortController()
    let objectURL: string | undefined
    const load = async () => {
      try {
        const res = await fetch(clip, { signal: abort.signal, credentials: 'omit' })
        if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw Error()
        const content = await res.blob()
        if (abort.signal.aborted) return
        objectURL = URL.createObjectURL(content.slice(0, content.size, 'video/mp4'))
        setURL(objectURL)
      } catch {
        if (!abort.signal.aborted) fail(true)
      }
    }
    void load()
    return () => {
      abort.abort()
      if (objectURL) URL.revokeObjectURL(objectURL)
    }
  }, [open])
  const video = useRef<HTMLVideoElement>(null)
  const pending = useRef<number | undefined>(undefined)
  const seek = () => {
    const player = video.current
    if (!player || player.readyState < 1 || pending.current === undefined) return
    player.currentTime = pending.current
    pending.current = undefined
  }
  const jump = (at: number) => {
    const player = video.current
    if (!player) return
    pending.current = at
    seek()
    player.scrollIntoView({ block: 'nearest' })
    void player.play().catch(() => {
      // Some embedded views require a second tap on the native player.
      if (player.error) fail(true)
    })
  }
  return (
    <section className="course-film">
      <button
        className="film-toggle"
        aria-expanded={open}
        aria-controls="film-body"
        onClick={() => {
          pending.current = undefined
          setURL(undefined)
          fail(false)
          toggle(!open)
        }}
      >
        <CirclePlay size={19} />
        <span>Watch the triangle lesson</span>
        <small>1:10</small>
        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
      <div id="film-body" hidden={!open}>
        {open && (
          <>
            {failed ? (
              <p className="film-error" role="status">
                Video unavailable. Follow the steps below or reopen the lesson when connected.
              </p>
            ) : !url ? (
              <p className="film-loading" role="status">
                Loading the video… You can follow the written steps now.
              </p>
            ) : (
              <video
                ref={video}
                controls
                playsInline
                preload="metadata"
                width="1600"
                height="900"
                aria-label="Raise a triangle on a face, silent video with on-screen instructions"
                poster={poster}
                src={url}
                onError={() => fail(true)}
                onLoadedMetadata={seek}
                onTimeUpdate={seek}
              />
            )}
            <ol>
              {chapters.map(([at, label, note]) => (
                <li key={label}>
                  {failed ? (
                    <strong>{label}</strong>
                  ) : (
                    <button disabled={!url} onClick={() => jump(at)}>
                      <time>{stamp(at)}</time> {label}
                    </button>
                  )}
                  <div>{note}</div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  )
}
