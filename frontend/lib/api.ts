const API = ''  // Next.js rewrites proxy all /api, /wav, /files to backend

export interface Stem {
  audio: string | null
  midi: string | null
  musicxml: string | null
}

export interface Job {
  id: string
  status: 'pending' | 'processing' | 'completed' | 'failed'
  step: string | null
  progress: number
  stems: Record<string, Stem>
  error: string | null
}

export async function createJob(formData: FormData): Promise<{ job_id: string }> {
  const res = await fetch(`${API}/api/jobs`, { method: 'POST', body: formData })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getJob(jobId: string): Promise<Job> {
  const res = await fetch(`${API}/api/jobs/${jobId}`)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export function assetUrl(path: string): string {
  return `${API}${path}`
}
