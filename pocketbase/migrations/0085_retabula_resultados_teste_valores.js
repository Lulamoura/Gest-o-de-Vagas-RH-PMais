// 0085 — Re-tabula resultados armazenados do Teste de Valores com o modelo
// CONFIRMADO pelo usuário Luiz: SALDO = (nº de MAIS) − (nº de MENOS) por
// prioridade; ranking decrescente; empates dividem a MESMA posição (a próxima
// posição salta de acordo); SEM classes A/B/C/D e SEM tensões (descartados).
// Não altera o conteúdo dos blocos — apenas recalcula resultado_json a partir
// das respostas brutas (respostas_json) já gravadas. Aditiva e idempotente.
migrate(
  (app) => {
    const itens = []
    const itensPorOrdem = {}
    try {
      const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
      for (const rec of itensRecs) {
        itensPorOrdem[rec.getInt('ordem')] = rec
        itens.push(rec)
      }
    } catch (_) {
      // coleção ainda não existe: nada a re-tabular
      return
    }

    const respostas = app.findRecordsByFilter('teste_valores_respostas', '', '-created', 500, 0)
    for (const resposta of respostas) {
      const brutas = resposta.get('respostas_json')
      if (!brutas || !brutas.length) continue

      // Validação mínima: bloco conhecido, letras válidas, MAIS != MENOS.
      const contagem = {} // prioridade -> { mais, menos }
      let valida = true
      for (const r of brutas) {
        const ordem = Number(r.ordem)
        const item = itensPorOrdem[ordem]
        if (!item) {
          valida = false
          break
        }
        const mais = String(r.mais || '').toUpperCase()
        const menos = String(r.menos || '').toUpperCase()
        if (
          ['A', 'B', 'C', 'D'].indexOf(mais) === -1 ||
          ['A', 'B', 'C', 'D'].indexOf(menos) === -1 ||
          mais === menos
        ) {
          valida = false
          break
        }
        const prioMais = item.getString('alt_' + mais.toLowerCase() + '_prioridade')
        const prioMenos = item.getString('alt_' + menos.toLowerCase() + '_prioridade')
        for (const par of [
          [prioMais, 'mais'],
          [prioMenos, 'menos'],
        ]) {
          if (!par[0]) continue
          if (!contagem[par[0]]) contagem[par[0]] = { mais: 0, menos: 0 }
          contagem[par[0]][par[1]] += 1
        }
      }
      if (!valida) continue

      const saldos = Object.keys(contagem).map((p) => ({
        prioridade: p,
        saldo: contagem[p].mais - contagem[p].menos,
      }))
      saldos.sort((a, b) => b.saldo - a.saldo)

      // Empates dividem a mesma posição (convenção de ranking padrão:
      // 1º, 2º, 2º, 4º...). Toda a lógica dentro do loop (restrição do JSVM).
      let posicaoAnterior = 0
      let posicaoAtual = 0
      let saldoAnterior = 0
      const ranking = []
      for (const s of saldos) {
        posicaoAtual += 1
        if (s.saldo !== saldoAnterior || posicaoAnterior === 0) {
          posicaoAnterior = posicaoAtual
          saldoAnterior = s.saldo
        }
        ranking.push({
          posicao: posicaoAnterior,
          prioridade: s.prioridade,
          saldo: s.saldo,
        })
      }

      resposta.set('resultado_json', {
        ranking: ranking,
        top5: ranking.filter((r) => r.posicao <= 5),
        tensoes: [],
      })
      app.save(resposta)
    }
  },
  (app) => {
    // Sem reversão: o resultado antigo (com classes e saldos +0) não volta.
  },
)
