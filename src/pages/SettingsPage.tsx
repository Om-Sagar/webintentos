import { Link } from 'react-router-dom'
import { Database, Moon, Sparkles, Sun, Terminal } from 'lucide-react'

import type { SettingsStatus } from '@shared/types'
import { Badge, Button, Card, PageHeader, Spinner } from '../components/ui'
import { useTheme } from '../lib/theme'
import { useApi } from '../lib/useApi'

const ENV_VARS = [
  ['MONGODB_URI', 'MongoDB connection string. Without it the server uses the file store.'],
  ['OPENAI_API_KEY', 'Enables LLM intent interpretation through an OpenAI-compatible endpoint.'],
  ['OPENAI_BASE_URL', 'Optional OpenAI-compatible base URL (default https://api.openai.com/v1).'],
  ['OPENAI_MODEL', 'Model used for interpretation (default gpt-4o-mini).'],
  ['GEMINI_API_KEY', 'Alternative: enables Gemini intent interpretation.'],
  ['API_PORT', 'Port for the Express API (default 8788).'],
]

export function SettingsPage() {
  const { mode, toggle } = useTheme()
  const { data, loading } = useApi<SettingsStatus>('/settings/status')

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="The interpreter, the active data driver, and the environment variables the server reads."
        actions={
          <Button variant="secondary" size="sm" icon={mode === 'dark' ? Sun : Moon} onClick={toggle}>
            Switch to {mode === 'dark' ? 'light' : 'dark'} theme
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
            <Sparkles size={14} className="text-accent" />
            Runtime drivers
          </h2>
          {loading && !data ? (
            <div className="mt-3">
              <Spinner />
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-canvas-2 px-3 py-2.5">
                <div>
                  <p className="text-[12px] font-medium text-ink">Intent interpreter</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {data?.ai.configured
                      ? `${data.ai.provider} · ${data.ai.model}`
                      : 'No LLM key set. The deterministic parser handles every supported intent locally.'}
                  </p>
                </div>
                <Badge tone={data?.ai.configured ? 'accent' : 'neutral'}>
                  {data?.ai.configured ? 'LLM' : 'local'}
                </Badge>
              </div>
              <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-canvas-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                    <Database size={12} className="text-info" />
                    Data store
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{data?.database.detail}</p>
                  <p className="mt-0.5 text-[10.5px] text-faint">
                    {data?.database.driver === 'mongodb'
                      ? 'MongoDB via Mongoose.'
                      : data?.database.driver === 'd1'
                        ? 'Cloudflare D1 backs the same repository interface, so writes survive a redeploy.'
                        : 'MongoDB URI is not configured, so a persistent JSON store backs the same repository interface.'}
                  </p>
                </div>
                <Badge tone={data?.database.driver === 'mongodb' || data?.database.driver === 'd1' ? 'ok' : 'warn'}>
                  {data?.database.driver ?? 'file'}
                </Badge>
              </div>
              <p className="text-[10.5px] leading-relaxed text-faint">
                The LLM can only return intents from the action registry. It never receives database access and never
                decides permissions.
              </p>
            </div>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
            <Terminal size={14} className="text-faint" />
            Environment variables
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            Copy <span className="font-mono text-body">.env.example</span> to{' '}
            <span className="font-mono text-body">.env</span> and fill what you need. Keys stay on the server.
          </p>
          <ul className="mt-3 space-y-1.5">
            {ENV_VARS.map(([name, description]) => (
              <li key={name} className="rounded-lg border border-line bg-canvas-2 px-3 py-1.5">
                <p className="font-mono text-[10.5px] text-accent">{name}</p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">{description}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-[13px] font-semibold text-ink">Need the full API surface?</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">
            REST endpoints, setup steps and the architecture are documented in the project README.
          </p>
        </div>
        <Link to="/intent">
          <Button size="sm" icon={Sparkles}>
            Try an intent
          </Button>
        </Link>
      </Card>
    </div>
  )
}
