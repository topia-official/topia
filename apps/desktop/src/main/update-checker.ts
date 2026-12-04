export interface AppUpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'unconfigured' | 'error'
  currentVersion: string
  latestVersion?: string
  releaseUrl?: string
  releaseNotes?: string
  publishedAt?: string
  repo?: string
  message?: string
}

// Default GitHub repository slug for release update checks
export const DEFAULT_GITHUB_REPO = process.env.TOPIA_UPDATE_REPO?.trim() || 'topia-official/topia'

function parseSemver(v: string): [number, number, number] {
  const cleaned = v.trim().replace(/^v/i, '').split('-')[0]
  const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10) || 0)
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

export async function checkForAppUpdates(
  currentVersion: string,
  repoOverride?: string
): Promise<AppUpdateCheckResult> {
  const repo = (repoOverride ?? DEFAULT_GITHUB_REPO).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '')
  if (!repo || !repo.includes('/')) {
    return {
      status: 'unconfigured',
      currentVersion,
      message: 'GitHub repository not configured yet'
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Topia/${currentVersion}`
      },
      signal: controller.signal
    })

    if (res.status === 404) {
      return {
        status: 'up-to-date',
        currentVersion,
        repo,
        releaseUrl: `https://github.com/${repo}/releases`,
        message: 'No published releases found yet'
      }
    }

    if (!res.ok) {
      return {
        status: 'error',
        currentVersion,
        repo,
        message: `GitHub API returned HTTP ${res.status}`
      }
    }

    const payload = (await res.json()) as {
      tag_name?: string
      html_url?: string
      body?: string
      published_at?: string
    }

    const latestVersion = (payload.tag_name ?? '').replace(/^v/i, '').trim()
    if (!latestVersion) {
      return {
        status: 'up-to-date',
        currentVersion,
        repo,
        releaseUrl: payload.html_url || `https://github.com/${repo}/releases`
      }
    }

    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0
    return {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      currentVersion,
      latestVersion,
      repo,
      releaseUrl: payload.html_url || `https://github.com/${repo}/releases`,
      releaseNotes: typeof payload.body === 'string' ? payload.body.trim().slice(0, 1500) : undefined,
      publishedAt: payload.published_at
    }
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      repo,
      message: err instanceof Error ? err.message : String(err)
    }
  } finally {
    clearTimeout(timer)
  }
}
