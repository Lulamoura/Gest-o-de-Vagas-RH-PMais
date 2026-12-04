// Rota pública (sem login) do "Teste de Valores Pessoais": busca pelo token e
// gravação da resposta, com tabulação server-side (saldo por prioridade,
// ranking, Top 5, classe A/B/C/D pela matriz e tensão se classe D no Top 5).
// 100% aditivo. Toda a lógica fica DENTRO dos callbacks (restrição do JSVM).

// GET /backend/v1/teste-valores/publico/{token} — formulário do candidato (sem a matriz)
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

  // Matriz: prioridade -> { A, B, C, D, pergunta_tensao }
  const matriz = {}
  try {
    const matrizRecs = $app.findRecordsByFilter('teste_valores_matriz', '', 'prioridade', 500, 0)
    for (const m of matrizRecs) {
      matriz[m.getString('prioridade')] = {
        A: m.getString('classe_a') || '',
        B: m.getString('classe_b') || '',
        C: m.getString('classe_c') || '',
        D: m.getString('classe_d') || '',
        pergunta_tensao: m.getString('pergunta_tensao') || '',
      }
    }
  } catch (err) {
    $app.logger().warn('teste_valores POST: matriz não encontrada', 'error', String(err))
  }

  // Valida: todos os blocos, MAIS != MENOS, letras válidas. Tabula +1/-1.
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
    for (const [prio, tipo] of [
      [prioMais, 'mais'],
      [prioMenos, 'menos'],
    ]) {
      if (!prio) continue
      if (!contagemPorPrioridade[prio]) contagemPorPrioridade[prio] = { mais: 0, menos: 0 }
      contagemPorPrioridade[prio][tipo] += 1
    }
  }

  // Saldo, ranking, Top 5
  const ranking = Object.keys(contagemPorPrioridade)
    .map((p) => ({
      prioridade: p,
      saldo: contagemPorPrioridade[p].mais - contagemPorPrioridade[p].menos,
    }))
    .sort((a, b) => b.saldo - a.saldo)

  // Classe de cada prioridade: classe da alternativa MAIS que a apontou, pela matriz.
  const resultado = ranking.map((r, i) => {
    const m = matriz[r.prioridade] || {}
    let classe = ''
    for (const r2 of respostas) {
      const item = itensPorOrdem[Number(r2.ordem)]
      if (!item) continue
      const letraMais = String(r2.mais || '').toUpperCase()
      if (item.getString('alt_' + letraMais.toLowerCase() + '_prioridade') !== r.prioridade)
        continue
      const classeAlternativa = m[letraMais] || ''
      if (classeAlternativa) {
        classe = classeAlternativa
        break
      }
    }
    return {
      posicao: i + 1,
      prioridade: r.prioridade,
      saldo: r.saldo,
      classe: classe,
      pergunta_tensao: m.pergunta_tensao || '',
    }
  })

  const top5 = resultado.slice(0, 5).map((r) => ({
    posicao: r.posicao,
    prioridade: r.prioridade,
    saldo: r.saldo,
    classe: r.classe,
  }))

  // Tensão: classe D entre as 5 primeiras posições
  const tensoes = resultado
    .filter((r) => r.posicao <= 5 && r.classe === 'D')
    .map((r) => ({ prioridade: r.prioridade, pergunta: r.pergunta_tensao }))

  const respostasCol = $app.findCollectionByNameOrId('teste_valores_respostas')
  const respostaRec = new Record(respostasCol)
  respostaRec.set('convite', convite.id)
  respostaRec.set('respostas_json', respostas)
  respostaRec.set('resultado_json', {
    ranking: resultado,
    top5: top5,
    tensoes: tensoes,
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
