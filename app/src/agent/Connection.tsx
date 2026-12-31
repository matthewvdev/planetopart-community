import { OfflineStatus } from '../offlineStatus'
import { useState } from 'react'
import { ArrowRight, Check, Copy, Download, LoaderCircle, ShieldCheck } from 'lucide-react'
import { editorBase, webEditor } from './entry'
import { ed } from '../store'
import { starters } from './templates'
import { checkConnection, type ProbeResult } from './connectionCheck'
import type { Recipe } from './recipe'

const pictures = import.meta.glob<string>(['../studio/starters/*.png', '!../studio/starters/*-apart.png'], {
  query: '?inline',
  eager: true,
  import: 'default',
})

export function CopyText({ text, label, icon = false }: { text: string; label: string; icon?: boolean }) {
  const [state, set] = useState<'idle' | 'done' | 'manual'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      set('done')
      window.setTimeout(() => set('idle'), 1800)
    } catch {
      set('manual')
    }
  }
  return (
    <>
      <button type="button" aria-label={label} title={label} className="copy-agent" onClick={copy}>
        {state === 'done' ? <Check size={16} /> : <Copy size={16} />}
        {!icon && (state === 'done' ? 'Copied' : label)}
      </button>
      {state === 'manual' && (
        <div className="manual-agent-copy">
          <label>
            Copy the selected text
            <textarea autoFocus readOnly onFocus={(e) => e.target.select()} value={text} />
          </label>
          <button type="button" onClick={() => set('idle')}>
            Done
          </button>
        </div>
      )}
    </>
  )
}

type TestReview = { review: (model: Recipe) => void }

function Config({ review }: TestReview) {
  const [client, select] = useState('Server URL')
  const [result, set] = useState<ProbeResult | 'checking'>()
  const url = editorBase() + 'mcp'
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const choices: Record<string, string> = {
    'Server URL': url,
    'Claude Code': 'claude mcp add --transport http planetopart ' + url,
    Codex: 'codex mcp add planetopart --url ' + url,
    'Local stdio': JSON.stringify(
      {
        mcpServers: {
          planetopart: {
            command: 'node',
            args: ['/absolute/path/planetopart.mjs'],
            env: { PTP_EDITOR_URL: editorBase() },
          },
        },
      },
      null,
      2,
    ),
  }
  const value = choices[client]
  const check = async () => {
    set('checking')
    set(await checkConnection(editorBase()))
  }
  const pending = result === 'checking'
  const sample = result && result !== 'checking' ? result.model : undefined
  const issue = result && result !== 'checking' ? result.error : undefined
  return (
    <section className="agent-config">
      <h3>Connect your agent</h3>
      <div className="agent-methods" role="group" aria-label="MCP setup">
        {Object.keys(choices).map((c) => (
          <button key={c} aria-pressed={client === c} onClick={() => select(c)}>
            {c}
          </button>
        ))}
      </div>
      {client === 'Local stdio' ? (
        <>
          {webEditor && (
            <a href="./connect/planetopart.mjs" download="planetopart.mjs">
              <Download size={15} /> Download local server
            </a>
          )}
          <p>
            Use Node.js 22 or later. Replace the path with the downloaded file’s full path in your agent’s MCP
            configuration. This server runs locally.
          </p>
        </>
      ) : (
        <>
          <p>
            {client === 'Server URL'
              ? 'Add a Streamable HTTP MCP server in your agent. Name it planetopart and paste this address. No API key is required.'
              : 'Run this command in a terminal with ' +
                client +
                ' installed. Reconnect your agent to load the tools.'}
          </p>
          {local && (
            <p className="agent-local">Local agents only. Keep the preview running on this computer.</p>
          )}
        </>
      )}
      <div className="agent-code">
        <code>{value}</code>
        <CopyText
          key={value}
          label={
            client === 'Server URL'
              ? 'Copy server URL'
              : client === 'Local stdio'
                ? 'Copy configuration'
                : 'Copy command'
          }
          text={value}
          icon
        />
      </div>
      {webEditor && client !== 'Local stdio' && (
        <div className="agent-test">
          <button onClick={check} disabled={pending}>
            {pending ? <LoaderCircle size={14} /> : <ShieldCheck size={15} />}Test server
          </button>
          <span role="status" className={issue ? 'test-issue' : undefined}>
            {pending
              ? 'Checking tools and building a test dial…'
              : issue ||
                (sample ? 'Server ready · 5 tools · 4 editable bodies' : 'Sends a sample request only.')}
          </span>
          {sample && (
            <button className="test-review" onClick={() => review(sample)}>
              Review test dial <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
      <OfflineStatus detail />
      <details className="agent-privacy">
        <summary>What gets shared?</summary>
        <p>
          The server processes the tool input your agent sends. It has no tools for reading your files, saved
          projects or account. The connector keeps no model database.
        </p>
        <p>
          Draft links include the model. Anyone with a link can read it. Your agent provider may retain prompts,
          tool requests and links. Follow your team’s sharing rules. Local stdio keeps the connector on this
          computer. It does not change how your agent processes data.
        </p>
      </details>
    </section>
  )
}

export function Connection({
  start,
  paste,
  share,
  review,
}: TestReview & {
  start: (id: string) => void
  paste: () => void
  share: () => void
}) {
  const [selected, choose] = useState(starters[0])
  return (
    <div className="agent-inset">
      {!ed.homeOpen && !!ed.stage?.meshes.length && (
        <button className="agent-link share-launch" onClick={share}>
          Copy from this design <ArrowRight size={15} />
        </button>
      )}
      <div className="agent-heading">
        <h2>
          Start with AI. <span>Finish by hand.</span>
        </h2>
        <p>
          Your agent sketches the first version. You get separate bodies and editable dimensions. Change a bore,
          move a part or sculpt a grip, even after the chat ends.
        </p>
        <div className="agent-quick">
          <button className="agent-secondary" onClick={() => start('dial')}>
            Try a sample <ArrowRight size={15} />
          </button>
          <button className="agent-link" onClick={paste}>
            Paste a draft
          </button>
        </div>
      </div>
      <div className="agent-connect">
        {webEditor ? (
          <Config review={review} />
        ) : (
          <section className="agent-config">
            <h3>Bring a draft into the editor</h3>
            <p>
              Paste a draft link or the model JSON from a PlaneToPart agent. You can also open a starter without
              an account or a connection.
            </p>
            <p>
              To connect an agent, open Connect agent in the web editor. Only share links with people who can
              see the design.
            </p>
          </section>
        )}
        <section className="agent-example">
          <h3>Try a model</h3>
          <label className="agent-select">
            Starter
            <select
              aria-label="Choose an agent example"
              value={selected.id}
              onChange={(e) => choose(starters.find((t) => t.id === e.target.value)!)}
            >
              {starters.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <div className="agent-try">
            <img alt={selected.title} src={pictures['../studio/starters/' + selected.id + '.png']} />
            <div>
              <b>Try this edit</b>
              <p>{selected.lesson}</p>
            </div>
          </div>
          <div className="agent-prompt">
            <p>{selected.prompt}</p>
            <CopyText key={selected.id} label="Copy prompt" text={selected.prompt} />
          </div>
          <button className="agent-action" onClick={() => start(selected.id)}>
            Try without an agent <ArrowRight size={16} />
          </button>
        </section>
      </div>
      <div className="agent-foot">
        <span>Already have a model from your agent?</span>
        <button className="agent-link" onClick={paste}>
          Paste a draft <ArrowRight size={16} />
        </button>
      </div>
    </div>
  )
}
