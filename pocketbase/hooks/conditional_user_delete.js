/// <reference path="../pb_data/types.d.ts" />

// Exclusão condicionada de usuários (Gestão de Usuários):
// - recusa a exclusão quando o usuário possui QUALQUER vínculo em coleções
//   do sistema (vagas, requisições, históricos, comentários, notificações,
//   convites do Teste de Valores, consultas jurídicas, e-mails enviados,
//   anexos de requisição e versões DISC) — nesses casos o usuário deve ser
//   DESATIVADO em vez de excluído;
// - recusa a exclusão do último admin/superadmin ATIVO do sistema;
// - sem vínculos, a exclusão segue o fluxo normal (e.next()).
// A rota GET /backend/v1/users/{id}/links devolve a lista de vínculos para o
// frontend habilitar/desabilitar o botão de excluir.
//
// IMPORTANTE (JSVM): os callbacks do PocketBase são executados em um pool de
// VMs separado — NÃO podem referenciar declarações de nível superior
// ("Hook scoping error: top-level declaration ... is referenced inside a
// callback"). Por isso cada callback abaixo é TOTALMENTE autocontido: as
// listas de coleções e a contagem de vínculos vivem DENTRO do corpo de cada
// callback, mesmo com a duplicação entre eles.

routerAdd(
  'GET',
  '/backend/v1/users/{id}/links',
  (e) => {
    var LINK_SPECS = [
      { collection: 'vacancies', field: 'responsavel_rh', label: 'Vagas (responsável RH)' },
      { collection: 'requisitions', field: 'solicitante', label: 'Requisições (solicitante)' },
      { collection: 'pipeline_history', field: 'usuario_id', label: 'Histórico de pipeline' },
      { collection: 'candidate_history', field: 'usuario_id', label: 'Histórico de candidatos' },
      {
        collection: 'requisition_history',
        field: 'usuario_id',
        label: 'Histórico de requisições',
      },
      {
        collection: 'requisition_comments',
        field: 'usuario_id',
        label: 'Comentários em requisições',
      },
      { collection: 'notifications', field: 'user', label: 'Notificações recebidas' },
      {
        collection: 'requisition_change_requests',
        field: 'solicitante',
        label: 'Solicitações de alteração',
      },
      {
        collection: 'teste_valores_convites',
        field: 'enviado_por',
        label: 'Convites do Teste de Valores',
      },
      {
        collection: 'candidato_consultas_juridicas',
        field: 'consultado_por',
        label: 'Consultas jurídicas',
      },
      { collection: 'candidate_email_log', field: 'sent_by', label: 'E-mails enviados' },
      {
        collection: 'requisition_attachments',
        field: 'uploaded_by',
        label: 'Anexos de requisições',
      },
      {
        collection: 'candidate_disc_versions',
        field: 'actor_id',
        label: 'Versões do Relatório DISC',
      },
      { collection: 'remote_access_audit', field: 'actor', label: 'Auditoria de acesso' },
      {
        collection: 'remote_access_audit',
        field: 'target_user',
        label: 'Auditoria de acesso (alvo)',
      },
    ]

    function countLinksForUser(app, userId) {
      var links = []
      for (var i = 0; i < LINK_SPECS.length; i++) {
        var spec = LINK_SPECS[i]
        var total = 0
        try {
          var filter = spec.field + ' = "' + userId + '"'
          var offset = 0
          while (offset < 100000) {
            var rows = app.findRecordsByFilter(spec.collection, filter, 'id', 500, offset)
            total += rows.length
            if (rows.length < 500) break
            offset += rows.length
          }
        } catch (_) {
          total = 0
        }
        if (total > 0) {
          links.push({
            collection: spec.collection,
            field: spec.field,
            label: spec.label,
            total: total,
          })
        }
      }
      return links
    }

    // Autorização: somente admin/superadmin ATIVO do app (superusuário do
    // painel tem e.auth nulo/vazio para a coleção users e passa direto).
    if (e.auth) {
      var isSuperuser = false
      try {
        isSuperuser = e.auth.collection().name === '_superusers'
      } catch (_) {
        isSuperuser = false
      }
      if (!isSuperuser) {
        var actor = null
        try {
          actor = $app.findRecordById('users', e.auth.id)
        } catch (_) {
          throw e.forbiddenError('Acesso não autorizado.', null)
        }
        var actorProfile = actor.getString('profile')
        if (
          !actor.getBool('ativo') ||
          (actorProfile !== 'admin' && actorProfile !== 'superadmin')
        ) {
          throw e.forbiddenError('Acesso não autorizado.', null)
        }
      }
    }

    var targetId = e.request.pathValue('id')
    if (!/^[a-z0-9]{15}$/.test(targetId)) {
      throw e.badRequestError('Dados inválidos.', null)
    }

    var target = null
    try {
      target = $app.findRecordById('users', targetId)
    } catch (_) {
      throw e.notFoundError('Usuário não encontrado.', null)
    }

    var links = countLinksForUser($app, target.id)
    return e.json(200, { userId: target.id, links: links, canDelete: links.length === 0 })
  },
  $apis.requireAuth('users'),
)

