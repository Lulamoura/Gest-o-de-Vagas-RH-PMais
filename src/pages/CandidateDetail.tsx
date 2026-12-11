import { useState, useEffect } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import {
  getCandidate,
  updateCandidate,
  sendComplementDataRequest,
  sendDisqualificationNotice,
} from '@/services/candidates'
import {
  getCandidateReturningProcesses,
  type ReturningCandidateItem,
} from '@/services/candidate_returning'
import { getEmailLogsForCandidate, hasEmailBeenSent } from '@/services/candidate_email_logs'
import { getClinicas } from '@/services/clinicas'
import { CandidateRecord, CandidateEmailLogRecord, ClinicaRecord } from '@/types'
import { useAuth } from '@/hooks/use-auth'
import { useRealtime } from '@/hooks/use-realtime'
import { CandidateLegalConsultation } from '@/components/CandidateLegalConsultation'
import { ExamReferralModal } from '@/components/ExamReferralModal'
import { CandidateTesteValoresSection } from '@/components/CandidateTesteValoresSection'
import { CandidateDiscSection } from '@/components/CandidateDiscSection'
import { CandidateInterviewSection } from '@/components/CandidateInterviewSection'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatCurrency, getCandidateStatusBadgeClass, formatDateBR } from '@/lib/status-utils'
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  CreditCard,
  Briefcase,
  Check,
  Stethoscope,
  History,
  Building2,
  Calendar,
} from 'lucide-react'
import { StarRating } from '@/components/StarRating'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'

