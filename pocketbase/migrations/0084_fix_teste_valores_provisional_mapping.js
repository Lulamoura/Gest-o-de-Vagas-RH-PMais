// 0084 — Corrige a tabulação do seed PROVISÓRIO do Teste de Valores (0083).
// Causa: o seed atribuía a MESMA prioridade às quatro alternativas de cada
// bloco, então MAIS e MENOS se anulavam e todos os saldos davam +0.
// Aqui cada alternativa de um bloco passa a apontar para uma prioridade
// distinta. Só mexe em blocos ainda marcados como provisórios: quando o
// conteúdo real (guia, planilha, formulário) for semeado, esta migração não
// sobrescreve nada. Aditiva e idempotente; não altera coleções nem layout.
migrate(
  (app) => {
    const itens = app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 100, 0)
    for (const rec of itens) {
      const descricao = rec.getString('descricao') || ''
      if (descricao.indexOf('provisório') === -1) continue

      const ordem = rec.getInt('ordem')
      const letras = ['a', 'b', 'c', 'd']
      letras.forEach((letra, k) => {
        const prio = ((ordem - 1 + k) % 20) + 1
        rec.set('alt_' + letra + '_prioridade', 'Prioridade ' + prio)
      })
      app.save(rec)
    }
  },
  (app) => {
    // Sem reversão: o seed provisório original não é restaurado.
  },
)
