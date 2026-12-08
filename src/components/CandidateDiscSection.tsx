import { useCallback, useEffect, useRef, useState } from 'react'
import {
  downloadDiscPdf,
  getDiscVersions,
  removeDiscVersion,
  uploadDiscPdf,
  MAX_DISC_PDF_BYTES,
  type DiscState,
} from '@/services/candidate_disc'
import { CandidateRecord } from '@/types'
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
import { FileText, Upload, Download, Trash2 } from 'lucide-react'

interface Props {
  candidate: CandidateRecord
  canEdit: boolean
}

// Formata bytes de forma compacta (10 MB máx. ⇒ nunca passa de duas casas).
const formatBytes = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB'
  return bytes + ' B'
}

export function CandidateDiscSection({ candidate, canEdit }: Props) {
  const [state, setState] = useState<DiscState | null>(null)
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const vacancyId = candidate.vacancy_id || (candidate.expand?.vacancy_id?.id ?? '')

  const load = useCallback(async () => {
    if (!candidate?.id || !vacancyId) return
    try {
      const next = await getDiscVersions(candidate.id, vacancyId)
      setState(next)
      setSelectedVersion(next.versions[0]?.version ?? null)
    } catch {
      // silencioso: módulo novo, não deve derrubar a página
      setState(null)
      setSelectedVersion(null)
    } finally {
      setLoading(false)
    }
  }, [candidate?.id, vacancyId])

  useEffect(() => {
    load()
  }, [load])

  if (!candidate || loading) return null

  const versions = state?.versions ?? []
  const selected = versions.find((v) => v.version === selectedVersion) ?? null

  const handleFileChange = (next: File | null) => {
    setFile(next)
  }

  const handleUpload = async () => {
    if (!file || !candidate?.id || !vacancyId) return
    setBusy(true)
    try {
      await uploadDiscPdf(candidate.id, vacancyId, file)
      toast.success('Relatório DISC enviado como nova versão!')
      setFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      setUploadOpen(false)
      await load()
    } catch (err: any) {
      const detail =
        typeof err?.response?.message === 'string' && err.response.message
          ? err.response.message
          : err?.message
      toast.error(detail || 'Erro ao enviar o relatório DISC')
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async () => {
    if (!selected || !candidate?.id || !vacancyId) return
    setBusy(true)
    try {
      const blob = await downloadDiscPdf(candidate.id, vacancyId, selected.version)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        'relatorio-disc-' + (candidate.nome || candidate.id) + '-v' + selected.version + '.pdf'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast.success('Relatório DISC (v' + selected.version + ') baixado!')
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao consultar o relatório DISC')
    } finally {
      setBusy(false)
    }
  }

  const handleRemove = async () => {
    if (!selected || !candidate?.id || !vacancyId) return
    setBusy(true)
    try {
      await removeDiscVersion(candidate.id, vacancyId, selected.version)
      toast.success('Versão ' + selected.version + ' removida do Relatório DISC.')
      setRemoveOpen(false)
      await load()
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao remover a versão')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="border-slate-200 shadow-2xs">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FileText className="h-4 w-4 text-indigo-600" />
          <span>Relatório DISC</span>
          {versions.length > 0 && (
            <Badge
              variant="outline"
              className="ml-1 bg-indigo-50 text-indigo-700 border-indigo-300 text-xs font-semibold"
            >
              {versions.length} {versions.length === 1 ? 'versão' : 'versões'}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {canEdit && (
          <Button
            onClick={() => setUploadOpen(true)}
            className="bg-indigo-600 hover:bg-indigo-500 text-white"
            size="sm"
          >
            <Upload className="h-4 w-4 mr-2" />
            Enviar Relatório DISC (PDF, até 10 MB)
          </Button>
        )}

        {versions.length > 0 && (
          <div className="space-y-2">
            <div>
              <Label htmlFor="disc-versao-selecionada">Versão selecionada</Label>
              <select
                id="disc-versao-selecionada"
                value={selectedVersion ?? ''}
                onChange={(e) => setSelectedVersion(Number(e.target.value))}
                className="mt-1 w-full max-w-xs rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version} — {formatDateBR(v.created)} — {formatBytes(v.size_bytes)}
                  </option>
                ))}
              </select>
            </div>
            {selected && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={handleDownload}
                  disabled={busy}
                  size="sm"
                  className="border-slate-300 text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-4 w-4 mr-2" />
                  {busy ? 'Consultando...' : 'Consultar (baixar) PDF'}
                </Button>
                {canEdit && (
                  <Button
                    variant="outline"
                    onClick={() => setRemoveOpen(true)}
                    disabled={busy}
                    size="sm"
                    className="border-rose-200 text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Remover versão selecionada
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {versions.length === 0 && (
          <p className="text-xs text-slate-500">
            Nenhuma versão de Relatório DISC anexada a esta candidatura.
          </p>
        )}
      </CardContent>

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enviar Relatório DISC</DialogTitle>
            <DialogDescription>
              Um novo PDF (máximo 10 MB) será anexado à candidatura de {candidate?.nome} como nova
              versão, vinculada à vaga.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="disc-arquivo">Arquivo PDF (até 10 MB)</Label>
            <Input
              ref={fileInputRef}
              id="disc-arquivo"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            />
            {file && file.size > MAX_DISC_PDF_BYTES && (
              <p className="text-xs text-rose-700">
                Arquivo acima do limite de 10 MB — selecione um PDF menor.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleUpload}
              disabled={busy || !file || file.size > MAX_DISC_PDF_BYTES}
              className="bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {busy ? 'Enviando...' : 'Enviar PDF'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remover versão {selected?.version}</DialogTitle>
            <DialogDescription>
              A versão selecionada deixa de aparecer na ficha. Os demais módulos e as exclusões já
              permitidas no GV não são alterados.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleRemove}
              disabled={busy}
              className="bg-rose-600 hover:bg-rose-500 text-white"
            >
              {busy ? 'Removendo...' : 'Remover versão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
