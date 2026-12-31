import type { DemoKind } from './toolCards'

function diagram(kind: DemoKind, done: boolean) {
  const line = (d: string) => <path d={d} fill="none" />
  const ghost = (d: string) => <path d={d} className="ghost" />
  const point = (x: number, y: number) => <circle key={x + '-' + y} cx={x} cy={y} r="3.6" fill="white" />
  const label = (x: number, y: number, t: string) => (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      dominantBaseline="middle"
      stroke="none"
      fill="#1d53a9"
      fontWeight="650"
      fontSize={14}
    >
      {t}
    </text>
  )
  switch (kind) {
    case 'line':
      return (
        <>
          {done && line('M28 93L154 33')}
          {point(28, 93)}
          {point(154, 33)}
        </>
      )
    case 'rectangle':
      return (
        <>
          {done ? <rect x="28" y="26" width="124" height="76" rx="1" /> : ghost('M28 26L152 102')}
          {point(28, 26)}
          {point(152, 102)}
        </>
      )
    case 'circle':
      return (
        <>
          {done ? <circle cx="90" cy="65" r="46" /> : ghost('M90 65L121 31')}
          {point(90, 65)}
          {point(121, 31)}
        </>
      )
    case 'polygon':
    case 'path':
      return (
        <>
          {done ? <path d="M28 102L67 23L153 102Z" /> : line('M28 102L67 23L153 102')}
          {point(28, 102)}
          {point(67, 23)}
          {point(153, 102)}
          {!done && <circle cx="28" cy="102" r="10" className="ghost" />}
        </>
      )
    case 'hex':
      return (
        <>
          {done ? <path d="M36 65L63 18H117L144 65L117 112H63Z" /> : ghost('M90 65L144 65')}
          {point(90, 65)}
          {point(144, 65)}
        </>
      )
    case 'slot':
      return (
        <>
          {done && <rect x="19" y="39" width="142" height="52" rx="26" />}
          {ghost('M45 65H135')}
          {point(45, 65)}
          {point(135, 65)}
        </>
      )
    case 'free':
    case 'picture': {
      const d =
        'M36 90Q23 76 33 56Q37 45 62 43L76 24Q82 16 94 25L124 48Q159 53 150 82Q139 111 117 102Q88 91 77 103Q57 114 36 90'
      return done ? (
        <path d={d + 'Z'} />
      ) : kind === 'picture' ? (
        <path d={d + 'Z'} fill="#8295ac" stroke="none" />
      ) : (
        line(d.slice(0, d.indexOf('Q57')))
      )
    }
    case 'arc':
      return (
        <>
          {ghost('M27 86H153')}
          {done && line('M27 86Q90 -15 153 86')}
          {point(27, 86)}
          {point(153, 86)}
          {point(90, 35.5)}
        </>
      )
    case 'tangent':
      return line(done ? 'M22 98H72C129 98 116 26 163 26' : 'M22 98H107L163 26')
    case 'spline':
      return (
        <>
          {done
            ? line('M22 87C31 50 42 36 57 36S108 88 127 78S149 37 164 32')
            : ghost('M22 87L57 36L127 78L164 32')}
          {point(22, 87)}
          {point(57, 36)}
          {point(127, 78)}
          {point(164, 32)}
        </>
      )
    case 'ellipse':
      return (
        <>
          {done && <ellipse cx="90" cy="65" rx="67" ry="36" />}
          {ghost('M18 65H162M90 21V109')}
          {point(90, 65)}
          {point(157, 65)}
          {point(90, 29)}
        </>
      )
    case 'text':
      return (
        <text
          x="90"
          y="75"
          fontSize="59"
          fontWeight="750"
          fill={done ? '#d4e6ff' : '#2a456d'}
          strokeWidth={done ? 1.5 : 0}
          textAnchor="middle"
        >
          P8
        </text>
      )
    case 'trim':
    case 'extend':
      return (
        <>
          {line('M124 20V105')}
          {line('M22 78H' + (done ? 124 : kind === 'trim' ? 161 : 87))}
          {point(done ? 124 : kind === 'trim' ? 161 : 87, 78)}
          {!done && kind === 'extend' && ghost('M87 78H124')}
        </>
      )
    case 'regions':
      return (
        <>
          <g fill="none">
            <circle cx={67} cy={65} r={44} />
            <circle cx={113} cy={65} r={44} />
          </g>
          {done && <path d="M90 27.49 A44 44 0 0 1 90 102.51 A44 44 0 0 1 90 27.49Z" fill="#6eacff" />}
        </>
      )
    case 'points':
      return (
        <>
          {done && ghost('M36 26H114V104')}
          <path d={'M36 26H' + (done ? 151 : 114) + 'L114 104H36Z'} />
          {point(done ? 151 : 114, 26)}
        </>
      )
    case 'offset':
      return (
        <>
          <rect x="23" y="20" width="134" height="90" rx="17" fill={done ? '#c9dfff' : 'none'} />
          {done && <rect x="37" y="34" width="106" height="62" rx="5" fill="white" />}
        </>
      )
    case 'trace':
    case 'bounds':
      return (
        <g fill="none" transform={kind === 'bounds' ? 'translate(0,-14)' : ''}>
          <rect x="24" y="26" width="132" height="77" rx="10" />
          <circle cx="90" cy="64.5" r="17" />
          {kind === 'bounds' && (
            <>
              {line('M24 110v20M156 110v20M24 122H59M121 122H156')}
              {label(90, 122, '42 mm')}
            </>
          )}
        </g>
      )
    case 'plane':
    case 'loft':
      return (
        <>
          <path d="M15 88L75 58L163 80L101 111Z" fill="#d5e4f5" stroke="#7896b7" />
          {(done || kind === 'loft') && (
            <>
              {ghost('M15 88V46M163 80V38M101 111V69')}
              <path
                d="M15 46L75 16L163 38L101 69Z"
                transform={kind === 'loft' ? 'translate(32 10) scale(.64)' : ''}
              />
            </>
          )}
        </>
      )
    case 'revolve':
      return (
        <>
          {ghost('M51 9V121')}
          <rect x="86" y="23" width="42" height="84" />
          {line('M51 65H86')}
        </>
      )
    case 'sweep':
      return (
        <>
          <path
            d="M33 98V63Q33 34 64 34H147"
            strokeWidth={done ? 29 : 2.5}
            stroke={done ? '#426796' : '#215cc2'}
            fill="none"
          />
          {done && (
            <>
              <path d="M33 98V63Q33 34 64 34H147" strokeWidth="25" stroke="#a6cafa" fill="none" />
              <ellipse cx="147" cy="34" rx="7" ry="13" fill="#6097de" />
              <ellipse cx="33" cy="98" rx="13" ry="6" />
            </>
          )}
        </>
      )
    case 'measure':
      return (
        <>
          {point(26, 69)}
          {point(154, 69)}
          {done && (
            <>
              {line('M26 65V39M154 65V39M26 49H58M122 49H154')}
              {label(90, 49, '40 mm')}
              {ghost('M26 69H154')}
            </>
          )}
        </>
      )
    case 'snap':
      return (
        <>
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={i}
              className="ghost"
              d={'M' + (30 + i * 24) + ' 17V113M30 ' + (17 + i * 19.2) + 'H150'}
            />
          ))}
          {point(done ? 102 : 92, done ? 55.4 : 63)}
        </>
      )
    case 'sheet':
      return (
        <>
          <rect x="17" y="13" width="146" height="104" fill="white" stroke="#7696bd" />
          <rect x="33" y="28" width="63" height="42" rx="4" />
          <circle cx="64" cy="49" r="11" fill="white" />
          <rect x="33" y="84" width="63" height="13" />
          <rect x="112" y="28" width="15" height="42" />
          {ghost('M53 84V97M75 84V97')}
          {line('M113 92H163M113 92V117M113 103H163')}
        </>
      )
    case 'library':
    case 'examples':
      return (
        <>
          <rect x="21" y="16" width="138" height="98" rx="9" fill="#fff" />
          <rect x="33" y="29" width="51" height="31" rx="5" />
          <circle cx="48" cy="44" r="6" fill="white" />
          <circle cx="69" cy="44" r="6" fill="white" />
          <g stroke="#809cc5" fill="#edf3fb">
            <circle cx="121" cy="44" r="16" />
            <rect x="34" y="74" width="49" height="23" rx="11" />
            <path d="M103 99L120 71L141 99Z" />
          </g>
        </>
      )
    case 'lesson':
      return (
        <>
          <rect x="31" y="16" width="118" height="98" rx="8" fill="white" />
          {line('M47 40l5 5 10 -10 M47 65l5 5 10 -10 M77 40h53M77 65h53M77 90h53')}
          {point(55, 90)}
        </>
      )
    case 'keys':
      return done ? (
        <>
          <rect x="34" y="32" width="112" height="67" />
          {point(34, 32)}
          {point(146, 99)}
        </>
      ) : (
        <>
          <rect x="51" y="32" width="78" height="74" rx="10" fill="#9bb8e3" />
          <rect x="51" y="24" width="78" height="74" rx="10" fill="white" />
          <text x="90" y="73" fill="#2556a9" stroke="none" fontSize="34" fontWeight="630" textAnchor="middle">
            R
          </text>
        </>
      )
    case 'open':
    case 'export':
      return (
        <>
          <path d="M52 13H107L129 35V116H52Z" fill="#eaf2ff" />
          {line('M107 13V35H129')}
          {label(90, 71, kind === 'open' ? 'CAD' : 'STL')}
          {line('M71 90H109')}
        </>
      )
  }
  return null
}
export function SketchSample({ kind, done, label }: { kind: DemoKind; done: boolean; label: string }) {
  return (
    <svg
      className="sample-sketch"
      role="img"
      aria-label={label}
      viewBox="0 0 180 130"
      strokeWidth={2.4}
      strokeLinejoin="round"
      strokeLinecap="round"
      stroke="#2869d9"
      fill="#c9e0ff"
    >
      {diagram(kind, done)}
    </svg>
  )
}
