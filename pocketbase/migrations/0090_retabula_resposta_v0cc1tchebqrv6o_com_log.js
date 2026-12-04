// 0090 — Re-tabulação do registro v0cc1tchebqrv6o (convite r29k6jauqaex087)
// com LOG COMPLETO em cada etapa, para diagnosticar por que a 0089 não
// alterou o registro. Mesma lógica CONFIRMADA: SALDO = (nº de MAIS) −
// (nº de MENOS) por prioridade; ranking decrescente; empates na MESMA
// posição; SEM campo 'classe' e SEM tensões. Idempotente e aditiva.
migrate(
  (app) => {
    console.log('0090: início da re-tabulação do registro v0cc1tchebqrv6o')

    // 1. Itens por ordem (1..20).
    const itensPorOrdem = {}
    let itensCount = 0
    try {
      const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
      for (const rec of itensRecs) {
        itensPorOrdem[rec.getInt('ordem')] = rec
        itensCount += 1
      }
    } catch (e) {
      console.log('0090: ERRO ao buscar itens: ' + String(e))
      return
    }
    console.log('0090: itens carregados = ' + itensCount)

    // 2. Registro alvo.
    let resposta
    try {
      resposta = app.findRecordById('teste_valores_respostas', 'v0cc1tchebqrv6o')
    } catch (e) {
      console.log('0090: ERRO ao buscar registro alvo: ' + String(e))
      return
    }
    console.log('0090: registro encontrado, convite = ' + resposta.getString('convite'))

    const brutasRaw = resposta.getString('respostas_json')
    console.log(
      '0090: respostas_json (primeiros 200 chars) = ' + brutasRaw.substring(0, 200),
    )

    let brutas
    try {
      const parsed = JSON.parse(brutasRaw)
      brutas = Array.isArray(parsed) ? parsed : null
    } catch (e) {
      console.log('0090: ERRO ao parsear respostas_json: ' + String(e))
      return
    }
    if (!brutas) {
      console.log('0090: respostas_json não é array após parse')
      return
    }
    console.log('0090: blocos parseados = ' + brutas.length)

    // 3. Tabula com tolerância (mesma do hook novo).
    const contagem = {} // prioridade -> { mais, menos }
    let blocosValidos = 0
    let blocosDescartados = 0
    for (const r of brutas) {
      if (!r || typeof r !== 'object') {
        blocosDescartados += 1
        continue
      }
      const ordem = Number(r.ordem)
      if (isNaN(ordem)) {
        blocosDescartados += 1
        console.log('0090: bloco com ordem inválida descartado')
        continue
      }
      const item = itensPorOrdem[ordem]
      if (!item) {
        blocosDescartados += 1
        console.log('0090: bloco ' + ordem + ' sem item correspondente')
        continue
      }

      const mais = String(r.mais || '').trim().toUpperCase()
      const menos = String(r.menos || '').trim().toUpperCase()
      if (
        ['A', 'B', 'C', 'D'].indexOf(mais) === -1 ||
        ['A', 'B', 'C', 'D'].indexOf(menos) === -1 ||
        mais === menos
      ) {
        blocosDescartados += 1
        console.log(
          '0090: bloco ' +
            ordem +
            ' descartado (mais="' +
            mais +
            '", menos="' +
            menos +
            '")',
        )
        continue
      }

      const prioMais = item.getString('alt_' + mais.toLowerCase() + '_prioridade')
      const prioMenos = item.getString('alt_' + menos.toLowerCase() + '_prioridade')
      console.log(
        '0090: bloco ' +
          ordem +
          ' mais=' +
          mais +
          '->' +
          prioMais +
          ' | menos=' +
          menos +
          '->' +
          prioMenos,
      )
      if (!prioMais && !prioMenos) {
        blocosDescartados += 1
        continue
      }

      if (prioMais) {
        if (!contagem[prioMais]) contagem[prioMais] = { mais: 0, menos: 0 }
        contagem[prioMais].mais += 1
      }
      if (prioMenos) {
        if (!contagem[prioMenos]) contagem[prioMenos] = { mais: 0, menos: 0 }
        contagem[prioMenos].menos += 1
      }
      blocosValidos += 1
    }
    console.log(
      '0090: blocos válidos = ' + blocosValidos + ', descartados = ' + blocosDescartados,
    )

    const prioridades = Object.keys(contagem)
    console.log('0090: prioridades distintas = ' + prioridades.length)
    if (!prioridades.length) {
      console.log('0090: nada tabulável — saindo sem alterar o registro')
      return
    }

    const saldos = prioridades.map((p) => ({
      prioridade: p,
      saldo: contagem[p].mais - contagem[p].menos,
    }))
    saldos.sort((a, b) => b.saldo - a.saldo)
    for (const s of saldos) {
      console.log('0090: ' + s.prioridade + ' saldo=' + s.saldo)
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
    app.save(resposta)
    console.log('0090: registro v0cc1tchebqrv6o SALVO com novo resultado_json')
  },
  (app) => {
    // Sem reversão: o cálculo é determinístico a partir de respostas_json.
  },
)
