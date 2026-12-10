// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://modulo-de-gestao-de-vagas-rh-4d7cd--preview.goskip.app"}
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CandidateInterviewSection } from '@/components/CandidateInterviewSection'

const session = vi.hoisted(() => ({ token: '' }))
vi.mock('@/lib/pocketbase/client', () => ({ default: { authStore: session } }))


declare const jsdom: { reconfigure(options: { url: string }): void }
const preview = 'https://modulo-de-gestao-de-vagas-rh-4d7cd--preview.goskip.app'
const fetchStub = vi.fn<typeof fetch>()
let root: Root, container: HTMLDivElement

beforeEach(() => {
  jsdom.reconfigure({ url: preview })
  container = document.createElement('div')
  root = createRoot(container)
  session.token = 'fixture-token'
  fetchStub.mockReset().mockRejectedValue(new Error('unexpected fetch'))
  vi.stubGlobal('fetch', fetchStub)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:fixture'), revokeObjectURL: vi.fn(),
  }))
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

const render = (candidateId = 'fixture-candidate', vacancyId = 'fixture-vacancy') =>
  act(async () => root.render(<CandidateInterviewSection candidateId={candidateId} vacancyId={vacancyId} />))

const sources = (disc: string) => ({ requisition_vacancy: 'ok', values: 'ok', disc, cv: 'ok', manual: 'ok' })
const reply = (disc: string, sourcesReady: boolean, ready = false) =>
  Response.json({ ready, sources_ready: sourcesReady, sources: { ...sources(disc), technical_id: 'private-marker' } })

