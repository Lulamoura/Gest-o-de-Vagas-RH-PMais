migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('candidate_disc_versions')
    collection.fields.add(new BoolField({ name: 'removed' }))
    app.save(collection)
  },
  () => {
    throw new Error('Keep the removal marker so hidden DISC versions cannot reappear.')
  },
)
