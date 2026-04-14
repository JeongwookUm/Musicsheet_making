'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { getJob, Job } from '@/lib/api'
import ProgressTracker from '@/components/ProgressTracker'
import StemCard from '@/components/StemCard'
import MultiTrackPlayer from '@/components/MultiTrackPlayer'

const STEM_ORDER = ['vocals', 'piano', 'guitar', 'bass', 'drums', 'other']

export default function JobPage() {
  const { id } = useParams<{ id: string }>()
  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>

    const poll = async () => {
      try {
        const j = await getJob(id)
        setJob(j)
        if (j.status === 'completed' || j.status === 'failed') {
          clearInterval(interval)
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : '오류가 발생했습니다')
        clearInterval(interval)
      }
    }

    poll()
    interval = setInterval(poll, 2000)
    return () => clearInterval(interval)
  }, [id])

  const orderedStems = job?.stems
    ? STEM_ORDER.filter((k) => k in job.stems).map((k) => [k, job.stems[k]] as const)
    : []

  return (
    <main className="min-h-screen p-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center gap-4 mb-8">
          <Link href="/" className="text-gray-500 hover:text-gray-300 transition-colors text-sm">
            ← 홈으로
          </Link>
          <h1 className="text-2xl font-bold">악보 생성</h1>
        </div>

        {error && (
          <div className="bg-red-950 border border-red-800 rounded-xl p-4 mb-6">
            <p className="text-red-300">{error}</p>
          </div>
        )}

        {!job && !error && (
          <p className="text-gray-500">불러오는 중...</p>
        )}

        {job && (
          <>
            <ProgressTracker job={job} />

            {job.status === 'failed' && (
              <div className="mt-6 bg-red-950 border border-red-800 rounded-xl p-4">
                <p className="text-red-300 font-medium mb-1">처리 실패</p>
                <p className="text-red-400 text-sm font-mono">{job.error}</p>
              </div>
            )}

            {job.status === 'completed' && orderedStems.length > 0 && (
              <div className="mt-8 space-y-6">
                <div>
                  <h2 className="text-xl font-semibold mb-4">멀티트랙 플레이어</h2>
                  <MultiTrackPlayer stems={job.stems} stemOrder={STEM_ORDER} />
                </div>
                <div>
                  <h2 className="text-xl font-semibold mb-4">악기별 악보</h2>
                  <div className="space-y-4">
                    {orderedStems.map(([name, stem]) => (
                      <StemCard key={name} name={name} stem={stem} />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  )
}
