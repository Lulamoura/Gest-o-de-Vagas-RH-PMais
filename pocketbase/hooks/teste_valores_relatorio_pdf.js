// Relatório de Entrevista (PDF) do Teste de Valores — 100% aditivo.
// GET /backend/v1/teste-valores/relatorio/{candidateId}
// Monta um PDF (PDFLib — lib nativa do JSVM) com:
//   (a) dados do candidato, (b) observação do RH, (c) resultado do Teste de
//   Valores: Top 5 com letra da classe A/B/C/D, cor do grupo e saldo, mais a
//   legenda do referencial.
// Toda a lógica fica DENTRO do callback (restrição do JSVM: nada no topo).

routerAdd(
  'GET',
  '/backend/v1/teste-valores/relatorio/{candidateId}',
  async (e) => {
    const candidateId = e.request.pathValue('candidateId')

    // ---- helpers locais (JSVM: precisam viver dentro do callback) ---------
    const fmtDataHora = (iso) => {
      if (!iso) return ''
      const d = new Date(iso)
      if (isNaN(d.getTime())) return ''
      return d.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo',
      })
    }

    const wrapText = (font, txt, size, maxWidth) => {
      const lines = []
      for (const par of String(txt || '').split('\n')) {
        if (!par) {
          lines.push('')
          continue
        }
        let current = ''
        for (const word of par.split(/\s+/)) {
          const candidate = current ? current + ' ' + word : word
          if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
            current = candidate
          } else {
            if (current) lines.push(current)
            current = word
          }
        }
        lines.push(current)
      }
      return lines
    }

    const GRUPOS = {
      A: { grupo: 'Convergência provável', rgb: [0.016, 0.686, 0.443] }, // emerald
      B: {
        grupo: 'Compatível conforme função / Compatível com atenção',
        rgb: [0.157, 0.412, 0.788],
      }, // blue
      C: { grupo: 'Contextual', rgb: [0.278, 0.325, 0.4] }, // slate
      D: { grupo: 'Tensão possível', rgb: [0.961, 0.62, 0.043] }, // amber
    }

    // ---- Candidato -------------------------------------------------------
    let cand
    try {
      cand = $app.findRecordById('candidates', candidateId)
    } catch (_) {
      return e.notFoundError('Candidato não encontrado')
    }

    const expand = cand.expand || {}
    const vagaRec = expand.vacancy_id
    const nomeVaga = vagaRec ? vagaRec.getString('titulo') : ''

    const info = [
      ['Nome', cand.getString('nome')],
      ['E-mail', cand.getString('email')],
      ['Telefone', cand.getString('telefone')],
      ['CPF', cand.getString('cpf')],
      ['Vaga', nomeVaga],
      ['Status', cand.getString('status_candidato')],
      ['Data do relatório', fmtDataHora(new Date().toISOString())],
    ].filter((p) => p[1])

    const observacao = cand.getString('observacao') || ''

    // ---- Resultado do Teste de Valores ------------------------------------
    // Convite mais recente do candidato com resposta gravada.
    let resposta = null
    try {
      const convites = $app.findRecordsByFilter(
        'teste_valores_convites',
        'candidate_id = {:cid}',
        '-created',
        10,
        0,
        { cid: candidateId },
      )
      for (const c of convites) {
        try {
          resposta = $app.findFirstRecordByFilter('teste_valores_respostas', 'convite = {:cid}', {
            cid: c.id,
          })
          if (resposta) break
        } catch (_) {}
      }
    } catch (_) {}

    // ---- PDF -------------------------------------------------------------
    const pdf = PDFLib.PDFDocument.create()
    const helv = await pdf.embedFont(PDFLib.StandardFonts.Helvetica)
    const helvBold = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold)

    const A4 = { w: 595.28, h: 841.89 }
    const margin = 48
    let y = A4.h - margin
    let page = pdf.addPage([A4.w, A4.h])
    const newPageIfNeeded = (needed) => {
      if (y - needed < margin + 16) {
        page = pdf.addPage([A4.w, A4.h])
        y = A4.h - margin
      }
    }
    const INK = PDFLib.rgb(0.1, 0.12, 0.16)
    const MUTED = PDFLib.rgb(0.3, 0.33, 0.38)

    // Título
    page.drawText('Relatório de Entrevista', {
      x: margin,
      y: y,
      size: 18,
      font: helvBold,
      color: PDFLib.rgb(0.26, 0.22, 0.8),
    })
    y -= 14
    page.drawText('Teste de Valores Pessoais — PMais', {
      x: margin,
      y: y,
      size: 10,
      font: helv,
      color: MUTED,
    })
    y -= 26

    // (a) Dados do candidato
    page.drawText('Dados do candidato', { x: margin, y: y, size: 12, font: helvBold, color: INK })
    y -= 18
    for (const [label, value] of info) {
      newPageIfNeeded(14)
      page.drawText(label + ':', { x: margin, y: y, size: 10, font: helvBold, color: MUTED })
      page.drawText(value, { x: margin + 120, y: y, size: 10, font: helv, color: INK })
      y -= 15
    }
    y -= 8

    // (b) Observação do RH
    if (observacao) {
      newPageIfNeeded(24)
      page.drawText('Observações do RH', { x: margin, y: y, size: 12, font: helvBold, color: INK })
      y -= 16
      const obsLines = wrapText(helv, observacao, 10, A4.w - margin * 2)
      for (const line of obsLines) {
        newPageIfNeeded(14)
        page.drawText(line, { x: margin, y: y, size: 10, font: helv, color: INK })
        y -= 14
      }
      y -= 8
    }

    // (c) Resultado do Teste de Valores
    newPageIfNeeded(28)
    page.drawText('Teste de Valores Pessoais — Mapa de Prioridades', {
      x: margin,
      y: y,
      size: 12,
      font: helvBold,
      color: INK,
    })
    y -= 16

    if (!resposta) {
      page.drawText('Teste ainda não respondido por este candidato.', {
        x: margin,
        y: y,
        size: 10,
        font: helv,
        color: PDFLib.rgb(0.55, 0.58, 0.62),
      })
    } else {
      const resultadoJson = JSON.parse(resposta.getString('resultado_json') || '{}')
      const top5 = Array.isArray(resultadoJson.top5) ? resultadoJson.top5 : []

      if (top5.length === 0) {
        page.drawText('Resultado sem Top 5 gravado.', {
          x: margin,
          y: y,
          size: 10,
          font: helv,
          color: PDFLib.rgb(0.55, 0.58, 0.62),
        })
        y -= 16
      }

      // Matriz: prioridade -> classe (A/B/C/D) para rotular o Top 5.
      const classePorPrioridade = {}
      try {
        const matriz = $app.findRecordsByFilter('teste_valores_matriz', '', '', 500, 0)
        for (const m of matriz) {
          classePorPrioridade[m.getString('prioridade')] = m.getString('classe')
        }
      } catch (_) {}

      for (const item of top5) {
        const prioridade = item.prioridade || ''
        const saldo = item.saldo != null ? item.saldo : 0
        const classe = String(classePorPrioridade[prioridade] || '').toUpperCase()
        const infoClasse = GRUPOS[classe]

        newPageIfNeeded(22)
        if (infoClasse) {
          page.drawRectangle({
            x: margin,
            y: y - 3,
            width: 22,
            height: 14,
            color: PDFLib.rgb(infoClasse.rgb[0], infoClasse.rgb[1], infoClasse.rgb[2]),
          })
          page.drawText(classe, {
            x: margin + 8,
            y: y,
            size: 9,
            font: helvBold,
            color: PDFLib.rgb(1, 1, 1),
          })
        }
        const posX = infoClasse ? margin + 30 : margin
        if (item.posicao != null) {
          page.drawText(item.posicao + 'º', {
            x: posX,
            y: y,
            size: 10,
            font: helvBold,
            color: INK,
          })
        }
        page.drawText(prioridade, { x: posX + 30, y: y, size: 10, font: helvBold, color: INK })
        page.drawText('Saldo: ' + String(saldo), {
          x: A4.w - margin - 70,
          y: y,
          size: 10,
          font: helv,
          color: MUTED,
        })
        y -= 18
      }

      // Legenda do referencial
      y -= 6
      newPageIfNeeded(60)
      page.drawText('Referencial de classes', {
        x: margin,
        y: y,
        size: 10,
        font: helvBold,
        color: INK,
      })
      y -= 14
      for (const letra of ['A', 'B', 'C', 'D']) {
        const g = GRUPOS[letra]
        page.drawRectangle({
          x: margin,
          y: y - 2,
          width: 12,
          height: 10,
          color: PDFLib.rgb(g.rgb[0], g.rgb[1], g.rgb[2]),
        })
        page.drawText(letra + ' = ' + g.grupo, {
          x: margin + 20,
          y: y,
          size: 9,
          font: helv,
          color: MUTED,
        })
        y -= 13
      }
    }

    // JSVM: a resposta DEVE ser escrita via helpers doPocketBase (e.blob etc.).
    // Retornar `new Response(...)` é ignorado pelo roteador Go — o servidor
    // devolve um 200 vazio e o arquivo baixado não abre no visualizador.
    let bytes
    try {
      bytes = await pdf.save()
    } catch (err) {
      console.log('teste_valores_relatorio_pdf: erro ao salvar PDF: ' + (err?.message || err))
      return e.internalServerError('Falha ao gerar o PDF do relatório')
    }

    e.response
      .header()
      .set(
        'Content-Disposition',
        'attachment; filename="relatorio-entrevista-' + candidateId + '.pdf"',
      )
    return e.blob(200, 'application/pdf', Array.from(bytes))
  },
  $apis.requireAuth(),
)
