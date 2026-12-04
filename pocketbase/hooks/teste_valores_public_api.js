// Rota pública (sem login) do "Teste de Valores Pessoais": busca pelo token e
// gravação da resposta, com tabulação server-side pelo modelo CONFIRMADO:
// SALDO = (nº de MAIS) − (nº de MENOS) por valor; ranking decrescente;
// EMPATES dividem a MESMA posição (a próxima salta de acordo).
// Classe A/B/C/D e tensões foram DESCARTADOS — não são calculados nem exibidos.
// 100% aditivo. Toda a lógica fica DENTRO dos callbacks (restrição do JSVM).

// GET /backend/v1/teste-valores/publico/{token} — formulário do candidato
routerAdd('GET', '/backend/v1/teste-valores/publico/{token}', (e) => {
  const token = e.request.pathValue('token')

  let convite
  try {
    convite = $app.findFirstRecordByFilter('teste_valores_convites', 'token = {:token}', {
      token: token,
    })
  } catch (_) {
    return e.notFoundError('Convite não encontrado')
  }

  if (convite.getString('status') !== 'enviado') {
    return e.badRequestError('Este teste já foi respondido')
  }

  const validade = convite.getString('validade')
  if (validade && new Date(validade) < new Date()) {
    return e.badRequestError('Este link expirou')
  }

  let candidateNome = 'Candidato'
  try {
    candidateNome = $app
      .findRecordById('candidates', convite.getString('candidate_id'))
      .getString('nome')
  } catch (_) {}

  const itens = []
  try {
    const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
    for (const rec of itensRecs) {
      const alternativas = []
      for (const letra of ['a', 'b', 'c', 'd']) {
        const texto = rec.getString('alt_' + letra + '_texto')
        if (!texto) continue
        alternativas.push({ letra: letra.toUpperCase(), texto: texto })
      }
      itens.push({
        ordem: rec.getInt('ordem'),
        descricao: rec.getString('descricao'),
        alternativas: alternativas,
      })
    }
  } catch (err) {
    $app.logger().error('teste_valores GET: erro ao buscar itens', 'error', String(err))
  }

  return e.json(200, {
    valido: true,
    candidato: candidateNome,
    status: convite.getString('status'),
    itens: itens,
  })
})

// POST /backend/v1/teste-valores/publico/{token} — grava a resposta, tabula e invalida o token
routerAdd('POST', '/backend/v1/teste-valores/publico/{token}', (e) => {
  const token = e.request.pathValue('token')
  const body = e.requestInfo().body || {}

  let convite
  try {
    convite = $app.findFirstRecordByFilter('teste_valores_convites', 'token = {:token}', {
      token: token,
    })
  } catch (_) {
    return e.notFoundError('Convite não encontrado')
  }

  if (convite.getString('status') !== 'enviado') {
    return e.badRequestError('Este teste já foi respondido')
  }

  const validade = convite.getString('validade')
  if (validade && new Date(validade) < new Date()) {
    return e.badRequestError('Este link expirou')
  }

  const respostas = body.respostas // [{ordem, mais: "A", menos: "B"}]
  if (!Array.isArray(respostas) || respostas.length === 0) {
    return e.badRequestError('Respostas inválidas')
  }

  const itens = []
  const itensPorOrdem = {}
  try {
    const itensRecs = $app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 500, 0)
    for (const rec of itensRecs) {
      itensPorOrdem[rec.getInt('ordem')] = rec
      itens.push(rec)
    }
  } catch (err) {
    $app.logger().error('teste_valores POST: erro ao buscar itens', 'error', String(err))
    return e.badRequestError('Erro interno ao buscar itens do teste')
  }

  // Valida: todos os blocos, MAIS != MENOS, letras válidas. Conta MAIS e MENOS por prioridade.
  const contagemPorPrioridade = {} // prioridade -> { mais: n, menos: n }

  for (const r of respostas) {
    const ordem = Number(r.ordem)
    const item = itensPorOrdem[ordem]
    if (!item) return e.badRequestError('Bloco desconhecido: ' + ordem)

    const mais = String(r.mais || '').toUpperCase()
    const menos = String(r.menos || '').toUpperCase()
    if (['A', 'B', 'C', 'D'].indexOf(mais) === -1 || ['A', 'B', 'C', 'D'].indexOf(menos) === -1) {
      return e.badRequestError('Alternativa inválida no bloco ' + ordem)
    }
    if (mais === menos) {
      return e.badRequestError('MAIS e MENOS não podem ser a mesma alternativa no bloco ' + ordem)
    }

    const prioMais = item.getString('alt_' + mais.toLowerCase() + '_prioridade')
    const prioMenos = item.getString('alt_' + menos.toLowerCase() + '_prioridade')
    for (const par of [
      [prioMais, 'mais'],
      [prioMenos, 'menos'],
    ]) {
      if (!par[0]) continue
      if (!contagemPorPrioridade[par[0]]) contagemPorPrioridade[par[0]] = { mais: 0, menos: 0 }
      contagemPorPrioridade[par[0]][par[1]] += 1
    }
  }

  // SALDO = MAIS − MENOS; ranking decrescente; empates na MESMA posição.
  const saldos = Object.keys(contagemPorPrioridade)
    .map((p) => ({
      prioridade: p,
      saldo: contagemPorPrioridade[p].mais - contagemPorPrioridade[p].menos,
    }))
    .sort((a, b) => b.saldo - a.saldo)

  const ranking = []
  let posicaoAnterior = 0
  let saldoAnterior = 0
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

  const top5 = ranking.filter((r) => r.posicao <= 5)

  const respostasCol = $app.findCollectionByNameOrId('teste_valores_respostas')
  const respostaRec = new Record(respostasCol)
  respostaRec.set('convite', convite.id)
  respostaRec.set('respostas_json', respostas)
  respostaRec.set('resultado_json', {
    ranking: ranking,
    top5: top5,
    tensoes: [],
  })
  $app.save(respostaRec)

  convite.set('status', 'respondido')
  convite.set(
    'respondido_em',
    new Date().toISOString().replace('T', ' ').substring(0, 19) + '.000Z',
  )
  $app.save(convite)

  return e.json(200, { success: true })
})
