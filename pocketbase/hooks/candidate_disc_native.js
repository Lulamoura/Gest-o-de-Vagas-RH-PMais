// One private custody surface. The existing pmaisRemoteAccessGate applies without exceptions.
const nativeDisc = (e) => {
  e.response.header().set('Cache-Control', 'private, no-store')
  e.response.header().set('X-Content-Type-Options', 'nosniff')
  const enabled =
    typeof $secrets !== 'undefined'
      ? $secrets.get('PMAIS_GV_DISC_NATIVE_ENABLED')
      : $os.getenv('PMAIS_GV_DISC_NATIVE_ENABLED')
  if (enabled !== 'true') {
    console.log(
      'disc_upload: rota desabilitada — PMAIS_GV_DISC_NATIVE_ENABLED ausente/diferente de true',
    )
    throw new NotFoundError()
  }
  if (!e.auth) throw new UnauthorizedError()
  if (e.auth.collection().name !== 'users') throw new ForbiddenError()
  // Only the official Preview gets a cross-site exception. Origin is a browser
  // boundary, not identity: the bearer and canonical checks still apply below.
  const fetchSite = e.request.header.get('Sec-Fetch-Site')
  const origin = e.request.header.get('Origin')
  const previewOrigin = 'https://modulo-de-gestao-de-vagas-rh-4d7cd--preview.goskip.app'
  const previewBrowser = origin === previewOrigin && (!fetchSite || fetchSite === 'cross-site')
  const sameOriginOrNative = fetchSite === 'same-origin' || (!fetchSite && !origin)
  if (!previewBrowser && !sameOriginOrNative) throw new ForbiddenError()

  const candidateId = e.request.pathValue('candidateId')
  const vacancyId = e.request.pathValue('vacancyId')
  const idPattern = /^[a-z0-9]{15}$/
  if (!idPattern.test(candidateId) || !idPattern.test(vacancyId)) throw new NotFoundError()
  const pair = 'candidate_id = {:candidate} && vacancy_id = {:vacancy}'
  const params = { candidate: candidateId, vacancy: vacancyId }
  const collection = 'candidate_disc_versions'
  const read = e.request.method === 'GET'
  const removal = e.request.pathValue('version')
  const validVersion = (value) => /^[1-9][0-9]{0,9}$/.test(value) && Number(value) <= 2147483647
  const project = (row) => ({
    version: row.getInt('version'),
    created: row.getString('created'),
    size_bytes: row.getInt('size_bytes'),
  })
  const authorize = (app) => {
    const find = (name, id) => {
      try {
        return app.findRecordById(name, id)
      } catch (_) {
        throw new NotFoundError()
      }
    }
    const actor = find('users', e.auth.id)
    if (!actor.getBool('verified') || !actor.getBool('ativo')) throw new ForbiddenError()
    for (const field of ['active', 'enabled', 'disabled']) {
      if (
        actor.collection().fields.getByName(field) &&
        actor.getBool(field) === (field === 'disabled')
      ) {
        throw new ForbiddenError()
      }
    }
    const profile = actor.getString('profile')
    if (profile !== 'admin' && profile !== 'superadmin') {
      if (profile !== 'operator') throw new ForbiddenError()
      let department
      try {
        department = app.findRecordById('departamentos', actor.getString('departamento'))
      } catch (_) {
        throw new ForbiddenError()
      }
      if (department.getString('nome').trim().toLowerCase() !== 'rh') throw new ForbiddenError()
    }
    const candidate = find('candidates', candidateId)
    if (candidate.getString('vacancy_id') !== vacancyId) throw new NotFoundError()
    const info = new RequestInfo({ auth: actor, method: 'GET' })
    for (const record of [candidate, find('vacancies', vacancyId)]) {
      const rule = record.collection().viewRule
      if (rule == null || !app.canAccessRecord(record, info, rule)) throw new NotFoundError()
    }
    return actor
  }
  const activeRows = (app, condition, limit, extra) =>
    app.findRecordsByFilter(
      collection,
      pair + ' && removed = false' + condition,
      '-version',
      limit,
      0,
      { ...params, ...extra },
    )

  if (read) {
    authorize(e.app)
    const query = e.request.url.query()
    const version = query.get('version')
    const before = query.get('before')
    if (
      (query.has('version') && !validVersion(version)) ||
      (query.has('before') && !validVersion(before)) ||
      (version && before)
    ) {
      throw new BadRequestError()
    }
    if (version) {
      const row = activeRows(e.app, ' && version = {:version}', 1, { version: Number(version) })[0]
      if (!row || !row.getString('pdf')) throw new NotFoundError()
      const fs = e.app.newFilesystem()
      try {
        e.response
          .header()
          .set('Content-Disposition', 'attachment; filename="disc-v' + version + '.pdf"')
        fs.serve(
          e.response,
          e.request,
          row.baseFilesPath() + '/' + row.getString('pdf'),
          'disc.pdf',
        )
        return
      } finally {
        fs.close()
      }
    }
    const page = before
      ? activeRows(e.app, ' && version < {:before}', 51, { before: Number(before) })
      : activeRows(e.app, '', 51, {})
    const latest = before ? activeRows(e.app, '', 1, {})[0] : page[0]
    const versions = page.slice(0, 50).map(project)
    return e.json(200, {
      latest: latest ? project(latest) : null,
      versions,
      next_before: page.length > 50 ? versions[49].version : null,
    })
  }

  if (e.request.url.rawQuery || (removal && !validVersion(removal))) throw new BadRequestError()
  if (removal) {
    e.app.runInTransaction((app) => {
      authorize(app)
      const row = activeRows(app, ' && version = {:version}', 1, { version: Number(removal) })[0]
      if (!row) throw new NotFoundError()
      row.set('removed', true)
      app.save(row)
    })
    return e.noContent(204)
  }

  authorize(e.app) // Check scope before parsing bytes; recheck at commit below.
  if (
    !/^multipart\/form-data\s*;/i.test(e.request.header.get('Content-Type')) ||
    e.request.header.get('Content-Encoding')
  ) {
    throw new BadRequestError('Envie um único PDF no campo pdf.')
  }
  let files
  try {
    files = e.findUploadedFiles('pdf')
  } catch (_) {
    throw new BadRequestError('Envie um único PDF no campo pdf.')
  }
  const form = e.request.multipartForm
  if (
    !form ||
    !files ||
    files.length !== 1 ||
    Object.keys(form.file).join(',') !== 'pdf' ||
    Object.keys(form.value).length
  ) {
    throw new BadRequestError('Envie um único PDF no campo pdf.')
  }
  const file = files[0]
  if (!file || file.size < 1 || !/\.pdf$/i.test(file.originalName))
    throw new BadRequestError('Selecione um PDF válido.')
  // Keep client names out of storage. The FileField validates content MIME and size;
  // custody does not parse the document or assert DISC readiness.
  file.name =
    'disc_' +
    $security.randomStringWithAlphabet(15, 'abcdefghijklmnopqrstuvwxyz0123456789') +
    '.pdf'
  let result
  e.app.runInTransaction((app) => {
    const actor = authorize(app)
    const latest = app.findRecordsByFilter(collection, pair, '-version', 1, 0, params)[0]
    const row = new Record(app.findCollectionByNameOrId(collection), {
      candidate_id: candidateId,
      vacancy_id: vacancyId,
      actor_id: actor.id,
      version: latest ? latest.getInt('version') + 1 : 1,
      size_bytes: file.size,
    })
    row.set('pdf', file)
    try {
      app.validate(row)
    } catch (validationError) {
      console.log(
        'disc_upload: validação do registro falhou: ' +
          (validationError && validationError.message
            ? validationError.message
            : String(validationError)),
      )
      throw new BadRequestError('PDF inválido ou acima do limite de 10 MB.')
    }
    try {
      app.save(row)
    } catch (saveError) {
      console.log(
        'disc_upload: erro ao salvar o registro: ' +
          (saveError && saveError.message ? saveError.message : String(saveError)),
      )
      throw saveError
    }
    result = project(row)
  })
  return e.json(201, result)
}

const discPath = '/backend/v1/candidates/{candidateId}/vacancies/{vacancyId}/disc'
routerAdd('GET', discPath, nativeDisc)
routerAdd('POST', discPath + '/upload', nativeDisc, $apis.bodyLimit(10 * 1024 * 1024 + 8192))
routerAdd('POST', discPath + '/versions/{version}/remove', nativeDisc, $apis.bodyLimit(1024))
