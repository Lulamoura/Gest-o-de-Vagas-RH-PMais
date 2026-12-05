// Envio do convite do "Teste de Valores Pessoais" (Mapa de Prioridades PMais).
// 100% aditivo: cria o convite com token único, envia e-mail via Resend e grava o log.
// Padrão dos hooks existentes (send_aviso_integracao_candidato.js).
// Toda a lógica fica DENTRO do callback (restrição do JSVM: sem funções top-level).

routerAdd(
  'POST',
  '/backend/v1/teste-valores/enviar',
  (e) => {
    const body = e.requestInfo().body || {}
    const candidateId = body.candidate_id
    if (!candidateId) return e.badRequestError('candidate_id é obrigatório')

    let candidate
    try {
      candidate = $app.findRecordById('candidates', candidateId)
    } catch (_) {
      return e.notFoundError('Candidato não encontrado')
    }
    const candidateNome = candidate.getString('nome') || 'Candidato'
    const candidateEmail = candidate.getString('email')
    if (!candidateEmail) return e.badRequestError('Candidato não possui e-mail cadastrado')

    // Validade opcional: dias a partir de hoje, ou data explícita (YYYY-MM-DD)
    let validade = ''
    const dias = Number(body.validade_dias || 0)
    if (dias > 0) {
      const d = new Date()
      d.setDate(d.getDate() + dias)
      validade = d.toISOString().replace('T', ' ').substring(0, 19) + '.000Z'
    }
    if (body.validade) validade = String(body.validade)

    // Token único de uso único
    const token = $security.randomString(40)

    const convitesCol = $app.findCollectionByNameOrId('teste_valores_convites')
    const convite = new Record(convitesCol)
    convite.set('candidate_id', candidateId)
    convite.set('token', token)
    convite.set('status', 'enviado')
    if (validade) convite.set('validade', validade)
    convite.set('enviado_em', new Date().toISOString().replace('T', ' ').substring(0, 19) + '.000Z')
    if (e.auth) convite.set('enviado_por', e.auth.id)
    $app.save(convite)

    // Nome da vaga (cargo) para o e-mail
    let vacancyName = 'Vaga PMais'
    const vacancyId = candidate.getString('vacancy_id')
    if (vacancyId) {
      try {
        const vacancy = $app.findRecordById('vacancies', vacancyId)
        const cargoId = vacancy.getString('cargo')
        if (cargoId) {
          try {
            vacancyName = $app.findRecordById('cargos', cargoId).getString('nome')
          } catch (_) {}
        }
      } catch (_) {}
    }

    // Remetente/slogan via system_parameters (padrão dos demais hooks)
    let senderName = 'PMais RH'
    let senderEmail = 'vagas@pmaisservicos.com.br'
    let sloganPmais = ''
    try {
      const params = $app.findRecordsByFilter('system_parameters', '', 'created', 1, 0)
      if (params.length > 0) {
        const sp = params[0]
        if (sp.getString('nome_remetente')) senderName = sp.getString('nome_remetente')
        if (sp.getString('email_remetente')) senderEmail = sp.getString('email_remetente')
        if (sp.getString('slogan_pmais')) sloganPmais = sp.getString('slogan_pmais')
      }
    } catch (_) {}

    const baseUrl = $os.getenv('APP_BASE_URL') || 'https://vagaspmais.pmaisservicos.com.br'
    const link = baseUrl + '/teste-valores/' + token
    // Validade: lida do registro do convite JÁ SALVO (expires_at = campo validade),
    // formatada em pt-BR com DATA E HORA reais (não mais "hora do servidor").
    const expiresAtRaw = convite.getString('validade')
    let validadeLabel = 'sem prazo — use quando quiser'
    if (expiresAtRaw) {
      const expiresDate = new Date(expiresAtRaw)
      if (!isNaN(expiresDate.getTime())) {
        validadeLabel = expiresDate.toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'America/Sao_Paulo',
        })
      }
    }

    // Frase pedida pelo usuário, aplicada verbatim ANTES do envio: quando o
    // template ainda traz a forma antiga ("escolha a alternativa que MAIS se
    // parece..."), ela é substituída pela forma nova no corpo que vai para o
    // candidato (defesa extra além da migração 0095).
    const trocaFrase = (html) =>
      html
        .split(
          'escolha a alternativa que <strong>MAIS</strong> se parece com você e a que <strong>MENOS</strong> se parece',
        )
        .join(
          'escolha um valor pessoal que é <strong>MAIS</strong> essencial e um valor que é <strong>MENOS</strong> essencial para você no âmbito profissional',
        )

    // Monta o HTML do e-mail a partir do template em email_templates (type = teste_valores)
    let subject = 'Teste de Valores Pessoais — PMais'
    let bodyHtml = ''
    try {
      const templates = $app.findRecordsByFilter(
        'email_templates',
        'type = "teste_valores"',
        '',
        1,
        0,
      )
      if (templates.length > 0) {
        subject = templates[0].getString('subject') || subject
        bodyHtml = templates[0].getString('body') || ''
      }
    } catch (_) {}

    const placeholders = [
      ['{{nome_candidato}}', candidateNome],
      ['{{nome}}', candidateNome],
      ['{{vaga}}', vacancyName],
      ['{{link_teste}}', link],
      ['{{validade_label}}', validadeLabel],
    ]
    for (const [ph, valor] of placeholders) {
      bodyHtml = bodyHtml.split(ph).join(valor)
      subject = subject.split(ph).join(valor)
    }

    if (!bodyHtml) {
      bodyHtml =
        '<p>Olá ' +
        candidateNome +
        ',</p><p>Você foi convidado(a) a responder o <strong>Teste de Valores Pessoais</strong> do processo seletivo para a vaga de <strong>' +
        vacancyName +
        '</strong>. O teste não é eliminatório.</p>' +
        '<p style="text-align:center; margin:24px 0;"><a href="' +
        link +
        '" style="background:#4338ca; color:#ffffff; padding:12px 28px; border-radius:8px; text-decoration:none; font-weight:bold;">Responder o Teste de Valores</a></p>' +
        '<p>Atenciosamente,<br>Equipe RH PMais</p>'
    }

    let finalHtml = trocaFrase(bodyHtml)
    if (sloganPmais) {
      finalHtml +=
        '<p style="text-align:center; color:#64748b; font-size:12px; margin-top:20px; padding-top:12px; border-top:1px solid #e2e8f0;">' +
        sloganPmais +
        '</p>'
    }

    // Envio via Resend
    let sendError = ''
    const resendKey = $secrets.get('RESEND_API_KEY')
    if (resendKey) {
      try {
        const res = $http.send({
          url: 'https://api.resend.com/emails',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + resendKey,
          },
          body: JSON.stringify({
            from: senderName + ' <' + senderEmail + '>',
            to: [candidateEmail],
            subject: subject,
            html: finalHtml,
          }),
          timeout: 15,
        })
        if (res.statusCode >= 400) {
          sendError = 'Resend HTTP ' + res.statusCode + ': ' + JSON.stringify(res.json || res.body)
          $app
            .logger()
            .error('teste_valores: erro Resend', 'status', res.statusCode, 'body', res.json)
        }
      } catch (resendErr) {
        sendError = resendErr.message || String(resendErr)
        $app.logger().error('teste_valores: exceção Resend', 'error', sendError)
      }
    } else {
      $app.logger().warn('teste_valores: RESEND_API_KEY não configurada')
    }

    // Log em candidate_email_log (padrão do projeto)
    try {
      const logCol = $app.findCollectionByNameOrId('candidate_email_log')
      const logRecord = new Record(logCol)
      logRecord.set('candidate_id', candidateId)
      logRecord.set('email_type', 'teste_valores')
      if (e.auth) logRecord.set('sent_by', e.auth.id)
      if (sendError) logRecord.set('error_message', sendError)
      $app.save(logRecord)
    } catch (logErr) {
      $app.logger().error('teste_valores: erro ao gravar log', 'error', String(logErr))
    }

    return e.json(200, { success: true, token: token, error: sendError || null })
  },
  $apis.requireAuth(),
)
