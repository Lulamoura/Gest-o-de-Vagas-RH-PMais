import { useState, useEffect, useCallback } from 'react'
import {
  getTesteValoresConvites,
  getTesteValoresReferencial,
  getTesteValoresResultado,
  sendTesteValoresInvite,
  TESTE_VALORES_CLASSE_STYLES,
  type TesteValoresClasse,
  type TesteValoresReferencial,
  type TesteValoresResultado,
} from '@/services/teste-valores'
import { TesteValoresConviteRecord, CandidateRecord } from '@/types'
import { useAuth } from '@/hooks/use-auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatDateBR } from '@/lib/status-utils'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ClipboardList,
  Mail,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Trophy,
  FileText,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'

interface Props {
  candidate: CandidateRecord
  canEdit: boolean
}

export function CandidateTesteValoresSection({ candidate, canEdit }: Props) {
  const { isAdmin, isSuperAdmin } = useAuth()
  const [convites, setConvites] = useState<TesteValoresConviteRecord[]>([])
  const [resultado, setResultado] = useState<TesteValoresResultado | null>(null)
  const [referencial, setReferencial] = useState<Record<string, TesteValoresReferencial>>({})
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [validadeDias, setValidadeDias] = useState('')

  const canSee = canEdit || isAdmin || isSuperAdmin
  const [gerandoPdf, setGerandoPdf] = useState(false)

  const handleRelatorio = async () => {
    if (!candidate?.id) return
    setGerandoPdf(true)
    try {
      const token = pb.authStore.token
      const res = await fetch(pb.buildURL('backend/v1/teste-valores/relatorio/' + candidate.id), {
        headers: token ? { Authorization: token } : undefined,
      })
      if (!res.ok) throw new Error('Falha ao gerar o relatório (' + res.status + ')')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'relatorio-entrevista-' + (candidate.nome || candidate.id) + '.pdf'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast.success('Relatório de entrevista gerado!')
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao gerar o relatório')
    } finally {
      setGerandoPdf(false)
    }
  }

  const load = useCallback(async () => {
    if (!candidate?.id || !canSee) return
    try {
      const list = await getTesteValoresConvites(candidate.id)
      setConvites(list)
      const respondido = list.find((c) => c.status === 'respondido')
      if (respondido) {
        setResultado(await getTesteValoresResultado(respondido.id))
        setReferencial(await getTesteValoresReferencial())
      } else {
        setResultado(null)
      }
    } catch {
      // silencioso: módulo novo, não deve derrubar a página
    } finally {
      setLoading(false)
    }
  }, [candidate?.id, canSee])

  useEffect(() => {
    load()
  }, [load])

  // O candidato pode ter convites antigos JÁ RESPONDIDOS e um reenvio posterior
  // ainda "enviado": o status da ficha deve considerar a RESPOSTA existente —
  // se houver qualquer convite respondido, exibe "Respondido em <data>" com a
  // data real (respondido_em) da resposta mais recente, e não "Enviado
  // (aguardando)" do último reenvio. Sem resposta, mantém o comportamento atual.
  const conviteRespondido = convites.find((c) => c.status === 'respondido')
  const ultimoConvite = convites[0]

  const statusInfo = (() => {
    if (conviteRespondido) {
      const data = conviteRespondido.respondido_em
        ? ` em ${formatDateBR(conviteRespondido.respondido_em)}`
        : ''
      return {
        label: `Respondido${data}`,
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-300',
      }
    }
    if (!ultimoConvite)
      return { label: 'Não enviado', cls: 'bg-slate-100 text-slate-600 border-slate-300' }
    return { label: 'Enviado (aguardando)', cls: 'bg-amber-50 text-amber-700 border-amber-300' }
  })()

  // ⚠ nunca deve acontecer, mas garante que nada quebra se o candidato não existir
  if (!candidate) return null

  const handleEnviar = async () => {
    if (!candidate?.id) return
    setSending(true)
    try {
      const res = await sendTesteValoresInvite(
        candidate.id,
        validadeDias ? Number(validadeDias) : undefined,
      )
      if (res?.error) toast.error('Convite criado, mas o e-mail falhou: ' + res.error)
      else toast.success('Convite enviado com sucesso para ' + (candidate.email || 'o candidato'))
      setDialogOpen(false)
      setValidadeDias('')
      await load()
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao enviar convite')
    } finally {
      setSending(false)
    }
  }

  if (!canSee || loading) return null

  // Classe do valor a partir do referencial lido da matriz (A/B/C/D). É apenas
  // rótulo visual: o rank continua 100% por saldo (MAIS − MENOS).
  const classeDe = (prioridade: string): TesteValoresClasse | null =>
    referencial[prioridade]?.classe ?? null

  return (
    <Card className="border-slate-200 shadow-2xs">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-indigo-600" />
          <span>Teste de Valores Pessoais</span>
          <Badge variant="outline" className={`ml-1 text-xs font-semibold ${statusInfo.cls}`}>
            {statusInfo.label}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {ultimoConvite && (
          <div className="text-xs text-slate-500 space-y-1">
            {ultimoConvite.enviado_em && (
              <div>Enviado em: {formatDateBR(ultimoConvite.enviado_em)}</div>
            )}
            {(conviteRespondido?.respondido_em || ultimoConvite.respondido_em) && (
              <div>
                Respondido em:{' '}
                {formatDateBR(conviteRespondido?.respondido_em || ultimoConvite.respondido_em)}
              </div>
            )}
          </div>
        )}

        {canEdit && (
          <div className="flex items-center gap-2">
            <Button
              onClick={() => setDialogOpen(true)}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
              size="sm"
            >
              <Mail className="h-4 w-4 mr-2" />
              Enviar Teste de Valores
            </Button>
            <Button
              variant="outline"
              onClick={handleRelatorio}
              disabled={gerandoPdf}
              size="sm"
              className="border-slate-300 text-slate-700 hover:bg-slate-50"
              title="Gera um PDF com dados do candidato, observações do RH e o resultado do Teste de Valores"
            >
              <FileText className="h-4 w-4 mr-2" />
              {gerandoPdf ? 'Gerando PDF...' : 'Relatório de Entrevista'}
            </Button>
          </div>
        )}

        {resultado && (
          <div className="space-y-4 pt-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Trophy className="h-4 w-4 text-amber-500" />
                Top 5 valores
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Ranking pelo saldo (MAIS − MENOS), do maior para o menor; empates dividem a mesma
                posição — o teste não é eliminatório (guia do RH, piloto v0.2).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {resultado.top5.map((r) => (
                <div
                  key={r.prioridade}
                  className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-center"
                >
                  <div className="text-[11px] text-slate-500">{r.posicao}º lugar</div>
                  <div className="flex items-center justify-center gap-1.5">
                    {classeDe(r.prioridade) && (
                      <span
                        className={`inline-flex shrink-0 items-center justify-center rounded-full border text-[11px] font-bold h-5 w-5 leading-none ${TESTE_VALORES_CLASSE_STYLES[classeDe(r.prioridade) as TesteValoresClasse].badge}`}
                        title={
                          classeDe(r.prioridade) === 'B'
                            ? 'Compatível conforme função / Compatível com atenção'
                            : TESTE_VALORES_CLASSE_STYLES[
                                classeDe(r.prioridade) as TesteValoresClasse
                              ].label
                        }
                      >
                        {classeDe(r.prioridade)}
                      </span>
                    )}
                    <div
                      className="font-bold text-slate-900 text-sm break-words"
                      title={r.prioridade}
                    >
                      {r.prioridade}
                    </div>
                  </div>
                  <div className="text-xs text-slate-600">
                    Saldo {r.saldo >= 0 ? `+${r.saldo}` : r.saldo}
                  </div>
                </div>
              ))}
            </div>

            {/* Legenda do referencial de classes e grupos prioritários (Parte 2).
               Apenas informativa: o rank continua 100% por saldo (MAIS − MENOS). */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Grupos prioritários e classes (referencial)
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {(['A', 'B', 'C', 'D'] as TesteValoresClasse[]).map((c) => (
                  <div key={c} className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span
                      className={`inline-flex shrink-0 items-center justify-center rounded-full border text-[11px] font-bold h-5 w-5 leading-none ${TESTE_VALORES_CLASSE_STYLES[c].badge}`}
                    >
                      {c}
                    </span>
                    <span>{TESTE_VALORES_CLASSE_STYLES[c].label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-1">
                Ranking completo (saldo por valor)
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200">
                      <th className="py-1.5 pr-3 font-semibold">Posição</th>
                      <th className="py-1.5 pr-3 font-semibold">Valor</th>
                      <th className="py-1.5 font-semibold">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.ranking.map((r, idx) => (
                      <tr
                        key={r.prioridade}
                        className="border-b border-slate-100 last:border-0"
                        aria-hidden={false}
                      >
                        <td className="py-1.5 pr-3 text-slate-500">
                          {r.posicao}
                          {r.posicao <= 5 && (
                            <span className="ml-1 text-amber-600" title="Top 5">
                              ★
                            </span>
                          )}
                          <span className="sr-only">
                            {resultado.ranking[idx - 1]?.saldo === r.saldo
                              ? '(empate com a posição anterior)'
                              : ''}
                          </span>
                        </td>
                        <td className="py-1.5 pr-3 font-medium text-slate-800">{r.prioridade}</td>
                        <td className="py-1.5 pr-3 text-slate-700">
                          {r.saldo >= 0 ? `+${r.saldo}` : r.saldo}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {resultado.tensoes.length > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 space-y-2">
                <h4 className="text-sm font-bold text-rose-800 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" />
                  Tensões a investigar
                </h4>
                {resultado.tensoes.map((t) => (
                  <div key={t.prioridade} className="text-xs text-rose-900">
                    <span className="font-semibold">{t.prioridade}: </span>
                    {t.pergunta || 'Sem pergunta sugerida cadastrada para esta prioridade.'}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enviar Teste de Valores</DialogTitle>
            <DialogDescription>
              Um link exclusivo será gerado e enviado por e-mail para {candidate?.nome} (
              {candidate?.email}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="validade-dias">Validade (dias, opcional)</Label>
            <Input
              id="validade-dias"
              type="number"
              min="1"
              value={validadeDias}
              onChange={(e) => setValidadeDias(e.target.value)}
              placeholder="Ex.: 7 — vazio = sem prazo"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleEnviar}
              disabled={sending}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {sending ? 'Enviando...' : 'Enviar convite'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