describe('candidate interview readiness', () => {
  it('checks the exact candidate and vacancy through the existing Preview bearer adapter', async () => {
    fetchStub.mockResolvedValueOnce(reply('missing', false))
    await render()
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      'https://agents.pmaisservicos.com.br/preview/iris-gv/v1/pessoas/iris/gv-rh/browser/vacancies/fixture-vacancy/candidates/fixture-candidate/interview/readiness',
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer fixture-token' }, redirect: 'error', cache: 'no-store' }),
    )
    expect(container.textContent).toMatch(/Fontes pendentes/)
    expect(container.textContent).toMatch(/DISC.*Ausente/)
    expect(container.textContent).not.toMatch(/fixture-|private-marker|technical_id/)
  })
  it.each([
    'https://vagaspmais.pmaisservicos.com.br',
    'https://modulo-de-gestao-de-vagas-rh-4d7cd.goskip.app',
    `${preview}.example.invalid`,
    'http://localhost:8080',
  ])('does not render or request on %s', async (url) => {
    jsdom.reconfigure({ url })
    await render()
    expect(container.textContent).toBe('')
    expect(fetchStub).not.toHaveBeenCalled()
  })
  it('does not request without a vacancy link', async () => {
    await render('fixture-candidate', '')
    expect(container.textContent).toMatch(/candidatura não está vinculada a uma vaga/)
    expect(fetchStub).not.toHaveBeenCalled()
  })
  it('does not send a request without a session', async () => {
    session.token = ''
    await render()
    expect(container.textContent).toMatch(/Não foi possível verificar/)
    expect(fetchStub).not.toHaveBeenCalled()
  })
  it('downloads binary only after an explicit generation click, with no dossier body', async () => {
    fetchStub.mockResolvedValueOnce(reply('ok', true, true)).mockResolvedValueOnce(
      new Response('%PDF-1.7\n%%EOF', { headers: { 'Content-Type': 'application/pdf' } }),
    )
    const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      await render()
      expect(fetchStub).toHaveBeenCalledTimes(1)
      const button = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Gerar roteiro'))!
      expect(button.disabled).toBe(false)
      await act(async () => { button.click(); button.click() })
      expect(fetchStub).toHaveBeenCalledTimes(2)
      expect(fetchStub.mock.calls[1][0]).toBe(String(fetchStub.mock.calls[0][0]).replace('/readiness', '/generate'))
      expect(fetchStub.mock.calls[1][1]).toMatchObject({
        method: 'POST', headers: { Authorization: 'Bearer fixture-token', Accept: 'application/pdf' },
        redirect: 'error', cache: 'no-store',
      })
      expect(fetchStub.mock.calls[1][1]?.body).toBeUndefined()
      expect(save).toHaveBeenCalledOnce()
      expect(save.mock.contexts[0].download).toBe('roteiro-entrevista-iris.pdf')
    } finally {
      save.mockRestore()
    }
  })
  it('does not enable generation when only the sources are ready', async () => {
    fetchStub.mockResolvedValueOnce(reply('ok', true))
    await render()
    expect(container.textContent).toMatch(/Fontes verificadas/)
    expect([...container.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      'Vaga e requisição: OK', 'Teste de Valores: OK', 'DISC: OK',
      'Currículo: OK', 'Manual DISC: OK',
    ])
    expect(container.textContent).toMatch(/Geração do PDF com Íris não habilitada/)
    expect(container.querySelector('button:not([disabled])')?.textContent).toBe('Atualizar fontes')
    expect(fetchStub).toHaveBeenCalledTimes(1)
  })
  it('does not download or retry a refused generation', async () => {
    fetchStub.mockResolvedValueOnce(reply('ok', true, true)).mockResolvedValueOnce(
      Response.json({ detail: 'private-marker' }, { status: 409 }),
    )
    await render()
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Gerar roteiro'))!
    await act(async () => button.click())
    expect(button.disabled).toBe(true)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/Atualize as fontes/)
    expect(container.textContent).not.toContain('private-marker')
    expect(fetchStub).toHaveBeenCalledTimes(2)
  })
  it('uses a generic unavailable message on route absence without echoing details', async () => {
    fetchStub.mockResolvedValueOnce(Response.json({ detail: 'private-marker' }, { status: 404 }))
    await render()
    expect(container.textContent).toMatch(/Não foi possível verificar/)
    expect(container.textContent).not.toContain('private-marker')
    expect(fetchStub).toHaveBeenCalledTimes(1)
  })
  it.each([
    { ready: 'true', sources_ready: true, sources: { disc: 'ready' } },
    { ready: true, sources_ready: true, sources: [] },
    { ready: true, sources_ready: false, sources: { disc: 'missing' } },
    { ready: false, sources_ready: true, sources: sources('missing') },
    { ready: false, sources_ready: true, sources: { disc: 'ok' } },
    { ready: false, sources_ready: false, sources: sources('private-marker') },
  ])('rejects malformed or inconsistent readiness: %j', async (body) => {
    fetchStub.mockResolvedValueOnce(Response.json(body))
    await render()
    expect(container.textContent).toMatch(/Não foi possível verificar/)
  })
  it('only refreshes on a user action, and the refresh is still a GET', async () => {
    fetchStub.mockResolvedValueOnce(reply('missing', false)).mockResolvedValueOnce(reply('ok', true))
    await render()
    expect(fetchStub).toHaveBeenCalledTimes(1)
    await act(async () => container.querySelector<HTMLButtonElement>('button:not([disabled])')!.click())
    expect(fetchStub.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET'])
    expect(container.textContent).toMatch(/Fontes verificadas/)
  })
  it('discards an older request when the displayed candidature changes', async () => {
    let finish!: (response: Response) => void
    fetchStub.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    fetchStub.mockResolvedValueOnce(reply('missing', false))
    await render()
    expect(container.textContent).toMatch(/Verificando fontes/)
    await render('another-candidate', 'another-vacancy')
    expect(fetchStub.mock.calls[0][1]?.signal?.aborted).toBe(true)
    await act(async () => finish(reply('ok', true)))
    expect(container.textContent).toMatch(/Fontes pendentes/)
  })
})
