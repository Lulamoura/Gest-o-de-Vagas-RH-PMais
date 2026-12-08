// Machine-only read of the latest active PDF for one explicitly configured pair.
const irisDiscReadPath = '/backend/v1/iris-disc/candidates/{candidateId}/vacancies/{vacancyId}'
const irisDiscRead = (e) => {
  const headers = e.response.header()
  headers.set('Cache-Control', 'private, no-store')
  headers.set('X-Content-Type-Options', 'nosniff')

  const candidateId = e.request.pathValue('candidateId')
  const vacancyId = e.request.pathValue('vacancyId')
  const idPattern = /^[a-z0-9]{15}$/
  const path = '/backend/v1/iris-disc/candidates/' + candidateId + '/vacancies/' + vacancyId
  const requestHeaders = e.request.header
  if (
    e.request.method !== 'GET' ||
    !idPattern.test(candidateId) ||
    !idPattern.test(vacancyId) ||
    e.request.requestURI !== path ||
    ['Range', 'Origin', 'Authorization', 'Cookie'].some(
      (name) => requestHeaders.values(name).length !== 0,
    )
  ) {
    throw new ForbiddenError()
  }

  let secret, scope
  try {
    secret = $secrets.get('PMAIS_IRIS_DISC_READ_SECRET')
    scope = $secrets.get('PMAIS_IRIS_DISC_READ_SCOPE')
  } catch (_) {
    throw new ForbiddenError()
  }
  const now = Math.floor(Date.now() / 1000)
  const pair = candidateId + ':' + vacancyId + ':'
  const expiry = typeof scope === 'string' && scope.startsWith(pair) ? scope.slice(pair.length) : ''
  if (
    typeof secret !== 'string' ||
    !/^[a-f0-9]{64}$/.test(secret) ||
    !/^[0-9]{10}$/.test(expiry) ||
    Number(expiry) <= now ||
    Number(expiry) > now + 600
  ) {
    throw new ForbiddenError()
  }

  const timestamps = requestHeaders.values('X-PMais-Disc-Timestamp')
  const signatures = requestHeaders.values('X-PMais-Disc-Signature')
  const timestamp = timestamps[0]
  const signature = signatures[0]
  if (
    timestamps.length !== 1 ||
    signatures.length !== 1 ||
    !/^[0-9]{10}$/.test(timestamp) ||
    !/^[a-fA-F0-9]{64}$/.test(signature) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 60 ||
    !$security.equal(
      $security.hs256('iris-disc-read-v1\n' + timestamp + '\nGET\n' + path, secret),
      signature.toLowerCase(),
    )
  ) {
    throw new ForbiddenError()
  }

  let row
  try {
    const candidate = e.app.findRecordById('candidates', candidateId)
    if (candidate.getString('vacancy_id') !== vacancyId) throw new NotFoundError()
    e.app.findRecordById('vacancies', vacancyId)
    row = e.app.findRecordsByFilter(
      'candidate_disc_versions',
      'candidate_id = {:candidate} && vacancy_id = {:vacancy} && removed = false',
      '-version,-created,-id',
      1,
      0,
      { candidate: candidateId, vacancy: vacancyId },
    )[0]
  } catch (_) {
    throw new NotFoundError()
  }
  if (!row) throw new NotFoundError()

  const version = row.getFloat('version')
  const size = row.getFloat('size_bytes')
  const name = row.getString('pdf')
  if (
    !Number.isInteger(version) ||
    version < 1 ||
    version > 2147483647 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 10 * 1024 * 1024 ||
    !/^disc_[a-z0-9]{15}_[a-z0-9]{10}\.pdf$/.test(name)
  ) {
    throw new NotFoundError()
  }

  // Read and verify before writing headers. Unlike fs.serve, this does not
  // implement Range/conditional serving, redirects, or storage-derived headers.
  const fileKey = row.baseFilesPath() + '/' + name
  let payload
  try {
    const fs = e.app.newFilesystem()
    try {
      if (fs.attributes(fileKey).size !== size) throw new NotFoundError()
      const reader = fs.getReader(fileKey)
      try {
        payload = toBytes(reader, size + 1)
      } finally {
        reader.close()
      }
    } finally {
      fs.close()
    }
  } catch (_) {
    throw new NotFoundError()
  }
  if (payload.length !== size) throw new NotFoundError()

  headers.set('Content-Disposition', 'attachment; filename="disc.pdf"')
  headers.set('X-PMais-Disc-Version', String(version))
  headers.set('X-PMais-Disc-Bytes', String(size))
  return e.blob(200, 'application/pdf', payload)
}

// Run before PocketBase's token loader and activity logger. This handler never
// calls next(): it authenticates only via HMAC and does not write activity logs.
for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT']) {
  routerAdd(
    method,
    irisDiscReadPath,
    () => {
      throw new ForbiddenError()
    },
    new Middleware(irisDiscRead, -10000, 'pmaisIrisDiscRead'),
  )
}
