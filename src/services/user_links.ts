// Gestão de Usuários — bloqueio de exclusão de usuários com vínculos.
// Consulta a rota custom do hook conditional_user_delete.js:
// GET /backend/v1/users/{id}/links — rotas custom neste projeto vivem SEM o
// prefixo /api (chamadas via pb.send / pb.buildURL).
import pb from '@/lib/pocketbase/client'

export interface UserLinkItem {
  collection: string
  field: string
  label: string
  total: number
}

export interface UserLinksResponse {
  userId: string
  links: UserLinkItem[]
  canDelete: boolean
}

export const getUserLinks = async (userId: string): Promise<UserLinksResponse> =>
  await pb.send('/backend/v1/users/' + encodeURIComponent(userId) + '/links', { method: 'GET' })

// Monta o texto do tooltip: lista os vínculos encontrados e sugere desativação.
export const buildUserLinksTooltip = (links: UserLinkItem[]): string => {
  const lista = links.map((l) => `${l.label} (${l.total})`).join(', ')
  return `Este usuário possui vínculos no sistema (${lista}). Desative o usuário em vez de excluí-lo.`
}