export default function CandidateDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const fromVacancyId = (location.state as { fromVacancy?: string } | null)?.fromVacancy
  const { isAdmin, isSuperAdmin } = useAuth()
  const canEdit = isAdmin || isSuperAdmin

  const [candidate, setCandidate] = useState<CandidateRecord | null>(null)
  const [emailLogs, setEmailLogs] = useState<CandidateEmailLogRecord[]>([])
  const [clinicas, setClinicas] = useState<ClinicaRecord[]>([])
  const [returningProcesses, setReturningProcesses] = useState<ReturningCandidateItem[]>([])
  const [loading, setLoading] = useState(true)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [sendingDisqual, setSendingDisqual] = useState(false)
  const [examReferralOpen, setExamReferralOpen] = useState(false)
  const [observacao, setObservacao] = useState('')
  const [savingObs, setSavingObs] = useState(false)

  const loadData = async () => {
    if (!id) return
    try {
      const [data, logs, clinics] = await Promise.all([
        getCandidate(id),
        getEmailLogsForCandidate(id),
        getClinicas(),
      ])
      setCandidate(data)
      setObservacao(data.observacao || '')
      setEmailLogs(logs)
      setClinicas(clinics)

      if (data.cpf || data.email) {
        getCandidateReturningProcesses({
          candidateId: data.id,
          cpf: data.cpf,
          email: data.email,
        })
          .then(setReturningProcesses)
          .catch(() => setReturningProcesses([]))
      } else {
        setReturningProcesses([])
      }
    } catch {
      toast.error('Erro ao carregar candidato')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [id])

  useRealtime('candidates', () => loadData())
  useRealtime('candidate_email_log', () => {
    if (id)
      getEmailLogsForCandidate(id)
        .then(setEmailLogs)
        .catch(() => {})
  })
  useRealtime('candidato_consultas_juridicas', () => loadData())

  const handleSendEmail = async () => {
    if (!candidate) return
    setSendingEmail(true)
    try {
      await sendComplementDataRequest(candidate.id)
      toast.success('E-mail de solicitação de dados enviado!')
      const logs = await getEmailLogsForCandidate(candidate.id)
      setEmailLogs(logs)
    } catch {
      toast.error('Erro ao enviar e-mail')
    } finally {
      setSendingEmail(false)
    }
  }

  const handleSendDisqualification = async () => {
    if (!candidate) return
    setSendingDisqual(true)
    try {
      await sendDisqualificationNotice(candidate.id)
      toast.success('Aviso enviado com sucesso!')
      const logs = await getEmailLogsForCandidate(candidate.id)
      setEmailLogs(logs)
    } catch {
      toast.error('Erro ao enviar e-mail')
    } finally {
      setSendingDisqual(false)
    }
  }

  const handleSaveObservacao = async () => {
    if (!candidate) return
    setSavingObs(true)
    try {
      const updated = await updateCandidate(candidate.id, { observacao })
      setCandidate(updated)
      setObservacao(updated.observacao || '')
      toast.success('Observações salvas com sucesso!')
    } catch {
      toast.error('Erro ao salvar observações')
    } finally {
      setSavingObs(false)
    }
  }

  if (loading || !candidate) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600" />
      </div>
    )
  }

  const vacancy = candidate.expand?.vacancy_id
  const totalCost =
    (candidate.custo_consultas || 0) +
    (candidate.custo_exames || 0) +
    (candidate.custo_testes || 0) +
    (candidate.custo_extras || 0)

  const showComplementBtn = canEdit && candidate.status_candidato === 'Análise do gestor'
  const showExamBtn = canEdit && candidate.status_candidato === 'Documentação e exame'
  const showDisqualBtn =
    canEdit &&
    (candidate.status_candidato === 'Desclassificado' || candidate.status_candidato === 'Em banco')

  return (
    <div className="space-y-6">
      <Button
        variant="ghost"
        onClick={() => navigate(fromVacancyId ? `/vagas/${fromVacancyId}` : '/candidatos')}
        className="text-slate-600 self-start"
      >
        <ArrowLeft className="h-4 w-4 mr-2" />
        {fromVacancyId ? 'Voltar para a Vaga' : 'Voltar para Candidatos'}
      </Button>

      <Card className="border-slate-200 shadow-2xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-xl font-bold text-slate-900">{candidate.nome}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">{candidate.email || '—'}</span>
            </div>
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">{candidate.telefone || '—'}</span>
            </div>
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">{candidate.cpf || '—'}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">
                {[candidate.cidade, candidate.bairro].filter(Boolean).join(' - ') || '—'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">
                {vacancy?.expand?.cargo?.nome || vacancy?.expand?.cliente?.nome || '—'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">{candidate.expand?.tipo_vaga?.nome || '—'}</span>
            </div>
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-slate-400" />
              <span className="text-slate-700">{candidate.expand?.tipo_contrato?.nome || '—'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-semibold">O.E — Ordem de execução:</span>
              <span className="text-slate-700">{candidate.ordem_execucao?.trim() || '—'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-semibold">Custo exames:</span>
              <span className="text-slate-700 font-bold">
                {formatCurrency(candidate.custo_exames || 0)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-semibold">Custo total:</span>
              <span className="text-slate-700 font-bold">{formatCurrency(totalCost)}</span>
            </div>
            <div className="flex items-center gap-2 col-span-2 md:col-span-3">
              <span className="text-slate-400 font-semibold">Dados de Substituição:</span>
              <span className="text-slate-700 whitespace-pre-wrap">
                {candidate.dados_substituicao || '—'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
            <Badge
              variant="outline"
              className={getCandidateStatusBadgeClass(candidate.status_candidato)}
            >
              {candidate.status_candidato}
            </Badge>
            {candidate.rank != null && <StarRating value={candidate.rank} readOnly size={14} />}
          </div>

          {(showComplementBtn || showExamBtn || showDisqualBtn) && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              {showComplementBtn && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSendEmail}
                  disabled={sendingEmail || !candidate.email}
                  className="w-full border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                  title={!candidate.email ? 'Candidato não possui e-mail cadastrado' : ''}
                >
                  <Mail className="h-4 w-4 mr-2" />
                  {sendingEmail ? 'Enviando...' : 'Solicitar dados complementares'}
                  {hasEmailBeenSent(emailLogs, 'complement_data') && (
                    <Check className="h-4 w-4 ml-2 text-emerald-600" />
                  )}
                </Button>
              )}
              {showExamBtn && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setExamReferralOpen(true)}
                  disabled={!candidate.email}
                  className="w-full border-purple-200 text-purple-700 hover:bg-purple-50"
                  title={!candidate.email ? 'Candidato não possui e-mail cadastrado' : ''}
                >
                  <Stethoscope className="h-4 w-4 mr-2" />
                  Enviar Informações para Exames
                  {hasEmailBeenSent(emailLogs, 'encaminhamento_exames') && (
                    <Check className="h-4 w-4 ml-2 text-emerald-600" />
                  )}
                </Button>
              )}
              {showDisqualBtn && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSendDisqualification}
                  disabled={sendingDisqual || !candidate.email}
                  className="w-full border-amber-200 text-amber-700 hover:bg-amber-50"
                  title={!candidate.email ? 'Candidato não possui e-mail cadastrado' : ''}
                >
                  <Mail className="h-4 w-4 mr-2" />
                  {sendingDisqual ? 'Enviando...' : 'Aviso de Desclassificação/Banco'}
                  {hasEmailBeenSent(emailLogs, 'disqualification') && (
                    <Check className="h-4 w-4 ml-2 text-emerald-600" />
                  )}
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {returningProcesses.length > 0 && (
        <Card className="border-slate-200 shadow-2xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <History className="h-4 w-4 text-amber-600" />
              <span>Histórico de Processos Anteriores</span>
              <Badge
                variant="outline"
                className="ml-1 bg-amber-50 text-amber-800 border-amber-300 text-xs font-semibold"
              >
                {returningProcesses.length}{' '}
                {returningProcesses.length === 1 ? 'processo anterior' : 'processos anteriores'}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {returningProcesses.map((proc) => (
                <div
                  key={proc.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 text-sm">
                        {proc.cargo || proc.vacancy || 'Vaga não especificada'}
                      </div>
                      {proc.cliente && (
                        <div className="flex items-center gap-1 text-slate-500 mt-0.5">
                          <Building2 className="h-3 w-3 text-slate-400" />
                          <span>{proc.cliente}</span>
                        </div>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className={getCandidateStatusBadgeClass(proc.status_candidato as any)}
                    >
                      {proc.status_candidato}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-slate-500 border-t border-slate-200/60 text-[11px]">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3 text-slate-400" />
                      Data de inscrição: {formatDateBR(proc.created)}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/candidatos/${proc.id}`)}
                      className="text-indigo-600 hover:text-indigo-800 hover:underline font-medium"
                    >
                      Ver cadastro
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {canEdit && (
        <Card className="border-slate-200 shadow-2xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-bold text-slate-900">Observações</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Adicione observações sobre o candidato..."
              rows={4}
            />
            <Button
              onClick={handleSaveObservacao}
              disabled={savingObs}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {savingObs ? 'Salvando...' : 'Salvar Observações'}
            </Button>
          </CardContent>
        </Card>
      )}

      <CandidateLegalConsultation
        candidateId={candidate.id}
        cpf={candidate.cpf}
        nome={candidate.nome}
        canConsult={canEdit}
      />

      <CandidateTesteValoresSection candidate={candidate} canEdit={canEdit} />

      <CandidateDiscSection candidate={candidate} canEdit={canEdit} />
      {candidate.id === id && (
        <CandidateInterviewSection candidateId={candidate.id} vacancyId={candidate.vacancy_id} />
      )}

      <ExamReferralModal
        open={examReferralOpen}
        onOpenChange={setExamReferralOpen}
        candidate={candidate}
        clinicas={clinicas}
        onSuccess={loadData}
      />
    </div>
  )
}
