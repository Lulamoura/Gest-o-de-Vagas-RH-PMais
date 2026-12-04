import { useState, useEffect, useCallback } from 'react'
import {
  getTesteValoresConvites,
  getTesteValoresResultado,
  sendTesteValoresInvite,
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
import { ClipboardList, Mail, CheckCircle2, Clock, AlertTriangle, Trophy } from 'lucide-react'

interface Props {
  candidate: CandidateRecord
  canEdit: boolean
}

export function CandidateTesteValoresSection({ candidate, canEdit }: Props) {
  const { isAdmin, isSuperAdmin } = useAuth()
  const [convites, setConvites] = useState<TesteValoresConviteRecord[]>([])
  const [resultado, setResultado] = useState<TesteValoresResultado | null>(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [validadeDias, setValidadeDias] = useState('')

  const canSee = canEdit || isAdmin || isSuperAdmin

  const load = useCallback(async () => {
    if (!candidate?.id || !canSee) return
    try {
      const list = await getTesteValoresConvites(candidate.id)
      setConvites(list)
      const respondido = list.find((c) => c.status === 'respondido')
      if (respondido) {
        setResultado(await getTesteValoresResultado(respondido.id))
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

  const ultimoConvite = convites[0]

  const statusInfo = (() => {
    if (!ultimoConvite)
      return { label: 'Não enviado', cls: 'bg-slate-100 text-slate-600 border-slate-300' }
    if (ultimoConvite.status === 'respondido')
      return { label: 'Respondido', cls: 'bg-emerald-50 text-emerald-700 border-emerald-300' }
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
            {ultimoConvite.respondido_em && (
              <div>Respondido em: {formatDateBR(ultimoConvite.respondido_em)}</div>
            )}
          </div>
        )}

        {canEdit && (
          <Button
            onClick={() => setDialogOpen(true)}
            className="bg-indigo-600 hover:bg-indigo-500 text-white"
            size="sm"
          >
            <Mail className="h-4 w-4 mr-2" />
            Enviar Teste de Valores
          </Button>
        )}

        {resultado && (
          <div className="space-y-4 pt-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Trophy className="h-4 w-4 text-amber-500" />
                Top 5 prioridades
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Leitura consultiva — o teste não é eliminatório (guia do RH, piloto v0.2).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {resultado.top5.map((r) => (
                <div
                  key={r.prioridade}
                  className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-center"
                >
                  <div className="text-[11px] text-slate-500">{r.posicao}º lugar</div>
                  <div className="font-bold text-slate-900 text-sm truncate" title={r.prioridade}>
                    {r.prioridade}
                  </div>
                  <div className="text-xs text-slate-600">
                    Saldo {r.saldo >= 0 ? `+${r.saldo}` : r.saldo}
                  </div>
                  <Badge className="mt-1 bg-indigo-600 text-white text-[10px]">
                    {r.classe || '—'}
                  </Badge>
                </div>
              ))}
            </div>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-1">
                Ranking completo (saldo por prioridade)
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200">
                      <th className="py-1.5 pr-3 font-semibold">#</th>
                      <th className="py-1.5 pr-3 font-semibold">Prioridade</th>
                      <th className="py-1.5 pr-3 font-semibold">Saldo</th>
                      <th className="py-1.5 font-semibold">Classe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.ranking.map((r) => (
                      <tr key={r.prioridade} className="border-b border-slate-100 last:border-0">
                        <td className="py-1.5 pr-3 text-slate-500">{r.posicao}</td>
                        <td className="py-1.5 pr-3 font-medium text-slate-800">{r.prioridade}</td>
                        <td className="py-1.5 pr-3 text-slate-700">
                          {r.saldo >= 0 ? `+${r.saldo}` : r.saldo}
                        </td>
                        <td className="py-1.5">
                          <Badge
                            variant="outline"
                            className={
                              r.classe === 'D'
                                ? 'bg-rose-50 text-rose-700 border-rose-300'
                                : r.classe === 'A'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                  : r.classe === 'B'
                                    ? 'bg-amber-50 text-amber-700 border-amber-300'
                                    : 'bg-slate-50 text-slate-600 border-slate-300'
                            }
                          >
                            {r.classe || '—'}
                          </Badge>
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
                  Tensões a investigar (classe D no Top 5)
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
