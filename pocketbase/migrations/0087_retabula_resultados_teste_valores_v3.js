// 0087 — Re-tabulação com normalização EXPLÍCITA do campo JSON: no JSVM o
// record.get() de um campo json pode devolver types.JsonRaw (não-array JS),
// então .length sai undefined e o loop salta o registro sem erro aparente.
// Aqui SEMPRE convertemos via getString + JSON.parse e logamos cada passo
// (console.log entra no stream "hooks" dos logs), para diagnosticar na hora.
// Regra de tabulação CONFIRMADA pelo usuário: SALDO = (nº de MAIS) − (nº de
// MENOS) por prioridade; ranking decrescente; empates na MESMA posição;
// SEM classes A/B/C/D e SEM tensões. Aditiva e idempotente.
migrate(
  (app) => {
    const parseBrutas = (raw) => {
      if (raw === null || raw === undefined) return null
      if (typeof raw === 'string' && raw.trim() !== '') {
        try {
          return JSON.parse(raw)
        } catch (e) {
          console.log('0087: parse falhou: ' + String(e))
          return null
        }
      }
      // JsonRaw/bytes: forçar para string e parsear
      try {
        return JSON.parse(String(raw))
      } catch (e) {
        console.log('0087: parse (não-string) falhou: ' + String(e))
        return null
      }
    }

    const itensPorOrdem = {}
    try {
      const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
      for (const rec of itensRecs) {
        itensPorOrdem[rec.getInt('ordem')] = rec
      }
    } catch (e) {
      console.log('0087: itens indisponíveis: ' + String(e))
      return
    }

    const respostas = app.findRecordsByFilter('teste_valores_respostas', '', '-created', 500, 0)
    console.log('0087: registros de resposta encontrados = ' + respostas.length)
    let atualizados = 0
    for (const resposta of respostas) {
      const raw = resposta.get('respostas_json')
      const brutas = parseBrutas(raw)
      if (!Array.isArray(brutas) || brutas.length === 0) {
        console.log(
          '0087: registro ' +
            resposta.id +
            ' sem respostas brutas parseáveis (tipo ' +
            typeof raw +
            ')',
        )
        continue
      }

      const contagem = {} // prioridade -> { mais, menos }
      let valida = true
      for (const r of brutas) {
        const ordem = Number(r.ordem)
        const item = itensPorOrdem[ordem]
        if (!item) {
          console.log('0087: bloco desconhecido ' + ordem + ' no registro ' + resposta.id)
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
          console.log('0087: alternativas inválidas no registro ' + resposta.id)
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
      atualizados += 1
      console.log(
        '0087: registro ' + resposta.id + ' re-tabulado (topo: ' + ranking[0].prioridade + ')',
      )
    }
    console.log('0087: total atualizado = ' + atualizados)
  },
  (app) => {
    // Sem reversão: o cálculo é determinístico a partir de respostas_json.
  },
)
