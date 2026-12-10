import pb from '@/lib/pocketbase/client'
import {
  isIrisGvPreviewOrigin,
  resolveIrisGvBrowserAdapterBaseUrl,
} from '@/services/irisAdapterUrl'
import { irisBrowserAdapterRequest } from '@/services/requisitions'

export const isIrisGvInterviewOrigin = (origin: string) =>
  isIrisGvPreviewOrigin(origin) || origin === 'https://vagaspmais.pmaisservicos.com.br'

const SOURCE_LABELS = {
  requisition_vacancy: 'Vaga e requisição',
  values: 'Teste de Valores',
  disc: 'DISC',
  cv: 'Currículo',
  manual: 'Manual DISC',
} as const

const STATUS_LABELS = {
  ok: 'OK',
  missing: 'Ausente',
  invalid: 'Requer revisão',
  unavailable: 'Indisponível',
  blocked: 'Bloqueada',
} as const

const isSourceStatus = (status: unknown): status is keyof typeof STATUS_LABELS =>
  typeof status === 'string' && Object.prototype.hasOwnProperty.call(STATUS_LABELS, status)

const interviewPath = (vacancyId: string, candidateId: string) =>
  `/v1/pessoas/iris/gv-rh/browser/vacancies/${encodeURIComponent(vacancyId)}/candidates/${encodeURIComponent(candidateId)}/interview`

async function readInterviewStatus(path: string, origin: string, signal: AbortSignal) {
  const response = await irisBrowserAdapterRequest<{
    ready?: unknown
    sources_ready?: unknown
    sources?: unknown
  }>(path, { method: 'GET' }, origin, { signal, redirect: 'error', cache: 'no-store' })

  if (
    typeof response?.ready !== 'boolean' ||
    typeof response.sources_ready !== 'boolean' ||
    (response.ready && !response.sources_ready) ||
    !response.sources ||
    typeof response.sources !== 'object' ||
    Array.isArray(response.sources)
  ) {
    throw new Error('Resposta de entrevista inválida.')
  }

  const sourceMap = response.sources as Record<string, unknown>
  const sources = Object.entries(SOURCE_LABELS).map(([key, label]) => {
    const status = sourceMap[key]
    if (!isSourceStatus(status)) throw new Error('Resposta de entrevista inválida.')
    return { label, status, statusLabel: STATUS_LABELS[status] }
  })
  if (response.sources_ready !== sources.every(({ status }) => status === 'ok')) {
    throw new Error('Resposta de entrevista inválida.')
  }
  return { ready: response.ready, sourcesReady: response.sources_ready, sources }
}

export async function getInterviewReadiness(
  vacancyId: string,
  candidateId: string,
  signal: AbortSignal,
) {
  const origin = window.location.origin
  if (!isIrisGvInterviewOrigin(origin) || !vacancyId || !candidateId) {
    throw new Error('Consulta de entrevista indisponível.')
  }
  const token = pb.authStore.token
  const path = `${interviewPath(vacancyId, candidateId)}/readiness`
  const normal = await readInterviewStatus(path, origin, signal)
  const assertCurrent = () => {
    if (signal.aborted || pb.authStore.token !== token)
      throw new Error('Consulta de entrevista cancelada.')
  }
  assertCurrent()
  if (
    isIrisGvPreviewOrigin(origin) ||
    normal.ready ||
    !normal.sources.every(({ status }) => status === 'unavailable')
  ) {
    return normal
  }

  // In Production the aggregate refusal can mean admission is closed and no source was read.
  // The diagnostic may confirm sources, but only the normal endpoint may enable generation.
  const diagnostic = await readInterviewStatus(`${path}?source_check=1`, origin, signal).catch(
    () => null,
  )
  assertCurrent()
  if (diagnostic && !diagnostic.ready && diagnostic.sourcesReady) return diagnostic
  return { ready: false, sourcesReady: false, sources: [] }
}

export async function generateInterviewPdf(
  vacancyId: string,
  candidateId: string,
  signal: AbortSignal,
) {
  const origin = window.location.origin
  const token = pb.authStore.token
  const unavailable = 'Não foi possível gerar o roteiro agora.'
  if (!isIrisGvInterviewOrigin(origin) || !token || !vacancyId || !candidateId)
    throw new Error(unavailable)
  // The shared JSON helper cannot consume a binary attachment.
  const response = await fetch(
    `${resolveIrisGvBrowserAdapterBaseUrl(origin)}${interviewPath(vacancyId, candidateId)}/generate`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' },
      signal,
      redirect: 'error',
      cache: 'no-store',
    },
  )
  if (response.status !== 200 || response.headers.get('Content-Type') !== 'application/pdf') {
    throw new Error(unavailable)
  }
  const pdf = await response.blob()
  if (
    pdf.size === 0 ||
    pdf.size > 24 * 1024 * 1024 ||
    pb.authStore.token !== token ||
    signal.aborted
  ) {
    throw new Error(unavailable)
  }
  return pdf
}
