// 0083 — Módulo "Teste de Valores Pessoais" (Mapa de Prioridades PMais)
// 100% ADITIVO: cria coleções novas, adiciona o valor 'teste_valores' aos
// selects de e-mail existentes e semeia o conteúdo do questionário.
// Nenhuma coleção ou campo existente é removido ou renomeado.
//
// CONTEÚDO: os textos exatos do formulário piloto v0.2 e a matriz de classes
// da planilha não estavam disponíveis nesta execução (os arquivos DOCX/XLSX
// não chegaram ao agente). As coleções foram criadas com conteúdo PROVISÓRIO
// e estruturado para o RH substituir o texto de cada bloco/alternativa e a
// matriz durante o piloto — o guia já prevê revisão de itens e da matriz.
migrate(
  (app) => {
    // ---------------------------------------------------------------- 1) selects de e-mail (aditivo)
    const logCol = app.findCollectionByNameOrId('candidate_email_log')
    const logTypeField = logCol.fields.getByName('email_type')
    if (logTypeField && logTypeField.values.indexOf('teste_valores') === -1) {
      logTypeField.values.push('teste_valores')
      app.save(logCol)
    }

    const tplCol = app.findCollectionByNameOrId('email_templates')
    const tplTypeField = tplCol.fields.getByName('type')
    if (tplTypeField && tplTypeField.values.indexOf('teste_valores') === -1) {
      tplTypeField.values.push('teste_valores')
      app.save(tplCol)
    }

    const candidatesColId = app.findCollectionByNameOrId('candidates').id
    const usersColId = '_pb_users_auth_'

    const ruleAuth = "@request.auth.id != ''"

    const collectionExists = (name) => {
      try {
        app.findCollectionByNameOrId(name)
        return true
      } catch (_) {
        return false
      }
    }

    // ------------------------------------------------------- 2) teste_valores_itens (blocos)
    if (!collectionExists('teste_valores_itens')) {
      const itens = new Collection({
        name: 'teste_valores_itens',
        type: 'base',
        listRule: ruleAuth,
        viewRule: ruleAuth,
        createRule: null,
        updateRule: ruleAuth,
        deleteRule: null,
        fields: [
          { name: 'ordem', type: 'number', required: true },
          { name: 'descricao', type: 'text', required: true, maxSize: 4000 },
          { name: 'alt_a_texto', type: 'text', maxSize: 2000 },
          { name: 'alt_b_texto', type: 'text', maxSize: 2000 },
          { name: 'alt_c_texto', type: 'text', maxSize: 2000 },
          { name: 'alt_d_texto', type: 'text', maxSize: 2000 },
          { name: 'alt_a_prioridade', type: 'text', maxSize: 200 },
          { name: 'alt_b_prioridade', type: 'text', maxSize: 200 },
          { name: 'alt_c_prioridade', type: 'text', maxSize: 200 },
          { name: 'alt_d_prioridade', type: 'text', maxSize: 200 },
          {
            name: 'alt_a_classe',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          {
            name: 'alt_b_classe',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          {
            name: 'alt_c_classe',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          {
            name: 'alt_d_classe',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_teste_valores_itens_ordem ON teste_valores_itens (ordem)'],
      })
      app.save(itens)
    }

    // ------------------------------------------------------ 3) teste_valores_matriz (classes)
    if (!collectionExists('teste_valores_matriz')) {
      const matriz = new Collection({
        name: 'teste_valores_matriz',
        type: 'base',
        listRule: ruleAuth,
        viewRule: ruleAuth,
        createRule: null,
        updateRule: ruleAuth,
        deleteRule: null,
        fields: [
          { name: 'prioridade', type: 'text', required: true, maxSize: 200 },
          {
            name: 'classe_a',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          {
            name: 'classe_b',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          {
            name: 'classe_c',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          {
            name: 'classe_d',
            type: 'select',
            values: ['A', 'B', 'C', 'D'],
            maxSelect: 1,
          },
          { name: 'pergunta_tensao', type: 'text', maxSize: 4000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_teste_valores_matriz_prioridade ON teste_valores_matriz (prioridade)',
        ],
      })
      app.save(matriz)
    }

    // ------------------------------------------------------------- 4) teste_valores_convites
    if (!collectionExists('teste_valores_convites')) {
      const convites = new Collection({
        name: 'teste_valores_convites',
        type: 'base',
        listRule: ruleAuth,
        viewRule: ruleAuth,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'candidate_id',
            type: 'relation',
            collectionId: candidatesColId,
            maxSelect: 1,
            cascadeDelete: false,
            required: true,
          },
          { name: 'token', type: 'text', required: true, maxSize: 100 },
          {
            name: 'status',
            type: 'select',
            values: ['enviado', 'respondido'],
            maxSelect: 1,
            required: true,
          },
          { name: 'validade', type: 'date' },
          { name: 'enviado_em', type: 'date' },
          { name: 'respondido_em', type: 'date' },
          {
            name: 'enviado_por',
            type: 'relation',
            collectionId: usersColId,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_teste_valores_convites_token ON teste_valores_convites (token)',
          'CREATE INDEX idx_teste_valores_convites_candidate ON teste_valores_convites (candidate_id)',
        ],
      })
      app.save(convites)
    }

    // ------------------------------------------------------------ 5) teste_valores_respostas
    if (!collectionExists('teste_valores_respostas')) {
      const convitesColId = app.findCollectionByNameOrId('teste_valores_convites').id
      const respostas = new Collection({
        name: 'teste_valores_respostas',
        type: 'base',
        listRule: ruleAuth,
        viewRule: ruleAuth,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'convite',
            type: 'relation',
            collectionId: convitesColId,
            maxSelect: 1,
            cascadeDelete: false,
            required: true,
          },
          { name: 'respostas_json', type: 'json' },
          { name: 'resultado_json', type: 'json' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_teste_valores_respostas_convite ON teste_valores_respostas (convite)',
        ],
      })
      app.save(respostas)
    }

    // ------------------------------------------------------------------- 6) conteúdo provisório
    const CLASSES = ['A', 'B', 'C', 'D']
    const LETRAS = ['a', 'b', 'c', 'd']

    const matrixCount = app.findRecordsByFilter(
      'teste_valores_matriz',
      '',
      'prioridade',
      1,
      0,
    ).length
    if (matrixCount === 0) {
      const matrizCol = app.findCollectionByNameOrId('teste_valores_matriz')
      for (let i = 1; i <= 20; i++) {
        const rec = new Record(matrizCol)
        rec.set('prioridade', 'Prioridade ' + i)
        rec.set('classe_a', 'A')
        rec.set('classe_b', 'B')
        rec.set('classe_c', 'C')
        rec.set('classe_d', 'D')
        rec.set('pergunta_tensao', '')
        app.save(rec)
      }
    }

    const itensCount = app.findRecordsByFilter('teste_valores_itens', '', 'ordem', 1, 0).length
    if (itensCount === 0) {
      const itensCol = app.findCollectionByNameOrId('teste_valores_itens')
      for (let i = 1; i <= 20; i++) {
        const rec = new Record(itensCol)
        rec.set('ordem', i)
        rec.set(
          'descricao',
          'Bloco ' +
            i +
            ' — conteúdo provisório: substituir pelo texto exato do formulário piloto v0.2.',
        )
        LETRAS.forEach((letra, idx) => {
          rec.set('alt_' + letra + '_texto', 'Alternativa ' + CLASSES[idx] + ' (provisória)')
          rec.set('alt_' + letra + '_prioridade', 'Prioridade ' + i)
          rec.set('alt_' + letra + '_classe', CLASSES[idx])
        })
        app.save(rec)
      }
    }

    // --------------------------------------------------- 7) template de e-mail (opcional)
    const existingTpl = app.findRecordsByFilter(
      'email_templates',
      'type = "teste_valores"',
      '',
      1,
      0,
    )
    if (existingTpl.length === 0) {
      const tplColFinal = app.findCollectionByNameOrId('email_templates')
      const rec = new Record(tplColFinal)
      rec.set('type', 'teste_valores')
      rec.set('subject', 'Teste de Valores Pessoais — PMais')
      rec.set(
        'body',
        '<p>Olá <strong>{{nome}}</strong>,</p>' +
          '<p>Você foi convidado(a) a responder o <strong>Teste de Valores Pessoais</strong> do processo seletivo para a vaga de <strong>{{vaga}}</strong>.</p>' +
          '<p>O teste não é eliminatório e leva alguns minutos: em cada um dos 20 blocos, escolha a alternativa que <strong>MAIS</strong> se parece com você e a que <strong>MENOS</strong> se parece, sempre de forma espontânea.</p>' +
          '<p style="text-align:center; margin:24px 0;">' +
          '<a href="{{link_teste}}" style="background:#4338ca; color:#ffffff; padding:12px 28px; border-radius:8px; text-decoration:none; font-weight:bold;">Responder o Teste de Valores</a>' +
          '</p>' +
          '<p><strong>Validade do link:</strong> {{validade_label}}</p>' +
          '<p>Atenciosamente,<br>Equipe RH PMais</p>',
      )
      app.save(rec)
    }
  },
  (app) => {
    const safeDelete = (name) => {
      try {
        app.delete(app.findCollectionByNameOrId(name))
      } catch (_) {}
    }
    safeDelete('teste_valores_respostas')
    safeDelete('teste_valores_convites')
    safeDelete('teste_valores_matriz')
    safeDelete('teste_valores_itens')
    try {
      const tpl = app.findFirstRecordByData('email_templates', 'type', 'teste_valores')
      app.delete(tpl)
    } catch (_) {}
  },
)
