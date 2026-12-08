// Relatório de Entrevista (PDF) do Teste de Valores — 100% aditivo.
// GET /backend/v1/teste-valores/relatorio/{candidateId}
// Monta um PDF com: (a) dados do candidato, (b) observação do RH, (c) resultado
// do Teste de Valores: Top 5 com letra da classe A/B/C/D, cor do grupo e saldo,
// mais a legenda do referencial.
//
// IMPORTANTE (causa raiz do bug "PDF não abre"): o JSVM (goja) NÃO suporta
// async/await — um handler async retorna uma Promise que o roteador Go nunca
// espera, então e.blob() no final nunca roda e a resposta sai 200 vazia
// (log com status 0 e arquivo corrompido). Este handler é 100% SÍNCRONO e o
// PDF é gerado à mão (estrutura PDF 1.4 mínima, fontes base Helvetica) —
// sem PDFLib, cuja API (create/embedFont/save) é toda baseada em promises.
// Toda a lógica fica DENTRO do callback (restrição do JSVM: nada no topo).

routerAdd(
  'GET',
  '/backend/v1/teste-valores/relatorio/{candidateId}',
  (e) => {
    const candidateId = e.request.pathValue('candidateId')

    // ---- helpers locais (JSVM: precisam viver dentro do callback) ---------

    const fmtDataHora = (iso) => {
      if (!iso) return ''
      const d = new Date(iso)
      if (isNaN(d.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return (
        pad(d.getUTCDate()) +
        '/' +
        pad(d.getUTCMonth() + 1) +
        '/' +
        d.getUTCFullYear() +
        ' ' +
        pad(d.getUTCHours()) +
        ':' +
        pad(d.getUTCMinutes())
      )
    }

    // Converte texto para os bytes WinAnsi (cp1252) usados nas fontes base do
    // PDF. Latin-1 (0xA0–0xFF) coincide com cp1252; os extras viram '?'.
    const toWinAnsi = (txt) => {
      let out = ''
      for (const ch of String(txt || '')) {
        const code = ch.charCodeAt(0)
        if (code === 0x2013)
          out += String.fromCharCode(0x96) // –
        else if (code === 0x2014)
          out += String.fromCharCode(0x97) // —
        else if (code === 0x2018 || code === 0x2019)
          out += String.fromCharCode(0x92) // '
        else if (code === 0x201c || code === 0x201d)
          out += String.fromCharCode(0x93) // "
        else if (code >= 32 && code <= 126) out += ch
        else if (code >= 0xa0 && code <= 0xff) out += ch
        else out += '?'
      }
      return out
    }

    const escapePdfStr = (txt) =>
      txt.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')

    const fmtNum = (n) => {
      const r = Math.round(n * 1000) / 1000
      return String(r)
    }

    // Largura aproximada de texto em Helvetica (suficiente para quebrar linha).
    const textWidth = (txt, size, bold) => txt.length * size * (bold ? 0.56 : 0.52)

    const wrapText = (txt, size, bold, maxWidth) => {
      const lines = []
      for (const par of toWinAnsi(String(txt || '')).split('\n')) {
        if (!par) {
          lines.push('')
          continue
        }
        let current = ''
        for (const word of par.split(/\s+/)) {
          const candidate = current ? current + ' ' + word : word
          if (textWidth(candidate, size, bold) <= maxWidth) {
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
      // Aditivo: Cidade e Bairro logo após o CPF. Sempre exibidos — quando o
      // candidato não tem o campo preenchido, sai "—" (nunca quebra a geração).
      ['Cidade', cand.getString('cidade') || '—'],
      ['Bairro', cand.getString('bairro') || '—'],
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

    // ---- Geração do PDF (síncrona, sem dependências) -----------------------
    const A4_W = 595.28
    const A4_H = 841.89
    const margin = 48

    // Operadores de conteúdo da página corrente. O cursor y desce de cima para
    // baixo (começa no topo útil da página) e pdfY() devolve a coordenada PDF
    // diretamente — antes ele fazia A4_H - y, o que invertia a ordem de
    // desenho (título parava no rodapé e o conteúdo subia).
    const buildContentOps = () => {
      let y = A4_H - margin
      let pageOps = []

      const pages = []
      const newPage = () => {
        pages.push(pageOps)
        pageOps = []
        y = A4_H - margin
      }
      const newPageIfNeeded = (needed) => {
        if (y - needed < margin + 16) newPage()
      }

      const setColor = (rgb) => {
        pageOps.push(fmtNum(rgb[0]) + ' ' + fmtNum(rgb[1]) + ' ' + fmtNum(rgb[2]) + ' rg')
      }

      // yBase = base do texto no PDF (padrão: cursor corrente y).
      const drawText = (txt, x, size, bold, rgb, yBase) => {
        setColor(rgb)
        pageOps.push(
          'BT /F' +
            (bold ? '2' : '1') +
            ' ' +
            fmtNum(size) +
            ' Tf 1 0 0 1 ' +
            fmtNum(x) +
            ' ' +
            fmtNum(yBase != null ? yBase : y) +
            ' Tm (' +
            escapePdfStr(toWinAnsi(txt)) +
            ') Tj ET',
        )
      }

      const drawRect = (x, h, rgb) => {
        setColor(rgb)
        pageOps.push(fmtNum(x) + ' ' + fmtNum(y - 3) + ' 22 ' + fmtNum(h) + ' re f')
      }

      const decY = (n) => {
        y -= n
      }

      return {
        pages: () => pages,
        pageOps: () => pageOps,
        newPage,
        newPageIfNeeded,
        drawText,
        drawRect,
        decY,
        getY: () => y,
      }
    }

    const ctx = buildContentOps()
    const INK = [0.1, 0.12, 0.16]
    const MUTED = [0.3, 0.33, 0.38]
    const GRAY = [0.55, 0.58, 0.62]
    const BRAND = [0.26, 0.22, 0.8]

    // Título
    ctx.drawText('Relatório do Teste de Valores', margin, 18, true, BRAND)
    ctx.decY(28)
    ctx.drawText('Teste de Valores Pessoais — PMais', margin, 10, false, MUTED)
    ctx.decY(32)

    // (a) Dados do candidato
    ctx.drawText('Dados do candidato', margin, 13, true, INK)
    ctx.decY(22)
    for (const [label, value] of info) {
      ctx.newPageIfNeeded(16)
      ctx.drawText(label + ':', margin, 10, true, MUTED)
      ctx.drawText(value, margin + 120, 10, false, INK)
      ctx.decY(17)
    }
    ctx.decY(12)

    // (b) Observação do RH
    if (observacao) {
      ctx.newPageIfNeeded(34)
      ctx.drawText('Observações do RH', margin, 13, true, INK)
      ctx.decY(20)
      const obsLines = wrapText(observacao, 10, false, A4_W - margin * 2)
      for (const line of obsLines) {
        ctx.newPageIfNeeded(14)
        ctx.drawText(line, margin, 10, false, INK)
        ctx.decY(15)
      }
      ctx.decY(12)
    }

    // (c) Resultado do Teste de Valores
    ctx.newPageIfNeeded(36)
    ctx.drawText('Teste de Valores Pessoais — Mapa de Prioridades', margin, 13, true, INK)
    ctx.decY(24)

    if (!resposta) {
      ctx.drawText('Teste ainda não respondido por este candidato.', margin, 10, false, GRAY)
      ctx.decY(18)
    } else {
      const resultadoJson = (() => {
        try {
          return JSON.parse(resposta.getString('resultado_json') || '{}')
        } catch (_) {
          return {}
        }
      })()
      const top5 = Array.isArray(resultadoJson.top5) ? resultadoJson.top5 : []

      if (top5.length === 0) {
        ctx.drawText('Resultado sem Top 5 gravado.', margin, 10, false, GRAY)
        ctx.decY(18)
      }

      // Matriz: prioridade -> classe (A/B/C/D) para rotular o Top 5.
      const classePorPrioridade = {}
      try {
        const matriz = $app.findRecordsByFilter('teste_valores_matriz', '', '', 500, 0)
        for (const m of matriz) {
          classePorPrioridade[m.getString('prioridade')] = m.getString('classe')
        }
      } catch (_) {}

      // Linhas do ranking: quadrado colorido + posição + valor + saldo.
      for (const item of top5) {
        const prioridade = item.prioridade || ''
        const saldo = item.saldo != null ? item.saldo : 0
        const classe = String(classePorPrioridade[prioridade] || '').toUpperCase()
        const infoClasse = GRUPOS[classe]

        ctx.newPageIfNeeded(22)
        if (infoClasse) {
          ctx.drawRect(margin, 14, infoClasse.rgb)
          ctx.drawText(classe, margin + 8, 9, true, [1, 1, 1])
        }
        const posX = infoClasse ? margin + 32 : margin
        if (item.posicao != null) {
          ctx.drawText(item.posicao + 'º', posX, 10, true, INK)
        }
        ctx.drawText(prioridade, posX + 32, 10, true, INK)
        ctx.drawText('Saldo: ' + String(saldo), A4_W - margin - 70, 10, false, MUTED)
        ctx.decY(21)
      }

      // Legenda do referencial
      ctx.decY(10)
      ctx.newPageIfNeeded(80)
      ctx.drawText('Referencial de classes', margin, 10, true, INK)
      ctx.decY(20)
      for (const letra of ['A', 'B', 'C', 'D']) {
        const g = GRUPOS[letra]
        ctx.drawRect(margin, 10, g.rgb)
        ctx.drawText(letra + ' = ' + g.grupo, margin + 30, 9, false, MUTED)
        ctx.decY(17)
      }
    }
    ctx.newPage() // fecha a última página

    // ---- Montagem do arquivo PDF (bytes 0–255 em array JS) -----------------
    const bytes = []
    const pushStr = (s) => {
      for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xff)
    }
    const pushObjHeader = (num) => {
      pushStr(num + ' 0 obj\n')
    }

    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')

    // Objetos 1 (Catalog), 2 (Pages), 3/4 (Fontes), páginas a partir do 5.
    const pageOpsList = ctx.pages()
    const totalPages = pageOpsList.length
    const offsets = {}

    const writeObj = (num, body) => {
      offsets[num] = bytes.length
      pushObjHeader(num)
      pushStr(body)
      pushStr('endobj\n')
    }

    // 1: Catalog
    writeObj(1, '<< /Type /Catalog /Pages 2 0 R >>\n')

    // 2: Pages (kids preenchidos depois; escrevemos com valor já conhecido)
    let kids = ''
    for (let i = 0; i < totalPages; i++) {
      kids += 5 + 2 * i + ' 0 R' + (i < totalPages - 1 ? ' ' : '')
    }
    writeObj(2, '<< /Type /Pages /Kids [' + kids + '] /Count ' + totalPages + ' >>\n')

    // 3/4: Fontes base (sem embedding — Helvetica/Helvetica-Bold)
    writeObj(
      3,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\n',
    )
    writeObj(
      4,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\n',
    )

    // 5+: página + conteúdo
    for (let i = 0; i < totalPages; i++) {
      const pageNum = 5 + 2 * i
      const contentNum = pageNum + 1
      const stream = pageOpsList[i].join('\n') + '\n'
      writeObj(
        pageNum,
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
          fmtNum(A4_W) +
          ' ' +
          fmtNum(A4_H) +
          '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' +
          contentNum +
          ' 0 R >>\n',
      )
      offsets[contentNum] = bytes.length
      pushObjHeader(contentNum)
      pushStr('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream\nendobj\n')
    }

    // xref + trailer
    const xrefStart = bytes.length
    const maxObj = 4 + 2 * totalPages
    let xref = 'xref\n0 ' + (maxObj + 1) + '\n0000000000 65535 f \n'
    for (let n = 1; n <= maxObj; n++) {
      const off = String(offsets[n] || 0)
      xref += ('0000000000' + off).slice(-10) + ' 00000 n \n'
    }
    pushStr(xref)
    pushStr(
      'trailer\n<< /Size ' +
        (maxObj + 1) +
        ' /Root 1 0 R >>\nstartxref\n' +
        xrefStart +
        '\n%%EOF\n',
    )

    // JSVM: a resposta DEVE ser escrita via helpers do PocketBase (e.blob etc.),
    // e o handler NÃO pode ser async (goja não suporta promises).
    // toBytes (binding nativo) converte o array JS em []byte Go de verdade —
    // passar o array JS direto para e.blob pode serializar mal o binário.
    let pdfBytes
    try {
      pdfBytes = toBytes(bytes, 0)
    } catch (convErr) {
      console.log('teste_valores_relatorio_pdf: erro ao converter bytes: ' + String(convErr))
      return e.internalServerError('Falha ao codificar o PDF do relatório')
    }

    e.response
      .header()
      .set(
        'Content-Disposition',
        'attachment; filename="relatorio-entrevista-' + candidateId + '.pdf"',
      )
    return e.blob(200, 'application/pdf', pdfBytes)
  },
  $apis.requireAuth(),
)
