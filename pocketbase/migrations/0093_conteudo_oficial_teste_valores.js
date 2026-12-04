// 0093 — Conteúdo OFICIAL do Teste de Valores (planilha oficial confirmada pelo Luiz).
// A 0092 semeou conteúdo INVENTADO (ex.: Bloco 1 "Reconhecimento/Estabilidade/
// Autonomia/Crescimento"; Bloco 19 "Autonomia" sem "decisória"). Esta migração
// corrige os 20 blocos com os valores reais e re-tabula TODAS as respostas já
// gravadas com a matriz nova.
//   - teste_valores_itens: alt_X_texto e alt_X_prioridade recebem o NOME do valor
//     (a prioridade de cada alternativa é o próprio nome — é o que a tabulação
//     agrupa e o que a ficha exibe). Bloco 19 TEM "Autonomia decisória".
//   - descricao (cabeçalho) NÃO é tocada — já está correta.
//   - teste_valores_matriz: garante uma linha por valor oficial e remove as
//     linhas provisórias ("Prioridade N" da 0083 e valores inventados da 0092)
//     — nada no sistema as lê mais.
//   - teste_valores_respostas: re-tabula TODAS as respostas existentes:
//     SALDO = MAIS − MENOS por valor; ranking decrescente; empates na MESMA
//     posição; Top 5; SEM classe A/B/C/D.
// Campos JSON: leitura sempre via getString + JSON.parse (record.get() devolve
// types.JsonRaw e não itera). Idempotente: recalcular é no-op lógico.
migrate(
  (app) => {
    // ---------------------------------------------- valores OFICIAIS por bloco
    // Ordem: alternativas A, B, C, D de cada bloco, conforme a planilha oficial.
    const BLOCOS = [
      [
        'Segurança e conformidade',
        'Autonomia decisória',
        'Flexibilidade prática',
        'Organização e planejamento',
      ], // 1
      ['Harmonia nas relações', 'Organização e planejamento', 'Foco no cliente', 'Estabilidade'], // 2
      ['Foco no cliente', 'Responsabilidade', 'Autonomia decisória', 'Velocidade de resposta'], // 3
      [
        'Responsabilidade',
        'Resultados sustentáveis',
        'Competição individual',
        'Segurança e conformidade',
      ], // 4
      ['Colaboração', 'Adaptabilidade', 'Retorno financeiro', 'Qualidade'], // 5
      [
        'Inovação e experimentação',
        'Reconhecimento e visibilidade',
        'Segurança e conformidade',
        'Respeito',
      ], // 6
      [
        'Disciplina e constância',
        'Harmonia nas relações',
        'Velocidade de resposta',
        'Adaptabilidade',
      ], // 7
      ['Qualidade', 'Estabilidade', 'Reconhecimento e visibilidade', 'Responsabilidade'], // 8
      ['Disciplina e constância', 'Respeito', 'Retorno financeiro', 'Flexibilidade prática'], // 9
      ['Resultados sustentáveis', 'Qualidade', 'Harmonia nas relações', 'Respeito'], // 10
      ['Retorno financeiro', 'Segurança e conformidade', 'Integridade', 'Foco no cliente'], // 11
      [
        'Inovação e experimentação',
        'Disciplina e constância',
        'Colaboração',
        'Resultados sustentáveis',
      ], // 12
      ['Adaptabilidade', 'Integridade', 'Organização e planejamento', 'Responsabilidade'], // 13
      ['Estabilidade', 'Velocidade de resposta', 'Colaboração', 'Flexibilidade prática'], // 14
      ['Qualidade', 'Autonomia decisória', 'Integridade', 'Disciplina e constância'], // 15
      ['Inovação e experimentação', 'Estabilidade', 'Competição individual', 'Integridade'], // 16
      ['Respeito', 'Colaboração', 'Organização e planejamento', 'Competição individual'], // 17
      ['Adaptabilidade', 'Foco no cliente', 'Flexibilidade prática', 'Inovação e experimentação'], // 18
      [
        'Reconhecimento e visibilidade',
        'Competição individual',
        'Harmonia nas relações',
        'Autonomia decisória',
      ], // 19
      [
        'Resultados sustentáveis',
        'Retorno financeiro',
        'Velocidade de resposta',
        'Reconhecimento e visibilidade',
      ], // 20
    ]
    const LETRAS = ['a', 'b', 'c', 'd']

    // Valores distintos, na ordem em que aparecem.
    const valoresOficiais = []
    for (const valores of BLOCOS) {
      for (const v of valores) {
        if (valoresOficiais.indexOf(v) === -1) valoresOficiais.push(v)
      }
    }

    // ------------------------------------------------------------- 1) itens
    const itens = app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 100, 0)
    let itensAtualizados = 0
    for (const rec of itens) {
      const ordem = rec.getInt('ordem')
      const valores = BLOCOS[ordem - 1]
      if (!valores) continue

      let precisa = false
      for (let k = 0; k < LETRAS.length; k++) {
        if (rec.getString('alt_' + LETRAS[k] + '_texto') !== valores[k]) precisa = true
      }
      if (!precisa) continue

      LETRAS.forEach((letra, k) => {
        rec.set('alt_' + letra + '_texto', valores[k])
        rec.set('alt_' + letra + '_prioridade', valores[k])
      })
      app.save(rec)
      itensAtualizados++
    }
    console.log('0093: blocos atualizados = ' + itensAtualizados)

    // ------------------------------------------------------------- 2) matriz
    // Remove linhas provisórias ("Prioridade N" e valores inventados da 0092)
    // e garante uma linha por valor oficial.
    const oficialSet = {}
    for (const v of valoresOficiais) oficialSet[v] = true

    const matrizExistentes = app.findRecordsByFilter('teste_valores_matriz', '', '', 200, 0)
    let matrizRemovidas = 0
    for (const rec of matrizExistentes) {
      const p = rec.getString('prioridade')
      if (!oficialSet[p]) {
        app.delete(rec)
        matrizRemovidas++
      }
    }

    const matrizCol = app.findCollectionByNameOrId('teste_valores_matriz')
    let matrizCriadas = 0
    for (const v of valoresOficiais) {
      let jaExiste = false
      try {
        app.findFirstRecordByData('teste_valores_matriz', 'prioridade', v)
        jaExiste = true
      } catch (_) {
        jaExiste = false
      }
      if (jaExiste) continue
      const rec = new Record(matrizCol)
      rec.set('prioridade', v)
      rec.set('pergunta_tensao', '')
      app.save(rec)
      matrizCriadas++
    }
    console.log('0093: matriz — removidas=' + matrizRemovidas + ' criadas=' + matrizCriadas)

    // ------------------------------------- 3) re-tabulação de TODAS as respostas
    const itensPorOrdem = {}
    for (const rec of itens) itensPorOrdem[rec.getInt('ordem')] = rec

    const respostas = app.findRecordsByFilter('teste_valores_respostas', '', '', 500, 0)
    let retabuladas = 0
    for (const resposta of respostas) {
      try {
        const brutas = JSON.parse(resposta.getString('respostas_json') || '[]')
        if (!Array.isArray(brutas)) continue

        const contagem = {} // valor -> { mais, menos }
        for (const r of brutas) {
          if (!r || typeof r !== 'object') continue
          const ordem = Number(r.ordem)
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

        const saldos = Object.keys(contagem).map((v) => ({
          prioridade: v,
          saldo: contagem[v].mais - contagem[v].menos,
        }))
        saldos.sort((a, b) => b.saldo - a.saldo)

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
        retabuladas++
      } catch (err) {
        console.log(
          '0093: falha ao re-tabular resposta ' + resposta.getString('id') + ': ' + String(err),
        )
      }
    }
    console.log('0093: respostas re-tabuladas = ' + retabuladas)
  },
  (app) => {
    // Sem reversão: o conteúdo provisório não é restaurado.
  },
)