onRecordDeleteRequest((e) => {
  var LINK_SPECS = [
    { collection: 'vacancies', field: 'responsavel_rh', label: 'Vagas (responsável RH)' },
    { collection: 'requisitions', field: 'solicitante', label: 'Requisições (solicitante)' },
    { collection: 'pipeline_history', field: 'usuario_id', label: 'Histórico de pipeline' },
    { collection: 'candidate_history', field: 'usuario_id', label: 'Histórico de candidatos' },
    {
      collection: 'requisition_history',
      field: 'usuario_id',
      label: 'Histórico de requisições',
    },
    {
      collection: 'requisition_comments',
      field: 'usuario_id',
      label: 'Comentários em requisições',
    },
    { collection: 'notifications', field: 'user', label: 'Notificações recebidas' },
    {
      collection: 'requisition_change_requests',
      field: 'solicitante',
      label: 'Solicitações de alteração',
    },
    {
      collection: 'teste_valores_convites',
      field: 'enviado_por',
      label: 'Convites do Teste de Valores',
    },
    {
      collection: 'candidato_consultas_juridicas',
      field: 'consultado_por',
      label: 'Consultas jurídicas',
    },
    { collection: 'candidate_email_log', field: 'sent_by', label: 'E-mails enviados' },
    {
      collection: 'requisition_attachments',
      field: 'uploaded_by',
      label: 'Anexos de requisições',
    },
    {
      collection: 'candidate_disc_versions',
      field: 'actor_id',
      label: 'Versões do Relatório DISC',
    },
    { collection: 'remote_access_audit', field: 'actor', label: 'Auditoria de acesso' },
    {
      collection: 'remote_access_audit',
      field: 'target_user',
      label: 'Auditoria de acesso (alvo)',
    },
  ]

  function countLinksForUser(app, userId) {
    var links = []
    for (var i = 0; i < LINK_SPECS.length; i++) {
      var spec = LINK_SPECS[i]
      var total = 0
      try {
        var filter = spec.field + ' = "' + userId + '"'
        var offset = 0
        while (offset < 100000) {
          var rows = app.findRecordsByFilter(spec.collection, filter, 'id', 500, offset)
          total += rows.length
          if (rows.length < 500) break
          offset += rows.length
        }
      } catch (_) {
        total = 0
      }
      if (total > 0) {
        links.push({
          collection: spec.collection,
          field: spec.field,
          label: spec.label,
          total: total,
        })
      }
    }
    return links
  }

  // Superusuário do painel gerencia livremente; usuários do app precisam ser
  // admin/superadmin ATIVOS.
  if (e.auth) {
    var isSuperuser = false
    try {
      isSuperuser = e.auth.collection().name === '_superusers'
    } catch (_) {
      isSuperuser = false
    }
    if (!isSuperuser) {
      var actor = null
      try {
        actor = $app.findRecordById('users', e.auth.id)
      } catch (_) {
        throw e.forbiddenError('Acesso não autorizado.', null)
      }
      var actorProfile = actor.getString('profile')
      if (!actor.getBool('ativo') || (actorProfile !== 'admin' && actorProfile !== 'superadmin')) {
        throw e.forbiddenError('Acesso não autorizado.', null)
      }
    }
  }

  var target = e.record

  // Nunca permitir excluir o último admin/superadmin ativo.
  var targetProfile = target.getString('profile')
  if (targetProfile === 'admin' || targetProfile === 'superadmin') {
    if (target.getBool('ativo')) {
      var activeAdmins = []
      try {
        activeAdmins = $app.findRecordsByFilter(
          'users',
          "(profile = 'admin' || profile = 'superadmin') && ativo = true",
          'id',
          0,
          0,
        )
      } catch (_) {
        activeAdmins = []
      }
      var otherActiveAdmin = false
      for (var i = 0; i < activeAdmins.length; i++) {
        if (activeAdmins[i].id !== target.id) {
          otherActiveAdmin = true
          break
        }
      }
      if (!otherActiveAdmin) {
        throw e.badRequestError(
          'Este é o último administrador ativo do sistema. Ative outro administrador antes de excluir este usuário.',
          null,
        )
      }
    }
  }

  // Exclusão condicionada: recusar quando houver qualquer vínculo.
  var links = countLinksForUser($app, target.id)
  if (links.length > 0) {
    var labels = []
    for (var j = 0; j < links.length; j++) {
      labels.push(links[j].label)
    }
    throw e.badRequestError(
      'Este usuário possui vínculos no sistema (' +
        labels.join(', ') +
        '). Desative o usuário em vez de excluí-lo.',
      null,
    )
  }

  e.next()
}, 'users')
