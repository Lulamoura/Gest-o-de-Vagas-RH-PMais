migrate(
  (app) => {
    // The closed collection retains the exact IDs even after legacy deletion.
    // The DISC hook resolves and authorizes live records; relations here would lock deletes.
    const canonicalId = (name) => ({
      name,
      type: 'text',
      required: true,
      pattern: '^[a-z0-9]{15}$',
    })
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
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_candidate_disc_pair_version ON candidate_disc_versions (candidate_id, vacancy_id, version)',
        ],
      }),
    )
  },
  () => {
    throw new Error('DISC history is retained; revert the reader without removing the collection.')
  },
)
