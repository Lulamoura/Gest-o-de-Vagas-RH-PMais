// 0089 — Re-tabulação definitiva do registro de resposta v0cc1tchebqrv6o.
// Causa raiz: a migração 0088 filtra respostas cujo convite tenha status
// 'respondido' — o convite r29k6jauqaex087 tem status 'respondido', mas o
// JSON de respostas contém ordens fora de 1..20 e alternativas inválidas
// ('' e a mesma letra em MAIS e MENOS), o que marcava o registro como
// inválido (`valida = false`) e o pulava — ele nunca foi re-tabulado.
//
// A mesma tolerância de parsing do hook novo (teste_valores_public_api.js)
// é aplicada aqui:
//   - blocos com mais/menos ausentes, vazios ou iguais são descartados
//     (não invalidam o registro inteiro);
//   - ordens fora de 1..20 são descartadas;
//   - cada bloco válido mapeia a letra da alternativa para a prioridade do
//     item correspondente; SALDO = (nº de MAIS) − (nº de MENOS) por
//     prioridade;
//   - ranking decrescente por saldo; empates dividem a MESMA posição
//     (1º, 2º, 2º, 4º...);
//   - SEM campo 'classe' e SEM 'pergunta_tensao' / tensões.
// Idempotente: pode rodar quantas vezes for preciso. Aditiva: só altera
// resultado_json do registro alvo, nada de schema, nada de outras coleções.
migrate(
  (app) => {
    // 1. Itens por ordem (1..20), para mapear letra -> prioridade.
    const itensPorOrdem = {}
    try {
      const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
      for (const rec of itensRecs) {
        itensPorOrdem[rec.getInt('ordem')] = rec
      }
    } catch (_) {
      // Sem itens, não há mapeamento: sai sem alterar nada.
      return
    }

    // 2. Lê o registro alvo e extrai o JSON de respostas brutAS.
    let resposta
    try {
      resposta = app.findRecordById('teste_valores_respostas', 'v0cc1tchebqrv6o')
    } catch (_) {
      return // registro não existe nesta cópia — nada a fazer
    }

    const brutasRaw = resposta.getString('respostas_json')
    let brutas
    try {
      const parsed = JSON.parse(brutasRaw)
      brutas = Array.isArray(parsed) ? parsed : []
    } catch (_) {
      return // JSON de respostas não parseável — não inventa resultado
    }

    // 3. Tabula com a mesma tolerância do hook (leitura tolerante, não
    //    validação dura como na 0088).
    const contagem = {} // prioridade -> { mais: n, menos: n }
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
      if (!prioMais && !prioMenos) continue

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
    if (!prioridades.length) return // nada tabulável — não inventa ranking

    const saldos = prioridades.map((p) => ({
      prioridade: p,
      saldo: contagem[p].mais - contagem[p].menos,
    }))
    saldos.sort((a, b) => b.saldo - a.saldo)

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
  },
  (app) => {
    // Sem reversão: o cálculo é determinístico a partir de respostas_json.
  },
)
