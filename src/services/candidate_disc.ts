// Serviço frontend do anexo "Relatório DISC" (ficha do candidato).
// A coleção candidate_disc_versions é FECHADA (todas as regras nulas): todo o
// acesso passa pelas rotas do hook candidate_disc_native.js, em
// /backend/v1/candidates/{candidateId}/vacancies/{vacancyId}/disc — o PDF é
// protegido e nunca público.
import pb from '@/lib/pocketbase/client'

export const MAX_DISC_PDF_BYTES = 10 * 1024 * 1024

export interface DiscVersion {
  version: number
  created: string
  size_bytes: number
}

export interface DiscState {
  latest: DiscVersion | null
  versions: DiscVersion[]
  next_before: number | null
}

export const discRoute = (candidateId: string, vacancyId: string) =>
  `/backend/v1/candidates/${encodeURIComponent(candidateId)}/vacancies/${encodeURIComponent(
    vacancyId,
  )}/disc`

// Lista as versões ativas do par candidato+vaga (a mais recente primeiro).
export const getDiscVersions = async (candidateId: string, vacancyId: string): Promise<DiscState> =>
  await pb.send(discRoute(candidateId, vacancyId), { method: 'GET' })

// Envia um único PDF (≤ 10 MB) como nova versão, atribuída à candidatura e à vaga.
export const uploadDiscPdf = async (
  candidateId: string,
  vacancyId: string,
  file: File,
): Promise<DiscVersion> => {
  if (file.type !== 'application/pdf' || !/\.pdf$/i.test(file.name))
    throw new Error('Selecione um arquivo PDF.')
  if (file.size > MAX_DISC_PDF_BYTES) throw new Error('Arquivo acima do limite de 10 MB.')
  const form = new FormData()
  form.append('pdf', file)
  return await pb.send(discRoute(candidateId, vacancyId) + '/upload', {
    method: 'POST',
    body: form,
  })
}

// Baixa a versão selecionada (binário PDF, attachment).
export const downloadDiscPdf = async (
  candidateId: string,
  vacancyId: string,
  version: number,
): Promise<Blob> => {
  const token = pb.authStore.token
  const res = await fetch(discRoute(candidateId, vacancyId) + '?version=' + version, {
    headers: token ? { Authorization: token } : undefined,
  })
  if (!res.ok) throw new Error('Falha ao consultar o relatório (' + res.status + ')')
  return await res.blob()
}

// Remove (oculta) a versão selecionada. Bytes retidos; a versão some das listas.
export const removeDiscVersion = async (
  candidateId: string,
  vacancyId: string,
  version: number,
): Promise<void> => {
  await pb.send(`${discRoute(candidateId, vacancyId)}/versions/${version}/remove`, {
    method: 'POST',
  })
}
