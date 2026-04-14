import { Job } from '@/lib/api'

const STEPS = [
  { key: 'downloading', label: '다운로드' },
  { key: 'separating', label: '악기 분리' },
  { key: 'transcribing', label: 'MIDI 변환' },
  { key: 'notating', label: '악보 생성' },
  { key: 'done', label: '완료' },
]

const STEP_MESSAGES: Record<string, string> = {
  downloading: '오디오 다운로드 중...',
  separating: '악기를 분리하는 중... (몇 분 소요될 수 있습니다)',
  transcribing: 'MIDI로 변환 중...',
  notating: '악보를 생성하는 중...',
  done: '완료',
}

export default function ProgressTracker({ job }: { job: Job }) {
  const currentIdx = STEPS.findIndex((s) => s.key === job.step)
  const displaySteps = STEPS.filter((s) => s.key !== 'downloading')

  const statusText =
    job.status === 'completed' ? '완료'
    : job.status === 'failed' ? '처리 실패'
    : job.step ? STEP_MESSAGES[job.step] ?? '처리 중...'
    : '준비 중...'

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
      <div className="flex justify-between items-center mb-3">
        <span className="text-gray-400 text-sm">{statusText}</span>
        <span className="text-blue-400 font-mono text-sm">{job.progress}%</span>
      </div>

      <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden mb-6">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            job.status === 'failed' ? 'bg-red-500' : 'bg-blue-500'
          }`}
          style={{ width: `${job.progress}%` }}
        />
      </div>

      <div className="flex gap-2">
        {displaySteps.map((step) => {
          const realIdx = STEPS.indexOf(step)
          const done = job.status === 'completed' || currentIdx > realIdx
          const active = currentIdx === realIdx && job.status !== 'completed'
          return (
            <div key={step.key} className="flex-1 text-center">
              <div
                className={`h-1 rounded-full mb-2 transition-colors ${
                  done ? 'bg-blue-500' : active ? 'bg-blue-500/40' : 'bg-gray-700'
                }`}
              />
              <span className={`text-xs ${done || active ? 'text-blue-400' : 'text-gray-600'}`}>
                {step.label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
