// Serviço frontend do módulo "Teste de Valores Pessoais" (Mapa de Prioridades PMais).
import pb from '@/lib/pocketbase/client'
import type { TesteValoresConviteRecord } from '@/types'

export type TesteValoresRespostaBruta = { ordem: number; mais: string; menos: string }

export const getTesteValoresConvites = async (
  candidateId: string,
): Promise<TesteValoresConviteRecord[]> => {
  if (!candidateId) return []
  return await pb.collection('teste_valores_convites').getFullList({
    filter: `candidate_id = "${candidateId}"`,
    sort: '-created',
  })
}

export const sendTesteValoresInvite = async (
  candidateId: string,
  validadeDias?: number,
): Promise<{ success: boolean; token?: string; error?: string | null }> => {
  return await pb.send('/backend/v1/teste-valores/enviar', {
    method: 'POST',
    body: JSON.stringify({ candidate_id: candidateId, validade_dias: validadeDias || 0 }),
    headers: { 'Content-Type': 'application/json' },
  })
}

export type TesteValoresPublicPayload = {
  valido: boolean
  candidato: string
  status: string
  itens: { ordem: number; descricao: string; alternativas: { letra: string; texto: string }[] }[]
}

export const getTesteValoresPublico = async (token: string): Promise<TesteValoresPublicPayload> => {
  return await pb.send(`/backend/v1/teste-valores/publico/${encodeURIComponent(token)}`, {
    method: 'GET',
  })
}

export type TesteValoresRespostaPayload = { ordem: number; mais: string; menos: string }

export const submitTesteValores = async (
  token: string,
  respostas: TesteValoresRespostaPayload[],
): Promise<{ success: boolean }> => {
  return await pb.send(`/backend/v1/teste-valores/publico/${encodeURIComponent(token)}`, {
    method: 'POST',
    body: JSON.stringify({ respostas }),
    headers: { 'Content-Type': 'application/json' },
  })
}

export const getTesteValoresResultado = async (
  conviteId: string,
): Promise<TesteValoresResultado | null> => {
  try {
    const rec = await pb
      .collection('teste_valores_respostas')
      .getFirstListItem(`convite = "${conviteId}"`)
    // Normaliza o formato: a migração 0093 gravou resultado_json SEM a chave
    // "tensoes", e o formato antigo (pré-0092) não tinha "top5" — acessar
    // qualquer uma delas direto derrubava a renderização da ficha.
    const raw = (rec.resultado_json as Partial<TesteValoresResultado>) || null
    if (!raw) return null
    return {
      ranking: Array.isArray(raw.ranking) ? raw.ranking : [],
      top5: Array.isArray(raw.top5) ? raw.top5 : [],
      tensoes: Array.isArray(raw.tensoes) ? raw.tensoes : [],
    }
  } catch {
    return null
  }
}

export const getTesteValoresRespostasBrutas = async (
  conviteId: string,
): Promise<TesteValoresRespostaBruta[] | null> => {
  try {
    const rec = await pb
      .collection('teste_valores_respostas')
      .getFirstListItem(`convite = "${conviteId}"`)
    return (rec.respostas_json as TesteValoresRespostaBruta[]) || null
  } catch {
    return null
  }
}

export interface TesteValoresResultadoRankingItem {
  posicao: number
  prioridade: string
  saldo: number
}

export interface TesteValoresResultado {
  ranking: TesteValoresResultadoRankingItem[]
  top5: TesteValoresResultadoRankingItem[]
  tensoes: { prioridade: string; pergunta: string }[]
}
