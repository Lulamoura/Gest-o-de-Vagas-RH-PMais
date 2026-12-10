import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  generateInterviewPdf,
  getInterviewReadiness,
  isIrisGvInterviewOrigin,
} from '@/services/candidateInterview'

type Props = { candidateId: string; vacancyId: string }
type Readiness = Awaited<ReturnType<typeof getInterviewReadiness>>
type State = 'loading' | 'unavailable' | Readiness
const READINESS_TIMEOUT_MS = 90_000
// Allow the writer and the server's source rechecks before final PDF delivery.
const GENERATION_TIMEOUT_MS = 360_000

export function CandidateInterviewSection(props: Props) {
  if (!isIrisGvInterviewOrigin(window.location.origin)) return null
  const { candidateId, vacancyId } = props
  return <InterviewCard key={JSON.stringify([vacancyId, candidateId])} {...props} />
}

function InterviewCard({ candidateId, vacancyId }: Props) {
  const [state, setState] = useState<State>('loading')
  const [check, setCheck] = useState(0)
  const [generating, setGenerating] = useState(false)
  const [generationFailed, setGenerationFailed] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const linked = Boolean(vacancyId && candidateId)

  useEffect(() => {
    if (!linked) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      controller.abort()
      setState('unavailable')
    }, READINESS_TIMEOUT_MS)
    getInterviewReadiness(vacancyId, candidateId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setState(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setState('unavailable')
      })
      .finally(() => window.clearTimeout(timer))
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [candidateId, vacancyId, linked, check])

  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
    },
    [],
  )

  async function generate() {
    if (typeof state !== 'object' || !state.ready || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setGenerating(true)
    setGenerationFailed(false)
    const timer = window.setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS)
    try {
      const pdf = await generateInterviewPdf(vacancyId, candidateId, controller.signal)
      if (controller.signal.aborted) return
      const href = URL.createObjectURL(pdf)
      try {
        const anchor = document.createElement('a')
        anchor.href = href
        anchor.download = 'roteiro-entrevista-iris.pdf'
        anchor.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(href), 1000)
      }
    } catch {
      if (pending.current === controller) {
        setState({ ...state, ready: false })
        setGenerationFailed(true)
      }
    } finally {
      window.clearTimeout(timer)
      if (pending.current === controller) {
        pending.current = null
        setGenerating(false)
      }
    }
  }

  const status = !linked
    ? 'A candidatura não está vinculada a uma vaga.'
    : state === 'loading'
      ? 'Verificando fontes…'
      : state === 'unavailable'
        ? 'Não foi possível verificar as fontes agora.'
        : state.sourcesReady
          ? 'Fontes verificadas.'
          : state.sources.length === 0
            ? 'Não foi possível confirmar as fontes nesta consulta.'
            : 'Fontes pendentes para a preparação.'

  return (
    <Card className="border-slate-200 shadow-2xs">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-bold text-slate-900">
          Preparação de entrevista com Íris
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-slate-600">
        <p role="status">{status}</p>
        {typeof state === 'object' && (
          <ul className="space-y-1">
            {state.sources.map(({ label, statusLabel }) => (
              <li key={label}>
                <span className="font-medium text-slate-900">{label}:</span> {statusLabel}
              </li>
            ))}
          </ul>
        )}
        <p>
          {typeof state === 'object' && state.ready
            ? null
            : 'Geração do PDF com Íris não habilitada neste ambiente. '}
          O relatório de entrevista do GV continua separado.
        </p>
        {generationFailed && (
          <p role="alert">
            Não foi possível gerar o roteiro. Atualize as fontes antes de tentar novamente.
          </p>
        )}
        {linked && (
          <Button
            type="button"
            size="sm"
            disabled={generating || typeof state !== 'object' || !state.ready}
            onClick={generate}
          >
            {generating ? 'Gerando roteiro…' : 'Gerar roteiro de entrevista com Íris'}
          </Button>
        )}
        {linked && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={state === 'loading' || generating}
            onClick={() => {
              setGenerationFailed(false)
              setState('loading')
              setCheck((previous) => previous + 1)
            }}
          >
            Atualizar fontes
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
