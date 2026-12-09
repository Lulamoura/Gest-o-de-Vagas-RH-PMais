// One private custody surface. The existing pmaisRemoteAccessGate applies without exceptions.
const nativeDisc = (e) => {
  e.response.header().set('Cache-Control', 'private, no-store')
  e.response.header().set('X-Content-Type-Options', 'nosniff')
  if (!e.auth) throw new UnauthorizedError()
  if (e.auth.collection().name !== 'users') throw new ForbiddenError()
  // Existing routes keep the Preview exception. Production's exact origin is
  // admitted only on the active GET, never as a substitute for bearer auth.
  const fetchSite = e.request.header.get('Sec-Fetch-Site')
  const origin = e.request.header.get('Origin')
  const active = e.request.url.path.endsWith('/disc/active')
  if (
    active &&
    (e.request.method !== 'GET' || $os.getenv('PMAIS_GV_DISC_ORIGIN_ENABLED') !== 'true')
  ) {
    throw new NotFoundError()
  }
  const previewOrigin = 'https://modulo-de-gestao-de-vagas-rh-4d7cd--preview.goskip.app'
  const previewBrowser = origin === previewOrigin && (!fetchSite || fetchSite === 'cross-site')
  const productionBrowser =
    active &&
    origin === 'https://vagaspmais.pmaisservicos.com.br' &&
    (!fetchSite || fetchSite === 'cross-site')
  const sameOriginOrNative = fetchSite === 'same-origin' || (!fetchSite && !origin)
  if (!previewBrowser && !productionBrowser && !sameOriginOrNative) throw new ForbiddenError()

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

  if (active) {
    // Empty query observes the current original. The only other form pins a
    // separate read to that observation. Neither form selects a storage key.
    const rawQuery = e.request.url.rawQuery
    const pin = /^version=([1-9][0-9]{0,9})&revision=([0-9a-f]{64})$/.exec(rawQuery)
    const select = () => {
      let binding
      e.app.runInTransaction((app) => {
        authorize(app)
        const rows = activeRows(app, '', 2, {})
        const row = rows[0]
        if (!row) throw new NotFoundError()
        const version = row.getFloat('version')
        const size = row.getFloat('size_bytes')
        const file = row.getString('pdf')
        const field = row.collection().fields.getByName('pdf')
        if (
          !field ||
          field.type() !== 'file' ||
          !field.protected ||
          field.maxSelect !== 1 ||
          !Number.isInteger(version) ||
          !validVersion(String(version)) ||
          (rows[1] && rows[1].getFloat('version') === version) ||
          !Number.isInteger(size) ||
          size < 1 ||
          size > 10 * 1024 * 1024 ||
          !/^[a-z0-9_-]{1,180}\.pdf$/i.test(file)
        )
          throw new NotFoundError()
        binding = {
          version,
          size,
          key: row.baseFilesPath() + '/' + file,
          created: row.getString('created'),
        }
      })
      return binding
    }
    const binding = select()
    if (rawQuery && (!pin || !validVersion(pin[1]))) throw new BadRequestError()
    if (pin && Number(pin[1]) !== binding.version) throw new NotFoundError()

    let bytes
    try {
      const fs = e.app.newFilesystem()
      try {
        if (fs.attributes(binding.key).size !== binding.size) throw new NotFoundError()
        const reader = fs.getReader(binding.key)
        try {
          bytes = toBytes(reader, binding.size + 1)
        } finally {
          reader.close()
        }
      } finally {
        fs.close()
      }
    } catch (_) {
      throw new NotFoundError()
    }
    if (bytes.length !== binding.size) throw new NotFoundError()

    // v2 commitment to raw bytes via a reversible byte-to-codepoint map.
    // Native SHA-256 hashes UTF-8, without interpreter-level compression.
    const commitments = []
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      const carrier = String.fromCharCode.apply(
        null,
        Array.prototype.slice.call(bytes, offset, offset + 8192),
      )
      commitments.push($security.sha256(carrier))
    }
    const digest = $security.sha256(
      'gv-disc-latin1-chunks-v1:' + bytes.length + ':' + commitments.join(''),
    )
    const observed = JSON.stringify(binding)
    if (JSON.stringify(select()) !== observed) throw new NotFoundError()
    const revision = $security.sha256(
      JSON.stringify(['gv-disc-active-v1', candidateId, vacancyId, observed, digest]),
    )
    if (!pin)
      return e.json(200, {
        candidate_id: candidateId,
        vacancy_id: vacancyId,
        version: binding.version,
        original_revision: revision,
        size_bytes: binding.size,
        content_commitment: digest,
      })
    if (pin[2] !== revision) throw new NotFoundError()
    e.response.header().set('Content-Disposition', 'attachment; filename="disc.pdf"')
    e.response.header().set('X-PMais-Disc-Revision', revision)
    e.response.header().set('X-PMais-Disc-Version', String(binding.version))
    return e.blob(200, 'application/pdf', bytes)
  }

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
routerAdd('GET', discPath + '/active', nativeDisc)
routerAdd('POST', discPath + '/upload', nativeDisc, $apis.bodyLimit(10 * 1024 * 1024 + 8192))
routerAdd('POST', discPath + '/versions/{version}/remove', nativeDisc, $apis.bodyLimit(1024))
