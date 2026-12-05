import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import {
  getTesteValoresPublico,
  submitTesteValores,
  type TesteValoresPublicPayload,
  type TesteValoresRespostaPayload,
} from '@/services/teste-valores'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { CheckCircle2, ClipboardList, Loader2, ShieldCheck } from 'lucide-react'

type Escolhas = Record<number, { mais: string; menos: string }>

export default function TesteValoresPublico() {
  const { token } = useParams<{ token: string }>()
  const [estado, setEstado] = useState<'carregando' | 'erro' | 'pronto' | 'enviado'>('carregando')
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<TesteValoresPublicPayload | null>(null)
  const [escolhas, setEscolhas] = useState<Escolhas>({})
  const [enviando, setEnviando] = useState(false)
  const [envioErro, setEnvioErro] = useState('')

  useEffect(() => {
    if (!token) return
    getTesteValoresPublico(token)
      .then((payload) => {
        if (payload.valido && payload.itens.length > 0) {
          setDados(payload)
          setEstado('pronto')
        } else {
          setErro('Este teste não está disponível.')
          setEstado('erro')
        }
      })
      .catch((err: any) => {
        setErro(err?.message || 'Link inválido, já utilizado ou expirado.')
        setEstado('erro')
      })
  }, [token])

  const total = dados?.itens.length ?? 0
  const respondidos = Object.keys(escolhas).length
  const faltando = dados
    ? dados.itens.filter((it) => {
        const e = escolhas[it.ordem]
        return !e || !e.mais || !e.menos || e.mais === e.menos
      })
    : []
  const tudoOk = total > 0 && faltando.length === 0

  const setEscolha = (ordem: number, campo: 'mais' | 'menos', letra: string) => {
    setEscolhas((prev) => {
      const atual = { mais: '', menos: '', ...(prev[ordem] || {}) }
      atual[campo] = letra
      // MAIS e MENOS não podem ser a mesma alternativa
      if (atual.mais && atual.menos && atual.mais === atual.menos) {
        if (campo === 'mais') atual.menos = ''
        else atual.mais = ''
      }
      const next = { ...prev }
      if (!atual.mais && !atual.menos) delete next[ordem]
      else next[ordem] = { mais: atual.mais, menos: atual.menos }
      return next
    })
  }

  const handleEnviar = async () => {
    if (!token || !dados || !tudoOk) return
    setEnviando(true)
    setEnvioErro('')
    try {
      const respostas: TesteValoresRespostaPayload[] = dados.itens.map((it) => ({
        ordem: it.ordem,
        mais: escolhas[it.ordem].mais,
        menos: escolhas[it.ordem].menos,
      }))
      await submitTesteValores(token, respostas)
      setEstado('enviado')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err: any) {
      setEnvioErro(err?.message || 'Erro ao enviar. Tente novamente.')
    } finally {
      setEnviando(false)
    }
  }

  if (estado === 'carregando') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-4">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" aria-hidden="true" />
        <span className="sr-only">Carregando teste...</span>
      </div>
    )
  }

  if (estado === 'erro') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-4">
        <Card className="max-w-md w-full border-slate-200 shadow-2xs">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100">
              <ClipboardList className="h-6 w-6 text-rose-600" aria-hidden="true" />
            </div>
            <CardTitle className="text-lg font-bold text-slate-900">Link indisponível</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-slate-600 text-center">{erro}</p>
            <p className="text-xs text-slate-500 text-center mt-3">
              Se você acha que isso é um erro, fale com o RH da PMais.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (estado === 'enviado') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 p-4">
        <Card className="max-w-md w-full border-slate-200 shadow-2xs">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" aria-hidden="true" />
            </div>
            <CardTitle className="text-lg font-bold text-slate-900">Respostas enviadas!</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-slate-600 text-center">
              Obrigada pela sua participação, {dados?.candidato}. Suas respostas foram registradas
              com sucesso.
            </p>
            <p className="text-xs text-slate-500 text-center mt-3 italic">
              Declaro que respondi de forma espontânea.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const progressoPct = total > 0 ? Math.round((respondidos / total) * 100) : 0

  return (
    <div className="min-h-dvh bg-slate-50 py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <Card className="border-slate-200 shadow-2xs">
          <CardHeader>
            <CardTitle className="text-xl font-bold text-slate-900">
              Teste de Valores Pessoais — Mapa de Prioridades
            </CardTitle>
            <p className="text-sm text-slate-600 mt-2">
              Olá, <strong>{dados?.candidato}</strong>. Este teste faz parte do nosso processo
              seletivo e <strong>não é eliminatório</strong>. O objetivo é mapear suas prioridades e
              valores pessoais para uma conversa mais alinhada com o que você busca.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <div className="flex items-start gap-2">
              <ShieldCheck
                className="h-4 w-4 mt-0.5 text-emerald-600 shrink-0"
                aria-hidden="true"
              />
              <p>
                <strong>Privacidade:</strong> suas respostas são confidenciais e usadas apenas para
                fins de autoconhecimento e desenvolvimento, nesta conversa com o RH.
              </p>
            </div>
            <div className="flex items-start gap-2">
              <ClipboardList
                className="h-4 w-4 mt-0.5 text-indigo-600 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-slate-800">Instruções:</p>
                <ul className="list-disc list-inside space-y-1 mt-1">
                  <li>
                    Em cada um dos {total} blocos, escolha um valor pessoal que é{' '}
                    <strong>MAIS</strong> essencial e um valor que é <strong>MENOS</strong>{' '}
                    essencial para você no ambito profissional.
                  </li>
                  <li>
                    As duas escolhas <strong>não podem ser a mesma alternativa</strong> no mesmo
                    bloco.
                  </li>
                  <li>Responda de forma espontânea — não há resposta certa ou errada.</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur py-2">
          <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
            <span>
              {respondidos} de {total} blocos completos
            </span>
            <span>{progressoPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all motion-reduce:transition-none"
              style={{ width: `${progressoPct}%` }}
              role="progressbar"
              aria-valuenow={progressoPct}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>

        {dados?.itens.map((item) => {
          const esc = escolhas[item.ordem]
          return (
            <Card
              key={item.ordem}
              className="border-slate-200 shadow-2xs"
              id={`bloco-${item.ordem}`}
            >
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-900">
                  Bloco {item.ordem} de {total}
                </CardTitle>
                <p className="text-sm text-slate-700 mt-1 whitespace-pre-line">{item.descricao}</p>
              </CardHeader>
              <CardContent className="space-y-2">
                {item.alternativas.map((alt) => {
                  const isMais = esc?.mais === alt.letra
                  const isMenos = esc?.menos === alt.letra
                  return (
                    <div
                      key={alt.letra}
                      className={`rounded-lg border p-3 transition-colors motion-reduce:transition-none ${
                        isMais
                          ? 'border-emerald-500 bg-emerald-50'
                          : isMenos
                            ? 'border-rose-500 bg-rose-50'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <span className="text-xs font-bold text-slate-500 sm:w-6">
                          {alt.letra})
                        </span>
                        <p className="text-sm text-slate-800 flex-1">{alt.texto}</p>
                        <div className="flex gap-2 sm:shrink-0">
                          <button
                            type="button"
                            aria-pressed={isMais}
                            aria-label={`MAIS essencial para mim — alternativa ${alt.letra} do bloco ${item.ordem}`}
                            onClick={() => setEscolha(item.ordem, 'mais', alt.letra)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                              isMais
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                            }`}
                          >
                            MAIS
                          </button>
                          <button
                            type="button"
                            aria-pressed={isMenos}
                            aria-label={`MENOS essencial para mim — alternativa ${alt.letra} do bloco ${item.ordem}`}
                            onClick={() => setEscolha(item.ordem, 'menos', alt.letra)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                              isMenos
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-rose-700 border-rose-300 hover:bg-rose-50'
                            }`}
                          >
                            MENOS
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )
        })}

        <Card className="border-slate-200 shadow-2xs">
          <CardContent className="pt-6 space-y-3">
            {!tudoOk && total > 0 && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md p-3">
                Faltam {faltando.length} bloco(s) completo(s). Em cada bloco, escolha um MAIS e um
                MENOS, sempre diferentes entre si.
              </p>
            )}
            {envioErro && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3">
                {envioErro}
              </p>
            )}
            <Label className="text-xs text-slate-500">
              Ao enviar, você declara que respondeu de forma espontânea.
            </Label>
            <Button
              onClick={handleEnviar}
              disabled={!tudoOk || enviando || estado !== 'pronto'}
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {enviando ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  Enviando...
                </>
              ) : (
                'Enviar respostas'
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
