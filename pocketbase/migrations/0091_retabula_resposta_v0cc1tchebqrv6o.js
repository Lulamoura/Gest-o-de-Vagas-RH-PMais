// 0091 — Re-tabulação REAL do registro v0cc1tchebqrv6o (convite r29k6jauqaex087).
// Por que 0085–0090 não alteraram este registro: 0089/0090 foram gravadas por
// rodadas anteriores (ou com conteúdo que falhava silenciosamente dentro de
// try/catch, ou já marcadas como aplicadas, então o PocketBase não as
// re-executou). Esta migração NÃO usa try/catch: qualquer erro sobe e aparece
// no resultado do apply, e usa $app em todas as chamadas de leitura/escrita.
// Regra CONFIRMADA: SALDO = (nº de MAIS) − (nº de MENOS) por prioridade;
// ranking decrescente; empates na MESMA posição (1º, 2º, 2º, 4º...);
// SEM campo 'classe' e SEM pergunta_tensao/tensões.
// Idempotente e aditiva: só altera resultado_json do registro alvo.
migrate(
  (app) => {
    const itensPorOrdem = {}
    const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
    for (const rec of itensRecs) {
      itensPorOrdem[rec.getInt('ordem')] = rec
    }
    console.log('0091: itens carregados = ' + Object.keys(itensPorOrdem).length)

    const resposta = $app.findRecordById('teste_valores_respostas', 'v0cc1tchebqrv6o')
    const brutasRaw = resposta.getString('respostas_json')
    console.log('0091: respostas_json lida, tamanho = ' + brutasRaw.length)
    const brutas = JSON.parse(brutasRaw)
    if (!Array.isArray(brutas)) {
      throw new Error('0091: respostas_json não é array — abortando sem alterar')
    }
    console.log('0091: blocos parseados = ' + brutas.length)

    // Tabulação tolerante: bloco inválido é descartado, não invalida o todo
    // (mesma tolerância do hook teste_valores_public_api.js).
    const contagem = {} // prioridade -> { mais, menos }
    for (const r of brutas) {
      if (!r || typeof r !== 'object') continue
      const ordem = Number(r.ordem)
      if (isNaN(ordem)) continue
      const item = itensPorOrdem[ordem]
      if (!item) continue

      const mais = String(r.mais || '')
        .trim()
        .toUpperCase()
      const menos = String(r.menos || '')
        .trim()
        .toUpperCase()
      if (['A', 'B', 'C', 'D'].indexOf(mais) === -1) continue
      if (['A', 'B', 'C', 'D'].indexOf(menos) === -1) continue
      if (mais === menos) continue

      const prioMais = item.getString('alt_' + mais.toLowerCase() + '_prioridade')
      const prioMenos = item.getString('alt_' + menos.toLowerCase() + '_prioridade')
      if (prioMais) {
        if (!contagem[prioMais]) contagem[prioMais] = { mais: 0, menos: 0 }
        contagem[prioMais].mais += 1
      }
      if (prioMenos) {
        if (!contagem[prioMenos]) contagem[prioMenos] = { mais: 0, menos: 0 }
        contagem[prioMenos].menos += 1
      }
    }

    const prioridades = Object.keys(contagem)
    if (!prioridades.length) {
      throw new Error('0091: nenhum bloco tabulável — abortando sem alterar')
    }

    const saldos = prioridades.map((p) => ({
      prioridade: p,
      saldo: contagem[p].mais - contagem[p].menos,
    }))
    saldos.sort((a, b) => b.saldo - a.saldo)
    for (const s of saldos) {
      console.log('0091: ' + s.prioridade + ' saldo=' + s.saldo)
    }

    // Empates dividem a mesma posição (1º, 2º, 2º, 4º...).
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
    })
    $app.save(resposta)
    console.log('0091: registro v0cc1tchebqrv6o re-tabulado e salvo')
  },
  (app) => {
    // Sem reversão: o cálculo é determinístico a partir de respostas_json.
  },
)
