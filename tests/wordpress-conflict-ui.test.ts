import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '..')

describe('conflito de vaga WordPress no GV', () => {
  it('mostra somente o número da vaga, sem oferecer acesso administrativo', () => {
    const source = fs.readFileSync(path.join(root, 'src/pages/RequisitionDetail.tsx'), 'utf8')

    expect(source).toContain('Vaga WordPress nº')
    expect(source).not.toContain('Abrir vaga existente')
    expect(source).not.toContain('/wp-admin/post.php')
    expect(source).not.toContain('Não tente criar outro rascunho')
  })
})
