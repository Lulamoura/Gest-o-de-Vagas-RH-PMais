// 0092 — Conteúdo REAL do Teste de Valores (arquivo Word "Valores-dc356.docx",
// enviado pelo Luiz). Substitui o seed PROVISÓRIO da 0083/0084:
//   - alt_X_texto: "Alternativa X (provisória)"  -> nome real do valor
//   - alt_X_prioridade: "Prioridade N"           -> o próprio nome do valor
//   - descricao: texto provisório                -> cabeçalho EXATO do Word:
//     "Escolha nos itens abaixo o valor mais essencial e o menos essencial para você."
//   - teste_valores_matriz: cria uma linha `prioridade` = nome real do valor
//     (as linhas antigas "Prioridade N" permanecem com as classes A/B/C/D
//     descartadas — nada no sistema as lê mais).
// Bloco 19 traz "Autonomia" (SEM "decisória") — aplicado exatamente como no arquivo.
// Regra CONFIRMADA: SALDO = MAIS − MENOS por valor; ranking decrescente;
// empates na MESMA posição; SEM classe A/B/C/D em lugar nenhum.
// Idempotente: só sobrescreve linhas que ainda contêm texto provisório.
// Nomes de valor podem se REPETIR entre blocos, por isso a matriz usa um índice
// simples (não único) em `valor`.
migrate(
  (app) => {
    // -------------------------------------------------- valores reais por bloco
    // Ordem: A, B, C, D de cada bloco, conforme o Word do Luiz.
    const BLOCOS = [
      ['Reconhecimento', 'Estabilidade', 'Autonomia', 'Crescimento'], // Bloco 1
      ['Trabalho em equipe', 'Criatividade', 'Disciplina', 'Liderança'], // Bloco 2
      ['Honestidade', 'Ambição', 'Paciência', 'Determinação'], // Bloco 3
      ['Empatia', 'Competição', 'Organização', 'Otimismo'], // Bloco 4
      ['Responsabilidade', 'Liberdade', 'Humildade', 'Iniciativa'], // Bloco 5
      ['Lealdade', 'Inovação', 'Foco', 'Simpatia'], // Bloco 6
      ['Cooperação', 'Perseverança', 'Flexibilidade', 'Carisma'], // Bloco 7
      ['Prestigio', 'Prudência', 'Energia', 'Solidariedade'], // Bloco 8
      ['Qualidade', 'Velocidade', 'Cautela', 'Alegria'], // Bloco 9
      ['Segurança', 'Aventura', 'Método', 'Espontaneidade'], // Bloco 10
      ['Aprovação', 'Independência', 'Rotina', 'Desafio'], // Bloco 11
      ['Poder', 'Modéstia', 'Planejamento', 'Coragem'], // Bloco 12
      ['Afeto', 'Racionalidade', 'Impulsividade', 'Constância'], // Bloco 13
      ['Sucesso', 'Simplicidade', 'Controle', 'Paixão'], // Bloco 14
      ['Dignidade', 'Obediência', 'Audácia', 'Seriedade'], // Bloco 15
      ['Colaboração', 'Individualismo', 'Calma', 'Urgência'], // Bloco 16
      ['Ética', 'Competitividade', 'Detalhismo', 'Entusiasmo'], // Bloco 17
      ['Respeito', 'Rebeldia', 'Praticidade', 'Serenidade'], // Bloco 18
      ['Autonomia', 'Formalidade', 'Intuição', 'Vontade'], // Bloco 19 (Autonomia, sem "decisória")
      ['Harmonia', 'Agressividade', 'Rigor', 'Bom humor'], // Bloco 20
    ]

    const CABECALHO =
      'Escolha nos itens abaixo o valor mais essencial e o menos essencial para você.'
    const LETRAS = ['a', 'b', 'c', 'd']

    const isProvisorio = (s) => !s || s.indexOf('provis') !== -1

    // ------------------------------------------------------------- 1) itens
    const itens = app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 100, 0)
    let itensAtualizados = 0
    for (const rec of itens) {
      const ordem = rec.getInt('ordem')
      const valores = BLOCOS[ordem - 1]
      if (!valores) continue

      let precisa = isProvisorio(rec.getString('descricao'))
      for (const letra of LETRAS) {
        if (isProvisorio(rec.getString('alt_' + letra + '_texto'))) precisa = true
      }
      if (!precisa) continue

      rec.set('descricao', CABECALHO)
      LETRAS.forEach((letra, k) => {
        rec.set('alt_' + letra + '_texto', valores[k])
        // A prioridade de cada alternativa É o próprio nome do valor — é o que
        // a tabulação agrupa (SALDO por valor) e o que a ficha exibe.
        rec.set('alt_' + letra + '_prioridade', valores[k])
      })
      app.save(rec)
      itensAtualizados++
    }
    console.log('0092: blocos atualizados = ' + itensAtualizados)

    // ------------------------------------------------------------- 2) matriz
    const matriz = app.findRecordsByFilter('teste_valores_matriz', '', '', 100, 0)
    // Cria as linhas faltantes (uma por valor distinto) e limpa o rótulo
    // provisório "Prioridade N" das linhas existentes. As classes antigas
    // ficam nas linhas "Prioridade N" — nada no sistema as lê mais.
    const valoresDistintos = []
    for (const valores of BLOCOS) {
      for (const v of valores) {
        if (valoresDistintos.indexOf(v) === -1) valoresDistintos.push(v)
      }
    }

    const matrizCol = app.findCollectionByNameOrId('teste_valores_matriz')
    let matrizCriadas = 0
    for (const v of valoresDistintos) {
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
    console.log('0092: linhas de matriz criadas = ' + matrizCriadas)

    // ------------------------------------------------- 3) re-tabulação pendente
    // A resposta v0cc1tchebqrv6o (convite r29k6jauqaex087) guarda o resultado
    // antigo (salvos +0, rótulos "Prioridade N"). Re-tabula com o novo
    // mapeamento — mesma lógica do hook teste_valores_public_api.js.
    try {
      const resposta = app.findRecordById('teste_valores_respostas', 'v0cc1tchebqrv6o')
      const brutas = JSON.parse(resposta.getString('respostas_json') || '[]')
      if (!Array.isArray(brutas)) throw new Error('respostas_json não é array')

      const itensPorOrdem = {}
      for (const rec of itens) itensPorOrdem[rec.getInt('ordem')] = rec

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
      console.log('0092: resposta v0cc1tchebqrv6o re-tabulada com os valores reais')
    } catch (err) {
      // A resposta de teste pode não existir em outra cópia do projeto —
      // a migração continua (as demais partes são independentes).
      console.log('0092: re-tabulação de v0cc1tchebqrv6o não aplicada: ' + String(err))
    }
  },
  (app) => {
    // Sem reversão: o seed provisório não é restaurado.
  },
)
