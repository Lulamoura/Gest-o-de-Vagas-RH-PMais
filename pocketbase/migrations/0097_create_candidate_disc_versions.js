// Cria a coleção PRIVADA de versões do Relatório DISC (anexo na ficha do
// candidato). Aditiva e idempotente: se a coleção já existir, apenas garante o
// campo `removed` — nada de dados existentes é tocado e nenhum registro de
// teste é criado. Regras nulas = coleção fechada: nenhum acesso via API de
// registros do PocketBase; leitura/escrita só pelas rotas do hook
// candidate_disc_native.js (PDF protegido, nunca público).
migrate(
  (app) => {
    // A coleção fechada retém os IDs exatos mesmo após exclusão legada da vaga
    // ou do candidato. O hook DISC resolve e autoriza os registros vivos;
    // relations aqui travariam as exclusões já permitidas no GV.
    const canonicalId = (name) => ({
      name,
      type: 'text',
      required: true,
      pattern: '^[a-z0-9]{15}$',
    })
    let collection = null
    try {
      collection = app.findCollectionByNameOrId('candidate_disc_versions')
    } catch (_) {}

    if (!collection) {
      app.save(
        new Collection({
          name: 'candidate_disc_versions',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            canonicalId('candidate_id'),
            canonicalId('vacancy_id'),
            canonicalId('actor_id'),
            {
              name: 'version',
              type: 'number',
              required: true,
              onlyInt: true,
              min: 1,
              max: 2147483647,
            },
            {
              name: 'size_bytes',
              type: 'number',
              required: true,
              onlyInt: true,
              min: 1,
              max: 10485760,
            },
            {
              name: 'pdf',
              type: 'file',
              required: true,
              protected: true,
              maxSelect: 1,
              maxSize: 10485760,
              mimeTypes: ['application/pdf'],
            },
            { name: 'removed', type: 'bool' },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          ],
          indexes: [],
        }),
      )
      return
    }

    if (!collection.fields.getByName('removed')) {
      collection.fields.add(new BoolField({ name: 'removed' }))
      app.save(collection)
    }
  },
  () => {
    throw new Error('DISC history is retained; revert the reader without removing the collection.')
  },
)
