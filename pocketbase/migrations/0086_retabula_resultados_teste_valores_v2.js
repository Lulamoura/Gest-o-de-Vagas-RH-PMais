// 0086 — Correção da 0085: em campos JSON do PocketBase via JSVM,
// record.get() pode devolver STRING; a 0085 iterava caracteres e pulava o
// registro (nenhuma linha era atualizada). Aqui fazemos parse defensivo
// (objeto, array ou string JSON) antes de iterar. Regra de tabulação igual:
// SALDO = (nº de MAIS) − (nº de MENOS) por prioridade; ranking decrescente;
// empates na MESMA posição; sem classes e sem tensões.
migrate(
  (app) => {
    const parseJson = (v) => {
      if (Array.isArray(v)) return v
      if (v && typeof v === 'object') return v
      if (typeof v === 'string' && v.trim() !== '') {
        try {
          const parsed = JSON.parse(v)
          return parsed
        } catch (_) {
          return null
        }
      }
      return null
    }

    const itensPorOrdem = {}
    try {
      const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
      for (const rec of itensRecs) {
        itensPorOrdem[rec.getInt('ordem')] = rec
      }
    } catch (_) {
      return
    }

    const respostas = app.findRecordsByFilter('teste_valores_respostas', '', '-created', 500, 0)
    for (const resposta of respostas) {
      const brutas = parseJson(resposta.get('respostas_json'))
      if (!brutas || !brutas.length) continue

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

      // Empates dividem a mesma posição (1º, 2º, 2º, 4º...). Lógica no loop (JSVM).
      let posicaoAnterior = 0
      let saldoAnterior = 0
      const ranking = []
      for (let i = 0; i < saldos.length; i++) {
        const posicaoSequencial = i + 1
        if (i === 0 || saldos[i].saldo !== saldoAnterior) {
          posicaoAnterior = posicaoSequencial
          saldoAnterior = saldos[i].saldo
        }
        ranking.push({
          posicao: posicaoAnterior,
          prioridade: saldos[i].prioridade,
          saldo: saldos[i].saldo,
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
    // Sem reversão: a 0085 é sobrescrita por esta (mesmo cálculo, parsing corrigido).
  },
)
